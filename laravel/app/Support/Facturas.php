<?php

namespace App\Support;

use App\Models\Factura;
use App\Models\Pago;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

// Reglas de negocio de facturas (port de server/facturas.js y repositorio.js de la app Node).
// Los importes se guardan siempre en centésimas de la moneda.
class Facturas
{
    // Decimales por moneda.
    const MONEDAS = ['CLP' => 0, 'USD' => 2, 'EUR' => 2];
    const ESTADOS = ['borrador', 'pendiente', 'pagada', 'anulada'];
    const PERIODICIDADES = ['unico' => 'Único', 'mensual' => 'Mensual', 'anual' => 'Anual'];
    const ESTADOS_SERVICIO = ['activo', 'pausado', 'cancelado'];
    const METODOS_PAGO = ['transferencia', 'efectivo', 'tarjeta', 'webpay', 'mercadopago', 'flow', 'paypal', 'otro'];

    // Fecha de hoy (AAAA-MM-DD) en la zona horaria del negocio.
    public static function hoy(): string
    {
        return now(config('furbytes.zona'))->format('Y-m-d');
    }

    // Redondea un importe en centésimas a la precisión de la moneda (CLP: pesos enteros).
    public static function redondear(float|int $centimos, string $moneda): int
    {
        $paso = 10 ** (2 - (self::MONEDAS[$moneda] ?? 2));

        return (int) (round($centimos / $paso) * $paso);
    }

    /** @param array<int, array{cantidad: float|int, precio_unitario: int}> $lineas */
    public static function calcularTotales(array $lineas, string $moneda): array
    {
        $total = 0;
        foreach ($lineas as $i => $l) {
            $lineas[$i]['importe'] = self::redondear($l['cantidad'] * $l['precio_unitario'], $moneda);
            $total += $lineas[$i]['importe'];
        }

        return ['lineas' => $lineas, 'total' => $total];
    }

    public static function numeroTexto(?int $numero): string
    {
        return $numero === null ? 'Borrador' : 'F-'.str_pad((string) $numero, 6, '0', STR_PAD_LEFT);
    }

    // "1500000" centésimas CLP => "$15.000"; USD/EUR con 2 decimales.
    public static function formatear(?int $centimos, string $moneda = 'CLP'): string
    {
        if ($centimos === null) {
            return '—';
        }
        $dec = self::MONEDAS[$moneda] ?? 2;
        $valor = number_format($centimos / 100, $dec, ',', '.');

        return match ($moneda) {
            'CLP' => '$'.$valor,
            'USD' => 'US$'.$valor,
            'EUR' => $valor.' €',
            default => $valor.' '.$moneda,
        };
    }

    // Guarda las líneas (recalculando importes) y el total de una factura en borrador.
    public static function guardarLineas(Factura $f, array $lineas): void
    {
        DB::transaction(function () use ($f, $lineas) {
            $calculo = self::calcularTotales(array_values($lineas), $f->moneda);
            $f->lineas()->delete();
            foreach ($calculo['lineas'] as $i => $l) {
                $f->lineas()->create([
                    'orden' => $i + 1,
                    'descripcion' => $l['descripcion'],
                    'cantidad' => (float) $l['cantidad'],
                    'precio_unitario' => (int) $l['precio_unitario'],
                    'importe' => $l['importe'],
                    'servicio_id' => $l['servicio_id'] ?? null,
                ]);
            }
            $f->update(['total' => $calculo['total']]);
        });
    }

    // Numeración correlativa: se asigna al emitir (los borradores no consumen número).
    public static function emitir(Factura $f): void
    {
        DB::transaction(function () use ($f) {
            $f->refresh();
            if ($f->estado !== 'borrador') {
                throw ValidationException::withMessages(['estado' => 'Solo se puede emitir un borrador.']);
            }
            if ($f->total <= 0) {
                throw ValidationException::withMessages(['total' => 'No se puede emitir una factura con total 0.']);
            }
            $inicial = (int) config('furbytes.factura_inicial');
            $max = Factura::max('numero');
            $numero = $max === null ? $inicial : max((int) $max + 1, $inicial);
            $hoy = self::hoy();
            $datos = ['estado' => 'pendiente', 'numero' => $numero];
            // Si ya vence dentro del plazo del recordatorio, no se manda otro aviso además del de emisión.
            $limite = now(config('furbytes.zona'))->addDays((int) config('furbytes.recordatorio_dias'))->format('Y-m-d');
            if ($f->fecha_vencimiento <= $limite) {
                $datos['aviso_previo_en'] = $hoy;
            }
            $f->update($datos);
        });
    }

    public static function registrarPago(Factura $f, int $importe, string $fecha, string $metodo, string $referencia = '', string $nota = ''): Pago
    {
        return DB::transaction(function () use ($f, $importe, $fecha, $metodo, $referencia, $nota) {
            $f->refresh();
            if ($f->estado !== 'pendiente') {
                throw ValidationException::withMessages(['importe' => 'Solo se pueden registrar pagos en facturas pendientes o vencidas.']);
            }
            if ($importe <= 0) {
                throw ValidationException::withMessages(['importe' => 'El importe debe ser mayor que 0.']);
            }
            $pagado = $f->pagado();
            if ($importe > $f->total - $pagado) {
                throw ValidationException::withMessages(['importe' => 'El importe supera el saldo pendiente de la factura.']);
            }
            $pago = $f->pagos()->create(compact('importe', 'fecha', 'metodo', 'referencia', 'nota'));
            if ($pagado + $importe >= $f->total) {
                $f->update(['estado' => 'pagada', 'pagada_en' => $fecha]);
            }

            return $pago;
        });
    }

    public static function borrarPago(Pago $pago): void
    {
        DB::transaction(function () use ($pago) {
            $f = $pago->factura;
            $pago->delete();
            if ($f->estado === 'pagada' && $f->pagado() < $f->total) {
                $f->update(['estado' => 'pendiente', 'pagada_en' => null]);
            }
        });
    }

    public static function saldo(Factura $f): int
    {
        return $f->estado === 'pendiente' ? max(0, $f->total - $f->pagado()) : 0;
    }

    public static function anular(Factura $f): void
    {
        DB::transaction(function () use ($f) {
            $f->refresh();
            if ($f->estado !== 'pendiente') {
                throw ValidationException::withMessages(['estado' => 'Solo se pueden anular facturas pendientes o vencidas (los borradores se borran).']);
            }
            if ($f->pagado() > 0) {
                throw ValidationException::withMessages(['estado' => 'La factura tiene pagos registrados. Bórralos antes de anularla.']);
            }
            $f->update(['estado' => 'anulada']);
        });
    }

    // Marca como pagada registrando un pago por el saldo pendiente (así el historial cuadra).
    public static function marcarPagada(Factura $f, string $fecha, string $metodo, string $referencia = '', string $nota = ''): int
    {
        $f->refresh();
        if ($f->estado !== 'pendiente') {
            throw ValidationException::withMessages(['estado' => 'La factura no está pendiente.']);
        }
        $saldo = $f->total - $f->pagado();
        if ($saldo > 0) {
            self::registrarPago($f, $saldo, $fecha, $metodo, $referencia, $nota);
        } else {
            $f->update(['estado' => 'pagada', 'pagada_en' => $fecha]);
        }

        return max(0, $saldo);
    }

    // Borrador: se cambia todo. Pendiente: solo vencimiento y notas (y se rearman los recordatorios).
    public static function actualizarPendiente(Factura $f, string $vencimiento, string $notas): void
    {
        if ($vencimiento < $f->fecha_emision) {
            throw ValidationException::withMessages(['fecha_vencimiento' => 'El vencimiento no puede ser anterior a la emisión.']);
        }
        $cambia = $vencimiento !== $f->fecha_vencimiento;
        $f->update(['fecha_vencimiento' => $vencimiento, 'notas' => $notas]
            + ($cambia ? ['aviso_previo_en' => null, 'aviso_vencida_en' => null] : []));
    }

    public static function fechaLarga(string $fecha): string
    {
        return \Carbon\CarbonImmutable::parse($fecha)->locale('es')->translatedFormat('j \d\e F \d\e Y');
    }

    private static function urlFactura(Factura $f): string
    {
        return "/portal/cliente/facturas/{$f->id}";
    }

    public static function avisarEmitida(Factura $f): void
    {
        $f->refresh();
        if ($f->estado === 'borrador' || ! $f->cliente?->activo) {
            return;
        }
        $n = self::numeroTexto($f->numero);
        Avisos::enviar($f->cliente->email, "Nueva factura $n · furbytes",
            ["Se ha emitido la factura $n por ".self::formatear($f->total, $f->moneda).'.', 'Vence el '.self::fechaLarga($f->fecha_vencimiento).'.'],
            $f->cliente->nombre, self::urlFactura($f), 'Ver la factura');
    }

    public static function avisarPago(Factura $f, int $importe): void
    {
        $f->refresh();
        if ($importe <= 0 || ! $f->cliente?->activo) {
            return;
        }
        $n = self::numeroTexto($f->numero);
        $saldo = max(0, $f->total - $f->pagado());
        Avisos::enviar($f->cliente->email, "Pago recibido · $n · furbytes",
            ['Registramos un pago de '.self::formatear($importe, $f->moneda)." en la factura $n. ¡Gracias!",
                $saldo > 0 ? 'Saldo pendiente: '.self::formatear($saldo, $f->moneda).'.' : 'La factura queda pagada por completo.'],
            $f->cliente->nombre, self::urlFactura($f), 'Ver la factura');
    }

    // Recordatorios: uno antes del vencimiento y otro al vencer. Se marca aunque no se envíe para no reintentar.
    public static function revisarVencimientos(?string $hoy = null): int
    {
        $hoy ??= self::hoy();
        $dias = (int) config('furbytes.recordatorio_dias');
        $limite = \Carbon\CarbonImmutable::parse($hoy)->addDays($dias)->format('Y-m-d');
        $enviados = 0;
        foreach (Factura::with('cliente')->where('estado', 'pendiente')->get() as $f) {
            $vencida = $f->fecha_vencimiento < $hoy;
            $previo = ! $vencida && $dias > 0 && ! $f->aviso_previo_en && $f->fecha_vencimiento <= $limite;
            if (! ($vencida && ! $f->aviso_vencida_en) && ! $previo) {
                continue;
            }
            $f->update([$vencida ? 'aviso_vencida_en' : 'aviso_previo_en' => $hoy]);
            $saldo = max(0, $f->total - $f->pagado());
            if (! $f->cliente?->activo || $saldo <= 0) {
                continue;
            }
            $n = self::numeroTexto($f->numero);
            $venc = self::fechaLarga($f->fecha_vencimiento);
            $s = self::formatear($saldo, $f->moneda);
            Avisos::enviar($f->cliente->email, $vencida ? "Factura vencida $n · furbytes" : "Recordatorio: $n vence pronto · furbytes",
                [$vencida ? "La factura $n venció el $venc y tiene un saldo pendiente de $s." : "La factura $n vence el $venc. Saldo pendiente: $s.",
                    'Si ya la pagaste, ignora este mensaje: el pago puede tardar en registrarse.'],
                $f->cliente->nombre, self::urlFactura($f), 'Ver la factura');
            $enviados++;
        }

        return $enviados;
    }
}

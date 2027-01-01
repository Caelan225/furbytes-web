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
}

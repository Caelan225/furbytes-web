<?php

namespace App\Support;

use App\Models\Actividad;
use App\Models\Caso;
use App\Models\CasoEntrega;
use App\Models\Dev;
use App\Models\Factura;
use App\Models\PagoDev;
use App\Models\Usuario;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

// Reglas del portal de casos (port de server/casos.js y de las rutas de casos de la app Node).
// El cliente nunca ve quién trabaja en su caso ni el dev los datos del cliente: todo pasa por furbytes,
// con dos canales de mensajes ("cliente" y "dev").
class Casos
{
    const ESTADOS = [
        'recibido' => 'Recibido', 'evaluacion' => 'En evaluación', 'cotizado' => 'Cotizado', 'aceptado' => 'Aceptado',
        'en_desarrollo' => 'En desarrollo', 'en_revision' => 'En revisión', 'entregado' => 'Entregado', 'cerrado' => 'Cerrado',
        'rechazado' => 'Rechazado', 'cancelado' => 'Cancelado',
    ];
    const COLORES = ['recibido' => 'info', 'evaluacion' => 'info', 'cotizado' => 'warning', 'aceptado' => 'primary',
        'en_desarrollo' => 'primary', 'en_revision' => 'warning', 'entregado' => 'success', 'cerrado' => 'gray',
        'rechazado' => 'danger', 'cancelado' => 'gray'];
    // Ocupan al dev asignado (cuentan para su límite de casos activos).
    const ACTIVOS = ['aceptado', 'en_desarrollo', 'en_revision'];
    const FINALES = ['entregado', 'cerrado', 'rechazado', 'cancelado'];
    const COTIZABLES = ['recibido', 'evaluacion', 'cotizado'];
    const ESTADOS_DEV = ['postulando' => 'Postulando', 'aprobado' => 'Aprobado', 'rechazado' => 'Rechazado', 'suspendido' => 'Suspendido'];
    const ESTADOS_CORREO = ['sin_solicitar' => 'Sin solicitar', 'solicitado' => 'Solicitado', 'activo' => 'Activo', 'desactivado' => 'Desactivado'];
    const DOMINIO = 'furbytes.xyz';

    // Direcciones que nunca se asignan a un dev.
    const RESERVADOS = ['admin', 'administrador', 'abuse', 'postmaster', 'hostmaster', 'webmaster', 'root', 'info', 'hola', 'contacto',
        'soporte', 'support', 'ventas', 'facturas', 'facturacion', 'pagos', 'no-responder', 'noreply', 'no-reply',
        'security', 'seguridad', 'privacidad', 'legal', 'furbytes', 'equipo', 'team', 'dev', 'devs', 'mail', 'correo'];

    public static function error(string $campo, string $mensaje): ValidationException
    {
        return ValidationException::withMessages([$campo => $mensaje]);
    }

    // ------------------------------------------------------------------ validaciones
    public static function aliasCorreo(?string $v, bool $permitirReservados = false): string
    {
        $s = mb_strtolower(trim((string) $v));
        if (! preg_match('/^[a-z0-9](?:[a-z0-9._-]{0,30}[a-z0-9])?$/', $s) || preg_match('/[._-]{2}/', $s) || strlen($s) < 2) {
            throw self::error('alias', 'Usa de 2 a 32 letras, números, puntos o guiones (sin acentos ni espacios).');
        }
        if (! $permitirReservados && in_array($s, self::RESERVADOS, true)) {
            throw self::error('alias', 'Esa dirección está reservada.');
        }

        return $s;
    }

    const REGEX_ALIAS_DEV = '/^[A-Za-z0-9][A-Za-z0-9_.-]{1,29}$/';

    public static function edad(string $nacimiento, ?string $hoy = null): int
    {
        return (int) floor(CarbonImmutable::parse($nacimiento)->diffInYears(CarbonImmutable::parse($hoy ?? Facturas::hoy()), absolute: false));
    }

    // Enlaces de referencia: uno por línea, cada uno http(s)://, como mucho 10.
    public static function urlsVarias(?string $v): string
    {
        $lineas = array_values(array_filter(array_map('trim', preg_split('/\R/', (string) $v))));
        if (count($lineas) > 10) {
            throw self::error('enlaces', 'Máximo 10 enlaces.');
        }
        foreach ($lineas as $i => $l) {
            if (! preg_match('#^https?://#i', $l) || ! filter_var($l, FILTER_VALIDATE_URL) || strlen($l) > 500) {
                throw self::error('enlaces', 'El enlace '.($i + 1).' debe empezar con https://');
            }
        }

        return implode("\n", $lineas);
    }

    // ------------------------------------------------------------------ carga de trabajo
    public static function activosDe(int $usuarioId, int $exceptoCaso = 0): int
    {
        return Caso::where('asignado_a', $usuarioId)->where('id', '<>', $exceptoCaso)->whereIn('estado', self::ACTIVOS)->count();
    }

    /**
     * Quién puede recibir un caso: admins activos y devs aprobados (los menores, con autorización vigente).
     *
     * @return list<array{id:int,tipo:string,nombre:string,disponible:bool,motivo:?string,porcentaje:int,activos:int}>
     */
    public static function candidatos(int $casoId = 0): array
    {
        $menoresOk = Modulos::activo('menores');
        $hoy = Facturas::hoy();
        $admins = Usuario::where('rol', 'admin')->where('activo', true)->orderBy('nombre')->get()
            ->map(fn ($a) => ['id' => $a->id, 'tipo' => 'admin', 'nombre' => $a->getFilamentName(), 'disponible' => true, 'motivo' => null,
                'porcentaje' => 0, 'activos' => self::activosDe($a->id, $casoId)]);
        $devs = Dev::query()->join('usuarios', 'usuarios.id', '=', 'devs.usuario_id')
            ->where('devs.estado', 'aprobado')->where('usuarios.activo', 1)->where('usuarios.rol', '<>', 'admin')
            ->orderBy('devs.alias')->get(['devs.*'])
            ->map(function (Dev $d) use ($menoresOk, $hoy, $casoId) {
                $menor = self::edad($d->fecha_nacimiento, $hoy) < 18;
                $activos = self::activosDe($d->usuario_id, $casoId);
                $motivo = match (true) {
                    $menor && ! $menoresOk => 'menor de edad (menores deshabilitados)',
                    $menor && ! $d->consentimiento_en => 'falta la autorización del tutor',
                    $activos >= $d->max_casos => "límite de {$d->max_casos} caso(s) activo(s)",
                    default => null,
                };

                return ['id' => $d->usuario_id, 'tipo' => 'dev', 'nombre' => $d->alias, 'disponible' => $motivo === null, 'motivo' => $motivo,
                    'porcentaje' => $d->porcentaje, 'activos' => $activos];
            });

        return [...$admins->all(), ...$devs->all()];
    }

    // ------------------------------------------------------------------ cliente
    public static function crear(Usuario $cliente, array $d): Caso
    {
        if (! Modulos::activo('casos')) {
            throw self::error('titulo', 'Por ahora no estamos recibiendo casos nuevos. Escríbenos por correo.');
        }
        // Límite sencillo contra abusos: como mucho 5 casos sin evaluar por cliente.
        if (Caso::where('cliente_id', $cliente->id)->where('estado', 'recibido')->count() >= 5) {
            throw self::error('titulo', 'Tienes varios casos esperando revisión. Espera a que los revisemos antes de enviar más.');
        }
        $caso = Caso::create([
            'cliente_id' => $cliente->id, 'estado' => 'recibido',
            'titulo' => $d['titulo'], 'descripcion' => $d['descripcion'], 'tipo' => $d['tipo'] ?? '', 'presupuesto' => $d['presupuesto'] ?? '',
            'plazo' => $d['plazo'] ?? null, 'enlaces' => self::urlsVarias($d['enlaces'] ?? ''),
        ]);
        Actividad::registrar($cliente->id, 'caso_creado', 'caso', $caso->id, $caso->titulo);
        Avisos::aAdmins("Nuevo caso #{$caso->id}", [($cliente->nombre ?: $cliente->email)." envió un caso: \"{$caso->titulo}\".", mb_substr($caso->descripcion, 0, 400)],
            "/portal/admin/casos/{$caso->id}", 'Ver el caso');

        return $caso;
    }

    public static function responderCotizacion(Caso $caso, Usuario $cliente, bool $acepta): void
    {
        DB::transaction(function () use ($caso, $cliente, $acepta) {
            $caso->refresh();
            if ($caso->estado !== 'cotizado') {
                throw self::error('estado', 'Este caso no tiene una cotización pendiente.');
            }
            $caso->update(['estado' => $acepta ? 'aceptado' : 'cancelado']);
            Actividad::registrar($cliente->id, $acepta ? 'cotizacion_aceptada' : 'cotizacion_rechazada', 'caso', $caso->id);
        });
        Avisos::aAdmins(($acepta ? 'Cotización aceptada' : 'Cotización rechazada').": caso #{$caso->id}",
            ["\"{$caso->titulo}\"", $acepta ? 'Ya puedes asignarlo a un dev o tomarlo tú.' : 'El cliente no aceptó la cotización; el caso quedó cancelado.'],
            "/portal/admin/casos/{$caso->id}", 'Ver el caso');
    }

    // El cliente puede retirar un caso mientras no esté aceptado.
    public static function cancelarPorCliente(Caso $caso, Usuario $cliente): void
    {
        DB::transaction(function () use ($caso, $cliente) {
            $caso->refresh();
            if (! in_array($caso->estado, self::COTIZABLES, true)) {
                throw self::error('estado', in_array($caso->estado, self::FINALES, true) ? 'Este caso ya está cerrado.' : 'El caso ya está en marcha: escríbenos para cancelarlo.');
            }
            $caso->update(['estado' => 'cancelado']);
            Actividad::registrar($cliente->id, 'caso_cancelado_cliente', 'caso', $caso->id);
        });
    }

    // ------------------------------------------------------------------ mensajes
    public static function mensaje(Caso $caso, Usuario $autor, string $canal, string $texto): void
    {
        $texto = trim($texto);
        if ($texto === '' || mb_strlen($texto) > 3000) {
            throw self::error('texto', 'Escribe un mensaje (máximo 3000 caracteres).');
        }
        if ($canal === 'dev' && ! $caso->asignado_a) {
            throw self::error('texto', 'El caso no tiene un dev asignado.');
        }
        $caso->mensajes()->create(['autor_id' => $autor->id, 'canal' => $canal, 'texto' => $texto]);
        $caso->touch();
        $extracto = mb_substr($texto, 0, 800);
        if ($autor->esAdmin()) {
            $destino = $canal === 'cliente' ? $caso->cliente : $caso->dev;
            $ruta = $canal === 'cliente' ? "/portal/cliente/casos/{$caso->id}" : "/portal/dev/casos/{$caso->id}";
            Avisos::aUsuario($destino, $canal === 'cliente' ? "Mensaje sobre tu caso #{$caso->id}" : "Mensaje de furbytes en el caso #{$caso->id}",
                ["\"{$caso->titulo}\"", $extracto], $ruta, 'Ver y responder');
        } else {
            $quien = $canal === 'dev' ? ($autor->dev?->alias ?? 'el dev') : 'del cliente';
            Avisos::aAdmins($canal === 'dev' ? "Mensaje de $quien en el caso #{$caso->id}" : "Mensaje del cliente en el caso #{$caso->id}",
                ["\"{$caso->titulo}\"", mb_substr($texto, 0, 600)], "/portal/admin/casos/{$caso->id}", 'Responder');
        }
    }

    /** Nombre visible del autor de un mensaje: furbytes, el alias del dev o el nombre del cliente. */
    public static function autorVisible(?Usuario $u): string
    {
        return match (true) {
            $u === null => '—',
            $u->esAdmin() => 'furbytes',
            $u->dev !== null && $u->rol !== 'cliente' => $u->dev->alias,
            default => $u->getFilamentName(),
        };
    }

    // ------------------------------------------------------------------ admin
    public static function cotizar(Caso $caso, Usuario $admin, int $precio, string $moneda, string $detalle, ?string $entrega): void
    {
        DB::transaction(function () use ($caso, $admin, $precio, $moneda, $detalle, $entrega) {
            $caso->refresh();
            if (! in_array($caso->estado, self::COTIZABLES, true)) {
                throw self::error('precio', 'Solo se cotiza un caso que aún no se aceptó.');
            }
            if ($precio <= 0) {
                throw self::error('precio', 'El precio debe ser mayor que 0.');
            }
            $caso->update(['precio' => $precio, 'moneda' => $moneda, 'cotizacion' => $detalle, 'entrega_estimada' => $entrega, 'estado' => 'cotizado']);
            Actividad::registrar($admin->id, 'caso_cotizado', 'caso', $caso->id);
        });
        Avisos::aUsuario($caso->cliente, "Cotización para tu caso #{$caso->id}",
            ["Ya revisamos \"{$caso->titulo}\" y tenemos una propuesta para ti.", 'Entra al portal para verla y aceptarla o rechazarla.'],
            "/portal/cliente/casos/{$caso->id}", 'Ver la cotización');
    }

    public static function asignar(Caso $caso, Usuario $admin, int $usuarioId, ?int $pagoDev, string $instrucciones): void
    {
        $anterior = $caso->asignado_a;
        $cand = DB::transaction(function () use ($caso, $admin, $usuarioId, $pagoDev, $instrucciones) {
            $caso->refresh();
            if (! in_array($caso->estado, self::ACTIVOS, true)) {
                throw self::error('usuario_id', 'Solo se asigna un caso con la cotización aceptada (o ya en marcha).');
            }
            $cand = collect(self::candidatos($caso->id))->firstWhere('id', $usuarioId);
            if (! $cand) {
                throw self::error('usuario_id', 'Esa persona no puede recibir casos (debe ser un admin o un dev aprobado).');
            }
            if (! $cand['disponible']) {
                throw self::error('usuario_id', "No se puede asignar a {$cand['nombre']}: {$cand['motivo']}.");
            }
            $pago = null;
            if ($cand['tipo'] === 'dev') {
                $pago = $pagoDev ?? ($caso->precio !== null ? (int) (round($caso->precio * $cand['porcentaje'] / 100 / 100) * 100) : null);
                if ($pago !== null && $caso->precio !== null && $pago > $caso->precio) {
                    throw self::error('pago_dev', 'El pago al dev no puede superar el precio del caso.');
                }
            }
            $caso->update(['asignado_a' => $usuarioId, 'pago_dev' => $pago, 'instrucciones_dev' => $instrucciones,
                'estado' => $caso->estado === 'aceptado' ? 'en_desarrollo' : $caso->estado]);
            Actividad::registrar($admin->id, 'caso_asignado', 'caso', $caso->id, "{$cand['tipo']}: {$cand['nombre']}");

            return $cand;
        });
        if ($cand['tipo'] === 'dev' && $cand['id'] !== $anterior) {
            Avisos::aUsuario(Usuario::find($cand['id']), "Nuevo caso asignado: #{$caso->id}",
                ["Te asignamos \"{$caso->titulo}\". Revisa los detalles y las instrucciones en tu portal."], "/portal/dev/casos/{$caso->id}", 'Ver el caso');
        }
    }

    public static function revisarEntrega(CasoEntrega $e, Usuario $admin, bool $aprobar, string $comentario): void
    {
        if (! $aprobar && trim($comentario) === '') {
            throw self::error('comentario', 'Explica qué cambios hacen falta.');
        }
        DB::transaction(function () use ($e, $admin, $aprobar, $comentario) {
            $e->refresh();
            if ($e->estado !== 'pendiente') {
                throw self::error('comentario', 'Esta entrega ya se revisó.');
            }
            $e->update(['estado' => $aprobar ? 'aprobada' : 'cambios', 'comentario' => $comentario, 'revisado_en' => now()->format('Y-m-d\TH:i:s.v\Z')]);
            if (! $aprobar) {
                $e->caso->update(['estado' => 'en_desarrollo']);
            }
            Actividad::registrar($admin->id, $aprobar ? 'entrega_aprobada' : 'entrega_cambios', 'caso', $e->caso_id);
        });
        $c = $e->caso;
        Avisos::aUsuario($e->dev, $aprobar ? "Entrega aprobada: caso #{$c->id}" : "Cambios pedidos en el caso #{$c->id}",
            [$aprobar ? "¡Buen trabajo! Aprobamos tu entrega de \"{$c->titulo}\"." : "Revisamos tu entrega de \"{$c->titulo}\" y hay cosas por ajustar.",
                ...($comentario !== '' ? [mb_substr($comentario, 0, 800)] : [])], "/portal/dev/casos/{$c->id}", 'Ver el caso');
    }

    // Entrega al cliente. Si trabajó un dev, queda un pago pendiente para él; opcionalmente se crea un
    // borrador de factura con el precio del caso.
    public static function entregar(Caso $caso, Usuario $admin, string $mensaje, bool $crearFactura): ?int
    {
        $facturaId = DB::transaction(function () use ($caso, $admin, $mensaje, $crearFactura) {
            $caso->refresh();
            if (! in_array($caso->estado, self::ACTIVOS, true)) {
                throw self::error('mensaje', 'Este caso no está en marcha.');
            }
            $conDev = $caso->dev && ! $caso->dev->esAdmin();
            if ($conDev && ! $caso->entregas()->where('estado', 'aprobada')->exists()) {
                throw self::error('mensaje', 'Primero aprueba una entrega del dev.');
            }
            $facturaId = $caso->factura_id;
            if ($crearFactura && ! $facturaId) {
                if ($caso->precio === null) {
                    throw self::error('mensaje', 'El caso no tiene precio: cotízalo antes de crear la factura.');
                }
                $hoy = Facturas::hoy();
                $f = Factura::create(['cliente_id' => $caso->cliente_id, 'fecha_emision' => $hoy,
                    'fecha_vencimiento' => CarbonImmutable::parse($hoy)->addDays(7)->format('Y-m-d'), 'moneda' => $caso->moneda,
                    'estado' => 'borrador', 'notas' => "Caso #{$caso->id}", 'total' => $caso->precio]);
                $f->lineas()->create(['orden' => 1, 'descripcion' => mb_substr($caso->titulo, 0, 300), 'cantidad' => 1,
                    'precio_unitario' => $caso->precio, 'importe' => $caso->precio]);
                $facturaId = $f->id;
            }
            if ($conDev && $caso->pago_dev && ! PagoDev::where('caso_id', $caso->id)->exists()) {
                PagoDev::create(['dev_id' => $caso->asignado_a, 'caso_id' => $caso->id, 'monto' => $caso->pago_dev, 'moneda' => $caso->moneda]);
            }
            $caso->update(['estado' => 'entregado', 'mensaje_entrega' => $mensaje, 'factura_id' => $facturaId]);
            Actividad::registrar($admin->id, 'caso_entregado', 'caso', $caso->id);

            return $facturaId;
        });
        Avisos::aUsuario($caso->cliente, "Tu caso #{$caso->id} está listo", ["Terminamos \"{$caso->titulo}\".", mb_substr($mensaje, 0, 1500)],
            "/portal/cliente/casos/{$caso->id}", 'Ver la entrega');

        return $facturaId;
    }

    public static function cambiarEstado(Caso $caso, Usuario $admin, string $estado): void
    {
        $antes = $caso->estado;
        if ($antes === $estado) {
            return;
        }
        $caso->update(['estado' => $estado]);
        Actividad::registrar($admin->id, 'caso_editado', 'caso', $caso->id, "$antes → $estado");
        if (in_array($estado, ['rechazado', 'cerrado', 'cancelado'], true)) {
            Avisos::aUsuario($caso->cliente, "Tu caso #{$caso->id} cambió de estado", ["\"{$caso->titulo}\" ahora está: ".self::ESTADOS[$estado].'.'],
                "/portal/cliente/casos/{$caso->id}", 'Ver mi caso');
        }
    }

    // ------------------------------------------------------------------ dev
    public static function enviarEntrega(Caso $caso, Usuario $dev, string $nota, string $enlace): void
    {
        DB::transaction(function () use ($caso, $dev, $nota, $enlace) {
            $caso->refresh();
            if ($caso->asignado_a !== $dev->id) {
                abort(404);
            }
            if ($caso->estado !== 'en_desarrollo') {
                throw self::error('nota', $caso->estado === 'en_revision' ? 'Ya hay una entrega en revisión.' : 'Este caso no admite entregas ahora.');
            }
            $caso->entregas()->create(['dev_id' => $dev->id, 'nota' => $nota, 'enlace' => $enlace]);
            $caso->update(['estado' => 'en_revision']);
            Actividad::registrar($dev->id, 'entrega_enviada', 'caso', $caso->id);
        });
        Avisos::aAdmins("Entrega para revisar: caso #{$caso->id}", [($dev->dev?->alias ?? $dev->nombre)." entregó \"{$caso->titulo}\".", mb_substr($nota, 0, 600)],
            "/portal/admin/casos/{$caso->id}", 'Revisar entrega');
    }
}

<?php

namespace App\Support;

use App\Models\Actividad;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Event;
use Illuminate\Validation\ValidationException;
use STS\FilamentImpersonate\Facades\Impersonation;

// "Ver como": un admin entra al panel de otra cuenta (filament-impersonate). En solo lectura se rechaza
// cualquier escritura en la base de datos; con escritura, cada cambio queda en Actividad a nombre del admin.
class VerComo
{
    const CLAVE = 'ver_como.escritura';

    public static function activo(): bool
    {
        return app()->bound('session') && Impersonation::isImpersonating();
    }

    public static function escritura(): bool
    {
        return (bool) session(self::CLAVE, false);
    }

    public static function registrarEscuchas(): void
    {
        $bloquear = function (string $evento, array $datos) {
            if (! self::activo() || self::escritura()) {
                return;
            }
            $modelo = $datos[0] ?? null;
            // La sesión y los tokens propios de Laravel no son modelos; Actividad sí, pero no se escribe en lectura.
            throw ValidationException::withMessages(['ver_como' => 'Estás viendo esta cuenta en solo lectura. Sal y vuelve a entrar con lectura y escritura para hacer cambios.']);
        };
        foreach (['saving', 'deleting'] as $e) {
            Event::listen("eloquent.$e: *", $bloquear);
        }
        Event::listen('eloquent.saved: *', function (string $evento, array $datos) {
            self::auditar($datos[0] ?? null, 'guardó');
        });
        Event::listen('eloquent.deleted: *', function (string $evento, array $datos) {
            self::auditar($datos[0] ?? null, 'borró');
        });
    }

    private static function auditar(?Model $m, string $verbo): void
    {
        if (! $m || $m instanceof Actividad || ! self::activo() || ! self::escritura()) {
            return;
        }
        $detalle = sprintf('%s %s #%s (como %s)', $verbo, class_basename($m), $m->getKey(), auth()->user()?->email);
        Actividad::create(['usuario_id' => Impersonation::getImpersonatorId(), 'accion' => 'accion_como', 'entidad' => 'usuario',
            'entidad_id' => auth()->id(), 'detalle' => mb_substr($detalle, 0, 500)]);
    }
}

<?php

namespace App\Support;

use App\Models\Actividad;
use App\Models\Dev;
use App\Models\Usuario;
use Illuminate\Support\Facades\DB;

// Reglas del lado del dev y del tutor (port de rutas/dev.js).
class Devs
{
    public static function ficha(?Usuario $u = null): ?Dev
    {
        $u ??= auth()->user();

        return $u ? Dev::find($u->id) : null;
    }

    // Solo un dev aprobado trabaja en casos.
    public static function habilitado(?Usuario $u = null): bool
    {
        return self::ficha($u)?->estado === 'aprobado';
    }

    public static function pedirCorreo(Usuario $u, string $alias): void
    {
        if (! Modulos::activo('correos_dev')) {
            throw Casos::error('alias', 'Las solicitudes de correo @furbytes.xyz están cerradas por ahora.');
        }
        $alias = Casos::aliasCorreo($alias);
        DB::transaction(function () use ($u, $alias) {
            $d = self::ficha($u) ?? abort(404);
            if ($d->correo_estado === 'activo') {
                throw Casos::error('alias', 'Ya tienes un correo activo. Para cambiarlo, escríbenos.');
            }
            if (Dev::where('correo_alias', $alias)->where('usuario_id', '<>', $u->id)->exists()) {
                throw Casos::error('alias', 'Esa dirección ya está pedida por otra persona. Prueba con otra.');
            }
            $d->update(['correo_alias' => $alias, 'correo_estado' => 'solicitado']);
            Actividad::registrar($u->id, 'correo_solicitado', 'dev', $u->id, "$alias@".Casos::DOMINIO);
        });
        Avisos::aAdmins("Solicitud de correo $alias@".Casos::DOMINIO,
            [($u->nombre ?: $u->email)." pidió la dirección $alias@".Casos::DOMINIO.'. Actívala cuando la configures.'], '/portal/admin/devs', 'Revisar');
    }

    public static function consentimiento(Usuario $tutor, Dev $d, bool $acepta): void
    {
        abort_unless($d->tutor_id === $tutor->id, 404);
        $d->update(['consentimiento_en' => $acepta ? now()->format('Y-m-d\TH:i:s.v\Z') : null]);
        Actividad::registrar($tutor->id, $acepta ? 'consentimiento_dado' : 'consentimiento_retirado', 'dev', $d->usuario_id, $d->alias);
        $activos = Casos::activosDe($d->usuario_id);
        Avisos::aAdmins($acepta ? "Autorización de tutor: {$d->alias}" : "Autorización retirada: {$d->alias}",
            [$acepta ? "El tutor de {$d->alias} autorizó que reciba trabajos."
                : "El tutor de {$d->alias} retiró su autorización.".($activos ? " Tiene $activos caso(s) activo(s): reasígnalos." : '')],
            '/portal/admin/devs', 'Ver dev');
    }
}

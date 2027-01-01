<?php

namespace App\Support;

use App\Models\Actividad;
use App\Models\Dev;
use App\Models\Usuario;

// Correo alias@furbytes.xyz de un dev. El reenvío en Cloudflare se engancha en cambiar() (F4); sin token,
// el admin lo configura a mano y aquí solo se guarda el estado.
class CorreoDev
{
    public static function aliasLibre(string $alias, int $excepto): void
    {
        if (Dev::where('correo_alias', $alias)->where('usuario_id', '<>', $excepto)->exists()) {
            throw Casos::error('alias', 'Esa dirección ya está asignada a otro dev.');
        }
    }

    public static function cambiar(Usuario $admin, Dev $dev, string $estado, ?string $alias): void
    {
        $alias = $estado === 'sin_solicitar' ? null : Casos::aliasCorreo($alias ?? $dev->correo_alias);
        if ($alias) {
            self::aliasLibre($alias, $dev->usuario_id);
        }
        $antes = $dev->correo_estado;
        $dev->update(['correo_alias' => $alias, 'correo_estado' => $estado]);
        Actividad::registrar($admin->id, 'correo_dev', 'dev', $dev->usuario_id, ($alias ?? '—').": $estado");
        if ($estado === 'activo' && $antes !== 'activo') {
            Avisos::aUsuario($dev->usuario, 'Tu correo de furbytes está activo',
                ["Ya puedes usar $alias@".Casos::DOMINIO.' para tu trabajo con furbytes: lo que llegue ahí se reenvía a este correo.'],
                '/portal/dev/perfil', 'Ver mi perfil');
        }
    }
}

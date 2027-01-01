<?php

namespace App\Support;

use App\Models\Actividad;
use App\Models\Dev;
use App\Models\Usuario;

// Correo alias@furbytes.xyz de un dev. Con CLOUDFLARE_API_TOKEN, el reenvío se crea, apaga o borra en
// Cloudflare antes de guardar el estado; sin token, el admin lo configura a mano.
class CorreoDev
{
    public static function aliasLibre(string $alias, int $excepto): void
    {
        Webmail::aliasLibre($alias, $excepto);
    }

    /** Devuelve si Cloudflare ya tiene confirmado el destino (null si no se consultó). */
    public static function cambiar(Usuario $admin, Dev $dev, string $estado, ?string $alias): ?bool
    {
        $alias = $estado === 'sin_solicitar' ? null : Casos::aliasCorreo($alias ?? $dev->correo_alias);
        if ($alias) {
            self::aliasLibre($alias, $dev->usuario_id);
        }
        $antes = $dev->correo_estado;
        $anterior = $dev->correo_alias;
        $verificado = null;
        if (Cloudflare::configurado()) {
            if ($anterior && $anterior !== $alias) {
                Cloudflare::quitar($anterior);
            }
            if ($estado === 'activo') {
                $verificado = Cloudflare::activar($alias, $dev->usuario->email, Webmail::workerInstalado());
            } elseif ($estado === 'desactivado' && $alias) {
                Cloudflare::desactivar($alias);
            }
        }
        $dev->update(['correo_alias' => $alias, 'correo_estado' => $estado]);
        Actividad::registrar($admin->id, 'correo_dev', 'dev', $dev->usuario_id, ($alias ?? '—').": $estado");
        if ($estado === 'activo' && $antes !== 'activo') {
            $dir = Webmail::direccion($alias);
            Avisos::aUsuario($dev->usuario, 'Tu correo de furbytes está activo', array_values(array_filter([
                Webmail::workerInstalado()
                    ? "Ya puedes usar $dir para tu trabajo con furbytes: entra a tu portal de dev → Correo para leer y enviar."
                    : "Ya puedes usar $dir para tu trabajo con furbytes: lo que llegue ahí se reenvía a este correo.",
                $verificado === false ? 'Cloudflare te enviará (o ya te envió) un correo para confirmar esta dirección: ábrelo y confírmala para que el reenvío empiece a funcionar.' : null,
            ])), Webmail::workerInstalado() ? '/portal/dev/correos' : '/portal/dev/profile', Webmail::workerInstalado() ? 'Abrir mi correo' : 'Ver mi perfil');
        }

        return $verificado;
    }
}

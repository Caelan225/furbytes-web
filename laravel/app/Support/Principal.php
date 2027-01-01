<?php

namespace App\Support;

use App\Models\Ajuste;
use App\Models\Usuario;

// Administrador principal: el único que controla todas las cuentas (crear, cambiar rol, fijar contraseñas,
// gestionar a otros admins). Se guarda en ajustes; si nunca se fijó, es el admin de ADMIN_EMAIL o, si no
// existe, el admin activo más antiguo.
class Principal
{
    public static function id(): ?int
    {
        $admins = Usuario::where('rol', 'admin')->where('activo', true);
        if (($v = Ajuste::valor('admin_principal')) && ($u = (clone $admins)->find((int) $v))) {
            return $u->id;
        }
        if (($e = config('furbytes.admin_email')) && ($u = (clone $admins)->where('email', mb_strtolower($e))->first())) {
            return $u->id;
        }

        return (clone $admins)->orderBy('id')->value('id');
    }

    public static function es(?Usuario $u): bool
    {
        return $u !== null && self::id() === $u->id;
    }

    public static function fijar(Usuario $u): void
    {
        Ajuste::fijar('admin_principal', (string) $u->id);
    }
}

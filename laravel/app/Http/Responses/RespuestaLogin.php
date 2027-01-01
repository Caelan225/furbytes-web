<?php

namespace App\Http\Responses;

use App\Models\Usuario;
use Filament\Auth\Http\Responses\Contracts\LoginResponse;
use Filament\Facades\Filament;

// Tras iniciar sesión: un admin a su panel; los demás al panel actual si la cuenta tiene ese rol; si no, al primero que tenga
// (admin > cliente > dev > tutor).
class RespuestaLogin implements LoginResponse
{
    public function toResponse($request)
    {
        /** @var Usuario $u */
        $u = Filament::auth()->user();
        $actual = Filament::getCurrentPanel();
        // Un admin tiene todos los roles: por defecto va a su panel (salvo que viniera de otra página).
        $next = session()->pull(\App\Support\Siguiente::CLAVE);
        if ($u->esAdmin()) {
            if ($next) {
                return redirect()->away($next);
            }
            return redirect()->intended(url('/portal/admin'));
        }
        if ($actual && $u->canAccessPanel($actual)) {
            return redirect()->intended($actual->getUrl());
        }

        return redirect()->to(self::panelDe($u));
    }

    public static function panelDe(Usuario $u): string
    {
        foreach (Usuario::ROLES as $rol) {
            if ($u->tieneRol($rol)) {
                return url("/portal/$rol");
            }
        }

        return url('/');
    }
}

<?php

namespace App\Http\Responses;

use App\Models\Usuario;
use Filament\Auth\Http\Responses\Contracts\LoginResponse;
use Filament\Facades\Filament;

// Tras iniciar sesión: al panel actual si la cuenta tiene ese rol; si no, al primero que tenga
// (admin > cliente > dev > tutor).
class RespuestaLogin implements LoginResponse
{
    public function toResponse($request)
    {
        /** @var Usuario $u */
        $u = Filament::auth()->user();
        $actual = Filament::getCurrentPanel();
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

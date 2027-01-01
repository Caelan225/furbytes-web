<?php

namespace App\Filament\Auth;

use Filament\Auth\Pages\Login;
use Illuminate\Contracts\Auth\Authenticatable;

// Inicio de sesión único para los cuatro paneles: acepta cualquier cuenta activa con algún rol y
// App\Http\Responses\RespuestaLogin la lleva al panel que le corresponde.
class Entrar extends Login
{
    public function mount(): void
    {
        // ?next= (forward-auth): se guarda aquí y solo se usa si quien entra es admin (RespuestaLogin).
        if ($next = \App\Support\Siguiente::validar(request()->query('next'))) {
            session()->put(\App\Support\Siguiente::CLAVE, $next);
        }
        parent::mount();
    }

    protected function isUserAllowedToAccessPanel(Authenticatable $user): bool
    {
        return (bool) $user->activo;
    }
}

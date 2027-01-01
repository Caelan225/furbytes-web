<?php

namespace App\Providers;

use App\Seguridad\HasherFurbytes;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        // Detrás de Cloudflare Tunnel X-Forwarded-Proto puede llegar como "http": los enlaces salen con el protocolo
        // de APP_URL/PUBLIC_URL (https en producción), como en la app Node.
        if (str_starts_with((string) config('app.url'), 'https://')) {
            \Illuminate\Support\Facades\URL::forceScheme('https');
        }
        // bcrypt + verificación de las contraseñas scrypt heredadas de la app Node.
        $this->app->bind(\Filament\Auth\Http\Responses\Contracts\LoginResponse::class, \App\Http\Responses\RespuestaLogin::class);
        Hash::extend('furbytes', fn () => new HasherFurbytes(config('hashing.bcrypt', [])));
        \App\Support\VerComo::registrarEscuchas();
        // Elegir la contraseña desde un enlace del correo confirma ese correo (invitaciones y restablecimiento).
        \Illuminate\Support\Facades\Event::listen(\Illuminate\Auth\Events\PasswordReset::class, function ($e) {
            $e->user->hasVerifiedEmail() || $e->user->markEmailAsVerified();
            \App\Support\Cuentas::borrarSesiones($e->user, session()->getId());
        });
        \Illuminate\Support\Facades\Event::listen(\STS\FilamentImpersonate\Events\LeaveImpersonation::class, fn () => session()->forget(\App\Support\VerComo::CLAVE));
    }
}

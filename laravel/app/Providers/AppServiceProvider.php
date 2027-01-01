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
        // bcrypt + verificación de las contraseñas scrypt heredadas de la app Node.
        $this->app->bind(\Filament\Auth\Http\Responses\Contracts\LoginResponse::class, \App\Http\Responses\RespuestaLogin::class);
        Hash::extend('furbytes', fn () => new HasherFurbytes(config('hashing.bcrypt', [])));
    }
}

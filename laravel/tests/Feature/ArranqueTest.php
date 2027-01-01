<?php

use App\Models\Usuario;
use Illuminate\Support\Facades\Hash;

it('ADMIN_EMAIL/ADMIN_PASSWORD solo se aplican si no hay ningún admin', function () {
    config(['furbytes.admin_email' => 'Jefe@Prueba.test', 'furbytes.admin_password' => 'clave-inicial-123', 'furbytes.db_node' => '/no/existe.db']);
    $this->artisan('furbytes:arrancar')->assertSuccessful();
    $a = Usuario::where('email', 'jefe@prueba.test')->first();
    expect($a->rol)->toBe('admin')->and(Hash::check('clave-inicial-123', $a->clave_hash))->toBeTrue();
    config(['furbytes.admin_email' => 'otro@prueba.test']);
    $this->artisan('furbytes:arrancar')->assertSuccessful();
    expect(Usuario::where('email', 'otro@prueba.test')->exists())->toBeFalse();
});

it('no convierte en admin una cuenta existente', function () {
    $c = cuenta('cliente');
    config(['furbytes.admin_email' => $c->email, 'furbytes.admin_password' => 'clave-inicial-123', 'furbytes.db_node' => '/no/existe.db']);
    $this->artisan('furbytes:arrancar')->assertSuccessful();
    expect($c->fresh()->rol)->toBe('cliente')->and(Usuario::where('rol', 'admin')->count())->toBe(0);
});

it('crear-admin actualiza la contraseña de un admin y no convierte clientes', function () {
    $a = admin();
    $this->artisan('furbytes:crear-admin', ['email' => $a->email])->expectsQuestion('Contraseña (mínimo 10 caracteres)', 'nueva-clave-segura')->assertSuccessful();
    expect(Hash::check('nueva-clave-segura', $a->fresh()->clave_hash))->toBeTrue();
    $c = cuenta('cliente');
    $this->artisan('furbytes:crear-admin', ['email' => $c->email])->expectsQuestion('Contraseña (mínimo 10 caracteres)', 'nueva-clave-segura')->assertFailed();
    expect($c->fresh()->rol)->toBe('cliente');
});

it('la importación se salta si ya hay cuentas o no existe la base Node', function () {
    $this->artisan('furbytes:importar', ['ruta' => '/no/existe.db', '--si-vacia' => true])->assertSuccessful();
    $this->artisan('furbytes:importar', ['ruta' => '/no/existe.db'])->assertFailed();
});

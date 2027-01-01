<?php

use App\Filament\Auth\Postular;
use App\Filament\Auth\Registro;
use App\Models\Dev;
use App\Models\Usuario;
use App\Support\Modulos;
use Filament\Facades\Filament;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Livewire\Livewire;

beforeEach(fn () => Mail::fake());

function registrar(array $datos)
{
    Filament::setCurrentPanel('cliente');

    return Livewire::test(Registro::class)->fillForm($datos + ['name' => 'Ana', 'email' => 'ana@prueba.test', 'password' => 'clave-segura-123', 'passwordConfirmation' => 'clave-segura-123'])->call('register');
}

it('crea un cliente sin verificar, con hash y sesión iniciada; no se elige el rol', function () {
    registrar(['empresa' => 'Ana SpA', 'rol' => 'admin'])->assertHasNoFormErrors();
    $u = Usuario::where('email', 'ana@prueba.test')->first();
    expect($u->rol)->toBe('cliente')->and((bool) $u->verificado)->toBeFalse()->and(Hash::check('clave-segura-123', $u->clave_hash))->toBeTrue()
        ->and(auth()->id())->toBe($u->id);
});

it('correo ya registrado: error y no cambia la contraseña existente', function () {
    $c = cuenta('cliente');
    registrar(['email' => $c->email])->assertHasFormErrors(['email']);
    expect(Hash::check('clave-de-prueba-123', $c->fresh()->clave_hash))->toBeTrue();
});

it('con el registro apagado la página no existe', function () {
    Modulos::fijar('registro', false);
    $this->get('/portal/cliente/register')->assertNotFound();
});

function postular(array $datos)
{
    Filament::setCurrentPanel('dev');

    return Livewire::test(Postular::class)->fillForm($datos + ['name' => 'Leo', 'email' => 'leo@prueba.test', 'alias' => 'leodev', 'fecha_nacimiento' => '1998-03-03',
        'habilidades' => 'Laravel', 'password' => 'clave-segura-123', 'passwordConfirmation' => 'clave-segura-123', 'acepta' => true])->call('register');
}

it('un dev postula y queda pendiente', function () {
    Modulos::fijar('postulacion', true);
    postular([])->assertHasNoFormErrors();
    $u = Usuario::where('email', 'leo@prueba.test')->first();
    expect($u->rol)->toBe('dev')->and(Dev::find($u->id)->estado)->toBe('postulando');
    $this->get('/postular')->assertRedirect('/portal/dev/register');
});

it('postulación: alias único y condiciones obligatorias', function () {
    Modulos::fijar('postulacion', true);
    dev(['alias' => 'leodev']);
    postular([])->assertHasFormErrors(['alias']);
    postular(['alias' => 'otro', 'acepta' => false])->assertHasFormErrors(['acepta']);
});

it('los menores están bloqueados por defecto y bajo la edad mínima no se postula', function () {
    Modulos::fijar('postulacion', true);
    postular(['fecha_nacimiento' => now()->subYears(16)->format('Y-m-d')])->assertHasFormErrors(['fecha_nacimiento']);
    Modulos::fijar('menores', true);
    config(['furbytes.edad_minima' => 14]);
    postular(['fecha_nacimiento' => now()->subYears(12)->format('Y-m-d'), 'tutor_email' => 'mama@prueba.test'])->assertHasFormErrors(['fecha_nacimiento']);
});

it('un menor necesita el correo del tutor; se crea la cuenta del tutor y se le invita', function () {
    Modulos::fijar('postulacion', true);
    Modulos::fijar('menores', true);
    config(['furbytes.edad_minima' => 14]);
    postular(['fecha_nacimiento' => now()->subYears(16)->format('Y-m-d'), 'tutor_email' => 'mama@prueba.test'])->assertHasNoFormErrors();
    $tutor = Usuario::where('email', 'mama@prueba.test')->first();
    expect($tutor->rol)->toBe('tutor')->and(Dev::where('alias', 'leodev')->first()->tutor_id)->toBe($tutor->id)
        ->and(Dev::where('alias', 'leodev')->first()->max_casos)->toBe(1);
    app()->terminate();
    Mail::assertSent(\App\Mail\Aviso::class, fn ($m) => $m->hasTo('mama@prueba.test') && str_contains($m->url, '/portal/tutor/password-reset/reset'));
});

it('con las postulaciones cerradas la página no existe', function () {
    Modulos::fijar('postulacion', false);
    $this->get('/portal/dev/register')->assertNotFound();
});

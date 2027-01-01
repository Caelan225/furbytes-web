<?php

use App\Filament\Admin\Resources\Cuentas\Pages\ManageCuentas;
use App\Models\Actividad;
use App\Models\Dev;
use App\Models\Factura;
use App\Models\Usuario;
use App\Support\Cuentas;
use App\Support\Principal;
use Filament\Facades\Filament;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;
use Livewire\Livewire;
use STS\FilamentImpersonate\Facades\Impersonation;

beforeEach(function () {
    Filament::setCurrentPanel('admin');
    Mail::fake();
    $this->principal = admin();
    $this->actingAs($this->principal);
});

it('lista las cuentas', function () {
    $c = cuenta('cliente');
    Livewire::test(ManageCuentas::class)->assertOk()->assertCanSeeTableRecords([$this->principal, $c]);
});

it('el admin más antiguo es el principal; se puede traspasar', function () {
    $otro = admin();
    expect(Principal::id())->toBe($this->principal->id);
    Cuentas::traspasarPrincipal($this->principal, $otro);
    expect(Principal::id())->toBe($otro->id);
    expect(fn () => Cuentas::crear($this->principal, ['rol' => 'cliente', 'email' => 'x@y.cl', 'nombre' => 'X']))
        ->toThrow(\Symfony\Component\HttpKernel\Exception\HttpException::class);
});

it('un admin que no es el principal no ve los controles de edición', function () {
    $otro = admin();
    $c = cuenta('cliente');
    como($otro);
    Livewire::test(ManageCuentas::class)->assertTableActionHidden('edit', $c)->assertActionHidden('create');
});

it('crea cuentas con contraseña listas para entrar; sin contraseña envía invitación', function () {
    $u = Cuentas::crear($this->principal, ['rol' => 'cliente', 'email' => 'Lista@Prueba.test', 'nombre' => 'Lista', 'password' => 'una-clave-larga']);
    expect($u->email)->toBe('lista@prueba.test')->and((bool) $u->verificado)->toBeTrue()->and(Hash::check('una-clave-larga', $u->clave_hash))->toBeTrue();
    $i = Cuentas::crear($this->principal, ['rol' => 'admin', 'email' => 'nuevo@prueba.test', 'nombre' => 'Nuevo']);
    expect($i->clave_hash)->toBeNull();
    Mail::assertSent(\App\Mail\Aviso::class, fn ($m) => $m->hasTo('nuevo@prueba.test') && str_contains($m->asunto, 'administrador') && str_contains($m->url, '/portal/admin/password-reset/reset'));
});

it('no se puede usar un correo ya registrado', function () {
    $c = cuenta('cliente');
    Livewire::test(ManageCuentas::class)->callAction('create', ['rol' => 'cliente', 'email' => $c->email, 'nombre' => 'Otro'])->assertHasActionErrors(['email']);
});

it('crea devs con su ficha', function () {
    $u = Cuentas::crear($this->principal, ['rol' => 'dev', 'email' => 'd@p.test', 'nombre' => 'D', 'alias' => 'dpro', 'fecha_nacimiento' => '1990-01-01', 'password' => 'clave-muy-larga']);
    expect(Dev::find($u->id))->alias->toBe('dpro')->estado->toBe('aprobado');
    expect(fn () => Cuentas::crear($this->principal, ['rol' => 'dev', 'email' => 'e@p.test', 'nombre' => 'E']))->toThrow(ValidationException::class);
});

it('una cuenta puede tener varios roles y el admin hereda todos', function () {
    $u = Cuentas::crear($this->principal, ['rol' => 'cliente', 'email' => 'v@p.test', 'nombre' => 'V', 'roles_extra' => ['tutor', 'cliente'], 'password' => 'clave-muy-larga']);
    expect($u->fresh()->roles())->toBe(['cliente', 'tutor']);
    expect($this->principal->roles())->toBe(Usuario::ROLES);
    como($u)->get('/portal/tutor')->assertOk();
    como($u)->get('/portal/dev')->assertForbidden();
});

it('el admin puede crearse su ficha de dev (para su correo)', function () {
    Cuentas::actualizar($this->principal, $this->principal, ['rol' => 'admin', 'email' => $this->principal->email, 'nombre' => 'A', 'roles_extra' => ['dev'], 'alias' => 'jefe', 'fecha_nacimiento' => '1980-01-01']);
    expect(Dev::find($this->principal->id)->alias)->toBe('jefe');
});

it('cambiar el rol o desactivar cierra las sesiones de la cuenta', function () {
    $c = cuenta('cliente');
    DB::table('sessions')->insert(['id' => 'abc', 'user_id' => $c->id, 'payload' => '', 'last_activity' => time()]);
    Cuentas::actualizar($this->principal, $c, ['rol' => 'tutor', 'email' => $c->email, 'nombre' => $c->nombre]);
    expect(DB::table('sessions')->where('user_id', $c->id)->count())->toBe(0);
});

it('protege al principal de sí mismo y deja siempre un admin activo', function () {
    $p = $this->principal;
    expect(fn () => Cuentas::actualizar($p, $p, ['rol' => 'cliente', 'email' => $p->email, 'nombre' => 'x']))->toThrow(ValidationException::class)
        ->and(fn () => Cuentas::actualizar($p, $p, ['rol' => 'admin', 'activo' => false, 'email' => $p->email, 'nombre' => 'x']))->toThrow(ValidationException::class)
        ->and(fn () => Cuentas::borrar($p, $p))->toThrow(ValidationException::class)
        ->and(fn () => Cuentas::fijarClave($p, $p, 'nueva-clave-larga'))->toThrow(ValidationException::class);
});

it('fija contraseñas y cierra sesiones', function () {
    $c = cuenta('cliente');
    DB::table('sessions')->insert(['id' => 'xyz', 'user_id' => $c->id, 'payload' => '', 'last_activity' => time()]);
    Cuentas::fijarClave($this->principal, $c, 'otra-clave-segura');
    expect(Hash::check('otra-clave-segura', $c->fresh()->clave_hash))->toBeTrue()->and(DB::table('sessions')->count())->toBe(0);
});

it('borra cuentas sin facturas; con facturas hay que desactivarlas', function () {
    $a = cuenta('cliente');
    $b = cuenta('cliente');
    Factura::create(['cliente_id' => $b->id, 'fecha_emision' => '2026-01-01', 'fecha_vencimiento' => '2026-01-02', 'estado' => 'borrador']);
    Cuentas::borrar($this->principal, $a);
    expect(Usuario::find($a->id))->toBeNull();
    expect(fn () => Cuentas::borrar($this->principal, $b))->toThrow(ValidationException::class);
});

it('cambiar el correo invalida los enlaces pendientes', function () {
    $c = cuenta('cliente');
    Cuentas::enlace($c);
    expect(DB::table('password_reset_tokens')->where('email', $c->email)->count())->toBe(1);
    Cuentas::actualizar($this->principal, $c, ['rol' => 'cliente', 'email' => 'nuevo@correo.test', 'nombre' => $c->nombre]);
    expect(DB::table('password_reset_tokens')->count())->toBe(0);
});

it('"ver como" en solo lectura: ve todo, no cambia nada', function () {
    $c = cuenta('cliente');
    Livewire::test(ManageCuentas::class)->callTableAction('ver_como', $c);
    expect(Impersonation::isImpersonating())->toBeTrue()->and(auth()->id())->toBe($c->id);
    expect(fn () => $c->fresh()->update(['nombre' => 'Hackeado']))->toThrow(ValidationException::class);
    expect($c->fresh()->nombre)->not->toBe('Hackeado');
    expect(Actividad::where('accion', 'ver_como')->exists())->toBeTrue();
});

it('"ver como" con escritura: actúa como la cuenta y queda registrado', function () {
    $c = cuenta('cliente');
    Livewire::test(ManageCuentas::class)->callTableAction('ver_como_escritura', $c);
    $c->fresh()->update(['nombre' => 'Cambiado por admin']);
    expect($c->fresh()->nombre)->toBe('Cambiado por admin');
    $a = Actividad::where('accion', 'accion_como')->first();
    expect($a->usuario_id)->toBe($this->principal->id)->and($a->detalle)->toContain('como '.$c->email);
});

it('no se puede "ver como" a otro admin ni a una cuenta inactiva', function () {
    $otro = admin();
    $inactiva = cuenta('cliente', ['activo' => false]);
    Livewire::test(ManageCuentas::class)->assertTableActionHidden('ver_como', $otro)->assertTableActionHidden('ver_como', $inactiva);
});

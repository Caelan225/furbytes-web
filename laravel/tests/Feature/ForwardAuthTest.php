<?php

use App\Filament\Auth\Entrar;
use App\Support\Siguiente;
use Filament\Facades\Filament;
use Livewire\Livewire;

it('sin sesión de admin: 302 al login con next; con admin: 200', function () {
    $this->withHeaders(['X-Forwarded-Host' => 'panel.furbytes.xyz', 'X-Forwarded-Uri' => '/proyectos?x=1'])
        ->get('/portal/api/forward-auth')->assertRedirect(url('/portal/admin/login').'?next='.rawurlencode('http://panel.furbytes.xyz/proyectos?x=1'));
    $this->actingAs(cuenta('cliente'))->get('/portal/api/forward-auth')->assertRedirect();
    como(admin(['email' => 'jefe@prueba.test']))->get('/portal/api/forward-auth')->assertOk()->assertHeader('X-Auth-User', 'jefe@prueba.test');
});

it('host ajeno: redirige al login sin next', function () {
    $this->withHeaders(['X-Forwarded-Host' => 'malo.com'])->get('/portal/api/forward-auth')->assertRedirect(url('/portal/admin/login'));
});

it('validar next rechaza redirecciones abiertas', function () {
    expect(Siguiente::validar('https://panel.furbytes.xyz/a'))->toBe('https://panel.furbytes.xyz/a')
        ->and(Siguiente::validar('https://furbytes.xyz'))->not->toBeNull()
        ->and(Siguiente::validar('https://furbytes.xyz.malo.com/'))->toBeNull()
        ->and(Siguiente::validar('https://malofurbytes.xyz/'))->toBeNull()
        ->and(Siguiente::validar('https://user:pw@panel.furbytes.xyz/'))->toBeNull()
        ->and(Siguiente::validar('javascript:alert(1)'))->toBeNull()
        ->and(Siguiente::validar('//panel.furbytes.xyz'))->toBeNull();
});

it('tras el login, un admin vuelve a next; un cliente no', function () {
    Filament::setCurrentPanel('admin');
    $a = admin();
    $this->get('/portal/admin/login?next='.rawurlencode('https://panel.furbytes.xyz/x'));
    Livewire::test(Entrar::class)->fillForm(['email' => $a->email, 'password' => 'clave-de-prueba-123'])->call('authenticate')
        ->assertRedirect('https://panel.furbytes.xyz/x');
    auth()->logout();
    Filament::setCurrentPanel('cliente');
    $c = cuenta('cliente');
    $this->get('/portal/cliente/login?next='.rawurlencode('https://panel.furbytes.xyz/x'));
    Livewire::test(Entrar::class)->fillForm(['email' => $c->email, 'password' => 'clave-de-prueba-123'])->call('authenticate')
        ->assertRedirect(url('/portal/cliente'));
});

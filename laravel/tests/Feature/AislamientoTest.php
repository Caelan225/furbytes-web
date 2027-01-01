<?php

use App\Filament\Cliente\Resources\Facturas\Pages\ManageFacturas;
use App\Filament\Cliente\Resources\Pagos\Pages\ManagePagos;
use App\Filament\Cliente\Resources\Servicios\Pages\ManageServicios;
use App\Models\Factura;
use App\Models\Servicio;
use App\Support\Facturas;
use Filament\Facades\Filament;
use Livewire\Livewire;

beforeEach(function () {
    Filament::setCurrentPanel('cliente');
    $this->yo = cuenta('cliente');
    $this->otro = cuenta('cliente');
    $this->actingAs($this->yo);
});

function emitida(int $cliente): Factura
{
    $f = Factura::create(['cliente_id' => $cliente, 'fecha_emision' => '2026-12-01', 'fecha_vencimiento' => '2099-12-10', 'estado' => 'borrador']);
    Facturas::guardarLineas($f, [['descripcion' => 'x', 'cantidad' => 1, 'precio_unitario' => 1000]]);
    Facturas::emitir($f);

    return $f->fresh();
}

it('facturas: solo las propias y sin borradores', function () {
    $mia = emitida($this->yo->id);
    $ajena = emitida($this->otro->id);
    $borrador = Factura::create(['cliente_id' => $this->yo->id, 'fecha_emision' => '2026-12-01', 'fecha_vencimiento' => '2026-12-10', 'estado' => 'borrador']);
    Livewire::test(ManageFacturas::class)->assertCanSeeTableRecords([$mia])->assertCanNotSeeTableRecords([$ajena, $borrador]);
    $this->get("/portal/factura/{$ajena->id}")->assertNotFound();
    $this->get("/portal/factura/{$borrador->id}")->assertNotFound();
});

it('servicios y pagos solo incluyen lo propio', function () {
    $s1 = Servicio::create(['cliente_id' => $this->yo->id, 'nombre' => 'Hosting', 'precio' => 100, 'periodicidad' => 'mensual', 'estado' => 'activo', 'fecha_inicio' => '2026-01-01']);
    $s2 = Servicio::create(['cliente_id' => $this->otro->id, 'nombre' => 'Otro', 'precio' => 100, 'periodicidad' => 'mensual', 'estado' => 'activo', 'fecha_inicio' => '2026-01-01']);
    Livewire::test(ManageServicios::class)->assertCanSeeTableRecords([$s1])->assertCanNotSeeTableRecords([$s2]);
    $p1 = Facturas::registrarPago(emitida($this->yo->id), 500, '2026-12-02', 'transferencia');
    $p2 = Facturas::registrarPago(emitida($this->otro->id), 500, '2026-12-02', 'transferencia');
    Livewire::test(ManagePagos::class)->assertCanSeeTableRecords([$p1])->assertCanNotSeeTableRecords([$p2]);
});

it('el perfil solo modifica al propio usuario y no cambia correo ni rol', function () {
    Livewire::test(\App\Filament\Auth\Perfil::class)
        ->fillForm(['nombre' => 'Nuevo nombre', 'empresa' => 'Mi SpA', 'email' => 'otro@correo.test', 'rol' => 'admin', 'currentPassword' => 'clave-de-prueba-123'])
        ->call('save')->assertHasNoFormErrors();
    $u = $this->yo->fresh();
    expect($u->nombre)->toBe('Nuevo nombre')->and($u->empresa)->toBe('Mi SpA')->and($u->email)->not->toBe('otro@correo.test')->and($u->rol)->toBe('cliente');
});

it('un cliente no entra a los paneles de admin, dev ni tutor', function () {
    $this->get('/portal/admin')->assertForbidden();
    $this->get('/portal/dev')->assertForbidden();
    $this->get('/portal/tutor')->assertForbidden();
    $this->get('/portal/cliente')->assertOk();
});

it('identificadores no válidos: 404, no error interno', function () {
    $this->get('/portal/factura/abc')->assertNotFound();
    $this->get('/portal/cliente/casos/999999')->assertNotFound();
});

it('sin sesión redirige al login', function () {
    auth()->logout();
    $this->get('/portal/cliente')->assertRedirect('/portal/cliente/login');
    $this->get('/portal/factura/1')->assertRedirect('/portal/cliente/login');
});

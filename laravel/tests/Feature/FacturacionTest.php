<?php

use App\Filament\Admin\Resources\Facturas\Pages\CreateFactura;
use App\Filament\Admin\Resources\Facturas\Pages\EditFactura;
use App\Models\Factura;
use App\Models\Servicio;
use App\Support\Facturas;
use Filament\Facades\Filament;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;
use Livewire\Livewire;

beforeEach(function () {
    Filament::setCurrentPanel('admin');
    Mail::fake();
    $this->admin = admin();
    $this->cliente = cuenta('cliente');
    $this->actingAs($this->admin);
});

function factura(int $clienteId, array $lineas = [['descripcion' => 'Web', 'cantidad' => 1, 'precio_unitario' => 10000000]], string $venc = '2099-01-10'): Factura
{
    $f = Factura::create(['cliente_id' => $clienteId, 'fecha_emision' => '2026-12-01', 'fecha_vencimiento' => $venc, 'estado' => 'borrador', 'total' => 0]);
    Facturas::guardarLineas($f, $lineas);

    return $f->fresh();
}

it('crea una factura desde el panel con totales calculados en el servidor', function () {
    Livewire::test(CreateFactura::class)->fillForm([
        'cliente_id' => $this->cliente->id, 'moneda' => 'CLP', 'fecha_emision' => '2026-12-01', 'fecha_vencimiento' => '2026-12-15', 'notas' => '',
        'lineas' => [['descripcion' => 'Diseño', 'cantidad' => 2, 'precio_unitario' => '15000', 'servicio_id' => null]],
    ])->call('create')->assertHasNoFormErrors();
    $f = Factura::first();
    expect($f->total)->toBe(3000000)->and($f->estado)->toBe('borrador')->and($f->numero)->toBeNull();
});

it('valida: vencimiento posterior a la emisión y al menos una línea', function () {
    Livewire::test(CreateFactura::class)->fillForm([
        'cliente_id' => $this->cliente->id, 'moneda' => 'CLP', 'fecha_emision' => '2026-12-10', 'fecha_vencimiento' => '2026-12-01', 'lineas' => [],
    ])->call('create')->assertHasFormErrors(['fecha_vencimiento', 'lineas']);
});

it('numeración correlativa: los borradores no consumen número', function () {
    config(['furbytes.factura_inicial' => 100]);
    $a = factura($this->cliente->id);
    factura($this->cliente->id);
    $c = factura($this->cliente->id);
    Facturas::emitir($a);
    Facturas::emitir($c);
    expect($a->fresh()->numero)->toBe(100)->and($c->fresh()->numero)->toBe(101);
    expect(fn () => Facturas::emitir($a->fresh()))->toThrow(ValidationException::class);
});

it('pagos parciales, pago que salda y exceso rechazado', function () {
    $f = factura($this->cliente->id);
    Facturas::emitir($f);
    Facturas::registrarPago($f, 4000000, '2026-12-02', 'transferencia');
    expect($f->fresh()->estado)->toBe('pendiente')->and(Facturas::saldo($f->fresh()))->toBe(6000000);
    expect(fn () => Facturas::registrarPago($f, 7000000, '2026-12-02', 'transferencia'))->toThrow(ValidationException::class);
    Facturas::registrarPago($f, 6000000, '2026-12-03', 'efectivo');
    expect($f->fresh()->estado)->toBe('pagada')->and($f->fresh()->pagada_en)->toBe('2026-12-03');
});

it('borrar un pago devuelve la factura a pendiente', function () {
    $f = factura($this->cliente->id);
    Facturas::emitir($f);
    $p = Facturas::registrarPago($f, 10000000, '2026-12-02', 'transferencia');
    Facturas::borrarPago($p);
    expect($f->fresh()->estado)->toBe('pendiente')->and($f->fresh()->pagada_en)->toBeNull();
});

it('marcar como pagada registra un pago por el saldo', function () {
    $f = factura($this->cliente->id);
    Facturas::emitir($f);
    Facturas::registrarPago($f, 1000000, '2026-12-02', 'transferencia');
    Facturas::marcarPagada($f, '2026-12-05', 'efectivo');
    expect($f->fresh()->estado)->toBe('pagada')->and($f->pagos()->sum('importe'))->toBe(10000000);
});

it('una factura emitida no cambia de importes; se anula solo sin pagos', function () {
    $f = factura($this->cliente->id);
    Facturas::emitir($f);
    Livewire::test(EditFactura::class, ['record' => $f->id])
        ->fillForm(['fecha_vencimiento' => '2099-02-01', 'notas' => 'nota nueva', 'lineas' => [['descripcion' => 'Otra', 'cantidad' => 9, 'precio_unitario' => '1', 'servicio_id' => null]]])
        ->call('save');
    $f->refresh();
    expect($f->total)->toBe(10000000)->and($f->notas)->toBe('nota nueva')->and($f->fecha_vencimiento)->toBe('2099-02-01');
    Facturas::registrarPago($f, 100, '2026-12-02', 'transferencia');
    expect(fn () => Facturas::anular($f))->toThrow(ValidationException::class);
    Facturas::borrarPago($f->pagos()->first());
    Facturas::anular($f);
    expect($f->fresh()->estado)->toBe('anulada');
});

it('emitir avisa al cliente por correo', function () {
    $f = factura($this->cliente->id);
    Livewire::test(EditFactura::class, ['record' => $f->id])->callAction('emitir');
    expect($f->fresh()->estado)->toBe('pendiente');
    Mail::assertSent(\App\Mail\Aviso::class, fn ($m) => $m->hasTo($this->cliente->email) && str_contains($m->asunto, 'Nueva factura'));
});

it('recordatorios: uno antes de vencer y otro al vencer, sin repetir', function () {
    config(['furbytes.recordatorio_dias' => 3]);
    $f = factura($this->cliente->id, venc: '2026-12-20');
    Facturas::emitir($f);
    $f->update(['aviso_previo_en' => null]);
    expect(Facturas::revisarVencimientos('2026-12-10'))->toBe(0)
        ->and(Facturas::revisarVencimientos('2026-12-18'))->toBe(1)
        ->and(Facturas::revisarVencimientos('2026-12-19'))->toBe(0)
        ->and(Facturas::revisarVencimientos('2026-12-21'))->toBe(1)
        ->and(Facturas::revisarVencimientos('2026-12-22'))->toBe(0);
});

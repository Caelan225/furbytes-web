<?php

use App\Models\Factura;
use App\Support\Facturas;

it('pendiente con vencimiento pasado es vencida; el mismo día sigue pendiente', function () {
    $f = new Factura(['estado' => 'pendiente', 'fecha_vencimiento' => '2026-12-10']);
    expect($f->estadoEfectivo('2026-12-11'))->toBe('vencida')
        ->and($f->estadoEfectivo('2026-12-10'))->toBe('pendiente');
});

it('pagada, anulada y borrador no se vuelven vencidas', function () {
    foreach (['pagada', 'anulada', 'borrador'] as $e) {
        expect((new Factura(['estado' => $e, 'fecha_vencimiento' => '2020-01-01']))->estadoEfectivo('2026-01-01'))->toBe($e);
    }
});

it('CLP redondea a pesos enteros y USD a centavos', function () {
    expect(Facturas::redondear(1234567, 'CLP'))->toBe(1234600)
        ->and(Facturas::redondear(1234.6, 'USD'))->toBe(1235);
});

it('calcularTotales suma las líneas redondeadas', function () {
    $r = Facturas::calcularTotales([['cantidad' => 1.5, 'precio_unitario' => 333333], ['cantidad' => 2, 'precio_unitario' => 100000]], 'CLP');
    expect($r['lineas'][0]['importe'])->toBe(500000)->and($r['total'])->toBe(700000);
});

it('formatea números y montos', function () {
    expect(Facturas::numeroTexto(12))->toBe('F-000012')->and(Facturas::numeroTexto(null))->toBe('Borrador')
        ->and(Facturas::formatear(1500000, 'CLP'))->toBe('$15.000')
        ->and(Facturas::formatear(150050, 'USD'))->toBe('US$1.500,50');
});

it('hoy usa la zona horaria del negocio', function () {
    config(['furbytes.zona' => 'America/Santiago']);
    $this->travelTo(\Carbon\Carbon::parse('2027-01-01 02:00:00', 'UTC'));
    expect(Facturas::hoy())->toBe('2026-12-31');
});

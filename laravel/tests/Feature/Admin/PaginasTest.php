<?php

use App\Models\Caso;
use App\Models\Dev;
use App\Models\Factura;

// Cada página del panel admin se abre sin errores con datos de ejemplo.
it('abre todas las páginas del admin', function () {
    $a = admin();
    $c = cuenta('cliente');
    $d = cuenta('dev');
    Dev::create(['usuario_id' => $d->id, 'alias' => 'pixel', 'fecha_nacimiento' => '2000-01-01', 'estado' => 'aprobado']);
    $f = Factura::create(['cliente_id' => $c->id, 'fecha_emision' => '2026-12-01', 'fecha_vencimiento' => '2026-12-10', 'estado' => 'borrador', 'total' => 0]);
    $caso = Caso::create(['cliente_id' => $c->id, 'titulo' => 'Web', 'descripcion' => 'Una web', 'estado' => 'aceptado', 'asignado_a' => $d->id]);
    $caso->mensajes()->create(['autor_id' => $c->id, 'canal' => 'cliente', 'texto' => 'hola']);
    $this->actingAs($a);
    foreach (['', '/cuentas', '/facturas', '/facturas/crear', "/facturas/{$f->id}/editar", '/servicios', '/pagos', '/casos', "/casos/{$caso->id}",
        "/casos/{$caso->id}/editar", '/devs', '/pagos-dev', '/actividad', '/modulos', '/textos-sitio', '/ofertas', '/proyectos', '/catalogo', '/articulos'] as $ruta) {
        $this->get("/portal/admin$ruta")->assertOk();
    }
    $this->get("/portal/factura/{$f->id}")->assertOk()->assertSee('Borrador');
});

it('no deja entrar al admin a un cliente', function () {
    $this->actingAs(cuenta('cliente'))->get('/portal/admin')->assertForbidden();
});

it('un cliente solo ve sus facturas emitidas', function () {
    $c = cuenta('cliente');
    $otro = cuenta('cliente');
    $f = Factura::create(['cliente_id' => $c->id, 'numero' => 1, 'fecha_emision' => '2026-12-01', 'fecha_vencimiento' => '2026-12-10', 'estado' => 'pendiente', 'total' => 100]);
    $this->actingAs($c)->get("/portal/factura/{$f->id}")->assertOk()->assertSee('F-000001');
    $this->actingAs($otro)->get("/portal/factura/{$f->id}")->assertNotFound();
});

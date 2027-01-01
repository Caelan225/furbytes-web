<?php

use App\Models\Articulo;
use App\Models\Catalogo;
use App\Models\Proyecto;
use App\Support\Modulos;

it('las páginas públicas responden', function () {
    $this->seed();
    foreach (['/', '/contacto', '/proyectos', '/planes', '/blog'] as $r) {
        $this->get($r)->assertOk();
    }
    $this->get('/index.html')->assertRedirect('/');
});

it('el catálogo público muestra solo lo publicado y oculta los precios marcados', function () {
    Catalogo::query()->delete();
    Catalogo::create(['nombre' => 'Landing visible', 'precio' => 30000000, 'publico' => 1, 'mostrar_precio' => 0, 'categoria' => 'web', 'periodicidad' => 'unico', 'moneda' => 'CLP', 'activo' => 1]);
    Catalogo::create(['nombre' => 'Interno secreto', 'precio' => 100, 'publico' => 0, 'categoria' => 'web', 'periodicidad' => 'unico', 'moneda' => 'CLP', 'activo' => 1]);
    $this->get('/planes')->assertSee('Landing visible')->assertDontSee('Interno secreto')->assertDontSee('$300.000');
});

it('el blog oculta los borradores y los proyectos no publicados', function () {
    $a = admin();
    Articulo::create(['titulo' => 'Publicado', 'slug' => 'publicado', 'cuerpo' => 'x', 'autor_id' => $a->id, 'publicado_en' => now()->subDay()]);
    Articulo::create(['titulo' => 'Borrador', 'slug' => 'borrador', 'cuerpo' => 'x', 'autor_id' => $a->id, 'publicado_en' => null]);
    $this->get('/blog')->assertSee('Publicado')->assertDontSee('Borrador');
    $this->get('/blog/borrador')->assertNotFound();
    Proyecto::create(['titulo' => 'Oculto', 'slug' => 'oculto', 'publicado' => 0]);
    $this->get('/proyectos/oculto')->assertNotFound();
});

it('los módulos tienen sus valores por defecto y solo un admin los cambia', function () {
    expect(Modulos::activo('menores'))->toBeFalse()->and(Modulos::activo('casos'))->toBeTrue();
    $this->actingAs(cuenta('cliente'))->get('/portal/admin/modulos')->assertForbidden();
    como(admin())->get('/portal/admin/modulos')->assertOk();
});

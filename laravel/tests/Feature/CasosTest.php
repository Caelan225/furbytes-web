<?php

use App\Models\Actividad;
use App\Models\Caso;
use App\Models\Dev;
use App\Models\Factura;
use App\Models\PagoDev;
use App\Support\Casos;
use App\Support\Devs;
use App\Support\Modulos;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;
use Filament\Facades\Filament;
use Livewire\Livewire;

beforeEach(function () {
    Mail::fake();
    $this->admin = admin();
    $this->cliente = cuenta('cliente');
});

$datos = fn (array $extra = []) => $extra + ['titulo' => 'Mi web', 'descripcion' => 'Necesito una web', 'enlaces' => "https://ejemplo.cl\nhttps://otro.cl"];

it('el cliente envía un caso y lo ve; otro cliente no', function () use ($datos) {
    $caso = Casos::crear($this->cliente, $datos());
    expect($caso->estado)->toBe('recibido');
    Mail::assertSent(\App\Mail\Aviso::class, fn ($m) => $m->hasTo($this->admin->email));
    como($this->cliente)->get("/portal/cliente/casos/{$caso->id}")->assertOk()->assertSee('Mi web');
    como(cuenta('cliente'))->get("/portal/cliente/casos/{$caso->id}")->assertNotFound();
});

it('valida los enlaces del caso y limita los casos sin revisar', function () use ($datos) {
    expect(fn () => Casos::crear($this->cliente, $datos(['enlaces' => 'javascript:alert(1)'])))->toThrow(ValidationException::class);
    foreach (range(1, 5) as $i) {
        Casos::crear($this->cliente, $datos());
    }
    expect(fn () => Casos::crear($this->cliente, $datos()))->toThrow(ValidationException::class);
});

it('apagar el módulo de casos impide enviar nuevos pero deja verlos', function () use ($datos) {
    $caso = Casos::crear($this->cliente, $datos());
    Modulos::fijar('casos', false);
    expect(fn () => Casos::crear($this->cliente, $datos()))->toThrow(ValidationException::class);
    como($this->cliente)->get("/portal/cliente/casos/{$caso->id}")->assertOk();
});

it('no se asigna un caso sin cotización aceptada', function () use ($datos) {
    $d = dev();
    $caso = Casos::crear($this->cliente, $datos());
    expect(fn () => Casos::asignar($caso, $this->admin, $d->id, null, ''))->toThrow(ValidationException::class);
});

it('cotizar -> el cliente acepta; o rechaza; o retira el caso antes', function () use ($datos) {
    $a = Casos::crear($this->cliente, $datos());
    Casos::cotizar($a, $this->admin, 20000000, 'CLP', 'Incluye diseño', null);
    expect($a->fresh()->estado)->toBe('cotizado');
    Casos::responderCotizacion($a->fresh(), $this->cliente, true);
    expect($a->fresh()->estado)->toBe('aceptado');
    expect(fn () => Casos::cancelarPorCliente($a->fresh(), $this->cliente))->toThrow(ValidationException::class);

    $b = Casos::crear($this->cliente, $datos());
    Casos::cotizar($b, $this->admin, 100, 'CLP', 'x', null);
    Casos::responderCotizacion($b, $this->cliente, false);
    expect($b->fresh()->estado)->toBe('cancelado');

    $c = Casos::crear($this->cliente, $datos());
    Casos::cancelarPorCliente($c, $this->cliente);
    expect($c->fresh()->estado)->toBe('cancelado');
});

it('asignar al dev calcula su pago con su porcentaje', function () {
    $d = dev(['porcentaje' => 70]);
    $caso = casoAceptado($this->cliente, 10000000);
    Casos::asignar($caso, $this->admin, $d->id, null, 'Usa Laravel');
    $caso->refresh();
    expect($caso->asignado_a)->toBe($d->id)->and($caso->pago_dev)->toBe(7000000)->and($caso->estado)->toBe('en_desarrollo');
    Mail::assertSent(\App\Mail\Aviso::class, fn ($m) => $m->hasTo($d->email));
});

it('el dev ve su caso sin datos del cliente, y no ve casos ajenos', function () {
    $this->cliente->update(['empresa' => 'Empresa Secreta SpA', 'telefono' => '+56 9 1234 5678']);
    $d = dev();
    $caso = casoAceptado($this->cliente);
    Casos::asignar($caso, $this->admin, $d->id, null, 'Instrucciones claras');
    como($d)->get("/portal/dev/casos/{$caso->id}")->assertOk()->assertSee('Instrucciones claras')
        ->assertDontSee('Empresa Secreta')->assertDontSee($this->cliente->email)->assertDontSee('1234 5678');
    como(dev())->get("/portal/dev/casos/{$caso->id}")->assertNotFound();
});

it('un dev que postula no ve casos hasta que lo aprueban', function () {
    $d = dev(['estado' => 'postulando']);
    como($d)->get('/portal/dev')->assertOk();
    como($d)->get('/portal/dev/casos')->assertForbidden();
    Dev::find($d->id)->update(['estado' => 'aprobado']);
    como($d)->get('/portal/dev/casos')->assertOk();
});

it('mensajes por canal: el cliente no ve los del dev y viceversa', function () {
    $d = dev();
    $caso = casoAceptado($this->cliente);
    Casos::asignar($caso, $this->admin, $d->id, null, '');
    Casos::mensaje($caso, $this->admin, 'cliente', 'Hola cliente, avanzamos');
    Casos::mensaje($caso, $this->admin, 'dev', 'Hola dev, ojo con el checkout');
    [$mc, $md] = [$caso->mensajes()->where('canal', 'cliente')->first(), $caso->mensajes()->where('canal', 'dev')->first()];
    como($this->cliente);
    Filament::setCurrentPanel('cliente');
    Livewire::test(\App\Filament\Cliente\Resources\Casos\RelationManagers\MensajesRelationManager::class, ['ownerRecord' => $caso, 'pageClass' => \App\Filament\Cliente\Resources\Casos\Pages\VerCaso::class])
        ->assertCanSeeTableRecords([$mc])->assertCanNotSeeTableRecords([$md]);
    como($d);
    Filament::setCurrentPanel('dev');
    Livewire::test(\App\Filament\Dev\Resources\Casos\RelationManagers\MensajesRelationManager::class, ['ownerRecord' => $caso, 'pageClass' => \App\Filament\Dev\Resources\Casos\Pages\VerCaso::class])
        ->assertCanSeeTableRecords([$md])->assertCanNotSeeTableRecords([$mc]);
});


it('entrega -> cambios -> nueva entrega -> aprobada -> entregar crea borrador y pago del dev', function () {
    $d = dev(['porcentaje' => 50]);
    $caso = casoAceptado($this->cliente, 8000000);
    Casos::asignar($caso, $this->admin, $d->id, null, '');
    Casos::enviarEntrega($caso, $d, 'Primera versión', 'https://demo.cl');
    expect($caso->fresh()->estado)->toBe('en_revision');
    expect(fn () => Casos::enviarEntrega($caso->fresh(), $d, 'otra', ''))->toThrow(ValidationException::class);
    expect(fn () => Casos::entregar($caso->fresh(), $this->admin, 'Listo', true))->toThrow(ValidationException::class);
    Casos::revisarEntrega($caso->entregas()->first(), $this->admin, false, 'Falta el logo');
    expect($caso->fresh()->estado)->toBe('en_desarrollo');
    Casos::enviarEntrega($caso->fresh(), $d, 'Con logo', '');
    Casos::revisarEntrega($caso->entregas()->where('estado', 'pendiente')->first(), $this->admin, true, '');
    $fid = Casos::entregar($caso->fresh(), $this->admin, 'Aquí está tu web', true);
    $caso->refresh();
    expect($caso->estado)->toBe('entregado')->and($caso->factura_id)->toBe($fid);
    expect(Factura::find($fid))->estado->toBe('borrador')->total->toBe(8000000);
    $p = PagoDev::where('caso_id', $caso->id)->first();
    expect($p->monto)->toBe(4000000)->and($p->estado)->toBe('pendiente')->and($p->dev_id)->toBe($d->id);
});

it('el admin puede tomar un caso él mismo y entregarlo sin revisión', function () {
    $caso = casoAceptado($this->cliente);
    Casos::asignar($caso, $this->admin, $this->admin->id, null, '');
    Casos::entregar($caso->fresh(), $this->admin, 'Hecho', false);
    expect($caso->fresh()->estado)->toBe('entregado')->and(PagoDev::count())->toBe(0);
});

it('límite de casos activos del dev', function () {
    $d = dev(['max_casos' => 1]);
    Casos::asignar(casoAceptado($this->cliente), $this->admin, $d->id, null, '');
    expect(fn () => Casos::asignar(casoAceptado($this->cliente), $this->admin, $d->id, null, ''))->toThrow(ValidationException::class);
});

it('correo @furbytes.xyz: el dev lo pide y solo un admin lo activa', function () {
    $d = dev();
    Devs::pedirCorreo($d, 'Pixel');
    expect(Dev::find($d->id))->correo_alias->toBe('pixel')->correo_estado->toBe('solicitado');
    expect(fn () => Devs::pedirCorreo(dev(), 'pixel'))->toThrow(ValidationException::class);
    expect(fn () => Devs::pedirCorreo(dev(), 'admin'))->toThrow(ValidationException::class);
    \App\Support\CorreoDev::cambiar($this->admin, Dev::find($d->id), 'activo', 'pixel');
    expect(Dev::find($d->id)->correo_estado)->toBe('activo');
    expect(fn () => Devs::pedirCorreo($d, 'otro'))->toThrow(ValidationException::class);
});

it('el registro de actividad guarda lo que pasó', function () use ($datos) {
    $caso = Casos::crear($this->cliente, $datos());
    Casos::cotizar($caso, $this->admin, 100, 'CLP', 'x', null);
    expect(Actividad::pluck('accion')->all())->toContain('caso_creado', 'caso_cotizado');
});

it('sin autorización del tutor no se le puede asignar un caso a un menor', function () {
    Modulos::fijar('menores', true);
    $tutor = cuenta('tutor');
    $menor = dev(['fecha_nacimiento' => now()->subYears(16)->format('Y-m-d'), 'tutor_id' => $tutor->id]);
    $caso = casoAceptado($this->cliente);
    expect(fn () => Casos::asignar($caso, $this->admin, $menor->id, null, ''))->toThrow(ValidationException::class);
    Devs::consentimiento($tutor, Dev::find($menor->id), true);
    Casos::asignar($caso, $this->admin, $menor->id, null, '');
    expect($caso->fresh()->asignado_a)->toBe($menor->id);
    como($tutor)->get('/portal/tutor/supervisados')->assertOk()->assertSee('Autorizado');
    Devs::consentimiento($tutor, Dev::find($menor->id), false);
    expect(Dev::find($menor->id)->consentimiento_en)->toBeNull();
    expect(fn () => Devs::consentimiento(cuenta('tutor'), Dev::find($menor->id), true))->toThrow(\Symfony\Component\HttpKernel\Exception\NotFoundHttpException::class);
});

it('con menores apagado, un menor aprobado no está disponible', function () {
    $menor = dev(['fecha_nacimiento' => now()->subYears(16)->format('Y-m-d'), 'consentimiento_en' => now()->toIso8601String()]);
    $c = collect(Casos::candidatos())->firstWhere('id', $menor->id);
    expect($c['disponible'])->toBeFalse()->and($c['motivo'])->toContain('menores');
});

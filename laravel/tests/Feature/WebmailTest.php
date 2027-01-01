<?php

use App\Filament\Compartido\Correos\Pages\ListCorreos;
use App\Filament\Compartido\Correos\Pages\VerCorreo;
use App\Mail\CorreoSaliente;
use App\Models\Ajuste;
use App\Models\Correo;
use App\Support\Webmail;
use Filament\Facades\Filament;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;
use Livewire\Livewire;

function crudo(string $para = 'pixel@furbytes.xyz', string $html = '<p>Hola <b>mundo</b><script>alert(1)</script><img src="cid:logo1"></p>'): string
{
    $b = 'BORDE123';

    return "From: Ana Cliente <ana@cliente.cl>\r\nTo: $para\r\nSubject: =?UTF-8?Q?Cotizaci=C3=B3n?=\r\nMessage-ID: <abc@cliente.cl>\r\n"
        ."Date: Tue, 29 Dec 2026 10:00:00 -0300\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=\"$b\"\r\n\r\n"
        ."--$b\r\nContent-Type: multipart/alternative; boundary=\"ALT\"\r\n\r\n"
        ."--ALT\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHola mundo\r\n"
        ."--ALT\r\nContent-Type: text/html; charset=utf-8\r\n\r\n$html\r\n--ALT--\r\n"
        ."--$b\r\nContent-Type: image/png\r\nContent-ID: <logo1>\r\nContent-Disposition: inline; filename=\"logo.png\"\r\nContent-Transfer-Encoding: base64\r\n\r\n".base64_encode('PNGDATA')."\r\n"
        ."--$b\r\nContent-Type: application/pdf; name=\"propuesta.pdf\"\r\nContent-Disposition: attachment; filename=\"propuesta.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\n".base64_encode('%PDF-1.4 prueba')."\r\n--$b--\r\n";
}

beforeEach(function () {
    Mail::fake();
    $this->dev = dev(['alias' => 'Pixel', 'correo_alias' => 'pixel', 'correo_estado' => 'activo']);
    Ajuste::fijar('correo.secreto', 'secreto-del-worker');
});

function entrante(string $para, string $crudo, string $token = 'secreto-del-worker')
{
    return test()->call('POST', '/api/correo/entrante', [], [], [], [
        'HTTP_AUTHORIZATION' => "Bearer $token", 'HTTP_X_PARA' => $para, 'CONTENT_TYPE' => 'message/rfc822',
    ], $crudo);
}

it('la entrada exige el secreto del Worker y una dirección activa', function () {
    entrante('pixel@furbytes.xyz', crudo(), 'malo')->assertStatus(401);
    entrante('nadie@furbytes.xyz', crudo('nadie@furbytes.xyz'))->assertNotFound();
    entrante('pixel@otro.com', crudo())->assertNotFound();
    entrante('pixel@furbytes.xyz', '')->assertStatus(400);
    expect(Correo::count())->toBe(0);
});

it('recibe, lista y lee un correo con adjunto', function () {
    $id = entrante('Pixel@furbytes.xyz', crudo())->assertCreated()->json('id');
    $c = Correo::find($id);
    expect($c->usuario_id)->toBe($this->dev->id)->and($c->asunto)->toBe('Cotización')->and($c->de)->toBe('ana@cliente.cl')
        ->and($c->de_nombre)->toBe('Ana Cliente')->and($c->message_id)->toBe('<abc@cliente.cl>')->and(trim($c->texto))->toBe('Hola mundo')
        ->and($c->fecha)->toBe('2026-12-29T13:00:00.000Z')->and($c->adjuntos()->count())->toBe(2);
    Filament::setCurrentPanel('dev');
    $this->actingAs($this->dev);
    Livewire::test(ListCorreos::class)->assertCanSeeTableRecords([$c]);
    Livewire::test(VerCorreo::class, ['record' => $c->id])->assertSee('propuesta.pdf')->assertDontSee('logo.png');
    expect($c->fresh()->leido)->toBeTrue();
    $pdf = $c->adjuntos()->where('nombre', 'propuesta.pdf')->first();
    $this->get("/portal/correo/{$c->id}/adjuntos/{$pdf->id}")->assertOk()->assertHeader('Content-Type', 'application/octet-stream');
});

it('el HTML se sirve aislado: sin scripts ni recursos remotos, con las imágenes incrustadas', function () {
    $id = entrante('pixel@furbytes.xyz', crudo())->json('id');
    $r = $this->actingAs($this->dev)->get("/portal/correo/$id/html")->assertOk();
    expect($r->headers->get('Content-Security-Policy'))->toContain("default-src 'none'")->toContain('sandbox')
        ->and($r->getContent())->toContain('data:image/png;base64,'.base64_encode('PNGDATA'));
});

it('otra cuenta no ve el correo', function () {
    $id = entrante('pixel@furbytes.xyz', crudo())->json('id');
    $otro = dev(['correo_alias' => 'otro', 'correo_estado' => 'activo']);
    $this->actingAs($otro)->get("/portal/correo/$id/html")->assertNotFound();
    Filament::setCurrentPanel('dev');
    Livewire::test(ListCorreos::class)->assertCanNotSeeTableRecords([Correo::find($id)]);
    $this->get("/portal/dev/correos/$id")->assertNotFound();
    como(cuenta('cliente'))->get('/portal/dev/correos')->assertForbidden();
});

it('envía y responde como alias@furbytes.xyz, sin exponer el nombre real del dev', function () {
    $orig = Correo::find(entrante('pixel@furbytes.xyz', crudo())->json('id'));
    $c = Webmail::enviar($this->dev, ['para' => 'ana@cliente.cl', 'asunto' => 'Re: Cotización', 'texto' => 'Listo', 'responde_a' => $orig->id],
        [['nombre' => 'a.txt', 'tipo' => 'text/plain', 'datos' => 'hola']]);
    Mail::assertSent(CorreoSaliente::class, fn ($m) => $m->deDireccion === 'pixel@furbytes.xyz' && $m->deNombre === 'Pixel · furbytes'
        && ! str_contains($m->deNombre, $this->dev->nombre) && $m->inReplyTo === '<abc@cliente.cl>' && $m->references === ['<abc@cliente.cl>']
        && count($m->archivos) === 1);
    expect($c->carpeta)->toBe('enviados')->and($c->de_nombre)->toBe('Pixel')->and($c->adjuntos()->count())->toBe(1);
    $admin = admin(['nombre' => 'Nicolás']);
    Webmail::fijarBuzonAdmin($admin, 'contacto');
    Webmail::enviar($admin, ['para' => 'x@y.cl', 'texto' => 'hola']);
    Mail::assertSent(CorreoSaliente::class, fn ($m) => $m->deDireccion === 'contacto@furbytes.xyz' && $m->deNombre === 'Nicolás · furbytes' && $m->asunto === '(sin asunto)');
});

it('valida destinatarios y el límite diario', function () {
    expect(fn () => Webmail::enviar($this->dev, ['para' => '', 'texto' => 'x']))->toThrow(ValidationException::class)
        ->and(fn () => Webmail::enviar($this->dev, ['para' => 'no-es-correo', 'texto' => 'x']))->toThrow(ValidationException::class)
        ->and(fn () => Webmail::enviar($this->dev, ['para' => implode(',', array_map(fn ($i) => "u$i@x.cl", range(1, 21))), 'texto' => 'x']))->toThrow(ValidationException::class)
        ->and(fn () => Webmail::enviar(dev(), ['para' => 'a@b.cl', 'texto' => 'x']))->toThrow(ValidationException::class);
    Mail::assertNothingSent();
});

it('papelera: mover, restaurar y borrar definitivo', function () {
    $c = Correo::find(entrante('pixel@furbytes.xyz', crudo())->json('id'));
    expect(Webmail::borrar($c))->toBeFalse()->and($c->fresh()->carpeta)->toBe('papelera');
    Webmail::mover($c->fresh(), 'enviados');
    expect($c->fresh()->carpeta)->toBe('entrada');
    Webmail::borrar($c->fresh());
    expect(Webmail::borrar($c->fresh()))->toBeTrue()->and(Correo::find($c->id))->toBeNull()
        ->and(\App\Models\CorreoAdjunto::where('correo_id', $c->id)->count())->toBe(0);
});

it('un admin puede tener su propio buzón y las direcciones no se repiten', function () {
    $a = admin();
    Webmail::fijarBuzonAdmin($a, 'soporte');
    expect(Webmail::buzonDe($a->id))->toBe('soporte')->and(Webmail::duenoDe('soporte'))->toBe($a->id);
    expect(fn () => Webmail::fijarBuzonAdmin(admin(), 'pixel'))->toThrow(ValidationException::class);
    entrante('soporte@furbytes.xyz', crudo('soporte@furbytes.xyz'))->assertCreated();
    Webmail::quitarBuzonAdmin($a);
    entrante('soporte@furbytes.xyz', crudo('soporte@furbytes.xyz'))->assertNotFound();
});

it('"ver como" no marca los correos como leídos', function () {
    $c = Correo::find(entrante('pixel@furbytes.xyz', crudo())->json('id'));
    $this->actingAs(admin());
    Filament::setCurrentPanel('admin');
    Livewire::test(\App\Filament\Admin\Resources\Cuentas\Pages\ManageCuentas::class)->callTableAction('ver_como', $this->dev);
    expect(auth()->id())->toBe($this->dev->id);
    Webmail::marcarLeido($c);
    expect($c->fresh()->leido)->toBeFalse();
});

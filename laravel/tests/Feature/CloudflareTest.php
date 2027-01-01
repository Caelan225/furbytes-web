<?php

use App\Models\Dev;
use App\Support\Cloudflare;
use App\Support\CorreoDev;
use App\Support\Webmail;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;

// Cloudflare falso en memoria: destinos de la cuenta y reglas de la zona.
function cloudflareFalso(bool $verificado = false): object
{
    $cf = new class { public array $destinos = []; public array $reglas = []; public array $llamadas = []; public int $n = 0; };
    config(['furbytes.cloudflare.token' => 'token-prueba', 'furbytes.cloudflare.zona_id' => 'Z1', 'furbytes.cloudflare.cuenta_id' => 'C1']);
    Cloudflare::olvidarZona();
    $ok = fn ($r) => Http::response(['success' => true, 'result' => $r]);
    Http::fake(function (Request $req) use ($cf, $ok, $verificado) {
        $ruta = parse_url($req->url(), PHP_URL_PATH);
        $cf->llamadas[] = $req->method().' '.$ruta;
        if (str_ends_with($ruta, '/email/routing/addresses')) {
            if ($req->method() === 'POST') {
                return $ok($cf->destinos[] = ['email' => $req['email'], 'verified' => $verificado]);
            }

            return $ok($cf->destinos);
        }
        if (str_ends_with($ruta, '/email/routing/rules')) {
            if ($req->method() === 'POST') {
                $id = 'R'.++$cf->n;

                return $ok($cf->reglas[$id] = $req->data() + ['id' => $id]);
            }

            return $ok(array_values($cf->reglas));
        }
        if (preg_match('#/email/routing/rules/(\w+)$#', $ruta, $m)) {
            if ($req->method() === 'DELETE') {
                unset($cf->reglas[$m[1]]);
            } else {
                $cf->reglas[$m[1]] = $req->data() + ['id' => $m[1]];
            }

            return $ok(null);
        }
        if (str_contains($ruta, '/workers/scripts/')) {
            return $ok(['id' => 'furbytes-correo']);
        }

        return Http::response(['success' => false, 'errors' => [['message' => 'ruta desconocida']]], 404);
    });

    return $cf;
}

beforeEach(function () {
    Mail::fake();
    $this->admin = admin();
    $this->dev = dev(['alias' => 'pixel', 'correo_alias' => 'pixel', 'correo_estado' => 'solicitado']);
});

it('activar agrega el destino y crea la regla de reenvío; activar de nuevo no duplica', function () {
    $cf = cloudflareFalso();
    $v = CorreoDev::cambiar($this->admin, Dev::find($this->dev->id), 'activo', 'pixel');
    expect($v)->toBeFalse()->and($cf->destinos)->toHaveCount(1)->and($cf->reglas)->toHaveCount(1);
    $r = array_values($cf->reglas)[0];
    expect($r['matchers'][0]['value'])->toBe('pixel@furbytes.xyz')->and($r['actions'][0])->toBe(['type' => 'forward', 'value' => [$this->dev->email]]);
    Mail::assertSent(\App\Mail\Aviso::class, fn ($m) => collect($m->parrafos)->contains(fn ($p) => str_contains($p, 'confirmar esta dirección')));
    Cloudflare::activar('pixel', $this->dev->email);
    expect($cf->destinos)->toHaveCount(1)->and($cf->reglas)->toHaveCount(1);
});

it('desactivar apaga la regla; cambiar de alias mueve la regla; sin solicitar la quita', function () {
    $cf = cloudflareFalso(true);
    CorreoDev::cambiar($this->admin, Dev::find($this->dev->id), 'activo', 'pixel');
    CorreoDev::cambiar($this->admin, Dev::find($this->dev->id), 'desactivado', 'pixel');
    expect(array_values($cf->reglas)[0]['enabled'])->toBeFalse();
    CorreoDev::cambiar($this->admin, Dev::find($this->dev->id), 'activo', 'pixeldev');
    expect($cf->reglas)->toHaveCount(1)->and(array_values($cf->reglas)[0]['matchers'][0]['value'])->toBe('pixeldev@furbytes.xyz');
    CorreoDev::cambiar($this->admin, Dev::find($this->dev->id), 'sin_solicitar', null);
    expect($cf->reglas)->toBeEmpty()->and(Dev::find($this->dev->id)->correo_alias)->toBeNull();
});

it('si Cloudflare falla, no se activa y se explica el motivo', function () {
    config(['furbytes.cloudflare.token' => 't', 'furbytes.cloudflare.zona_id' => 'Z1']);
    Http::fake(['*' => Http::response(['success' => false, 'errors' => [['message' => 'Authentication error']]], 403)]);
    try {
        CorreoDev::cambiar($this->admin, Dev::find($this->dev->id), 'activo', 'pixel');
        $this->fail('debía fallar');
    } catch (ValidationException $e) {
        expect(collect($e->errors())->flatten()->first())->toContain('rechazó el token')->toContain('Authentication error');
    }
    expect(Dev::find($this->dev->id)->correo_estado)->toBe('solicitado');
});

it('sin token sigue funcionando a mano', function () {
    config(['furbytes.cloudflare.token' => '']);
    Http::fake();
    CorreoDev::cambiar($this->admin, Dev::find($this->dev->id), 'activo', 'pixel');
    expect(Dev::find($this->dev->id)->correo_estado)->toBe('activo');
    Http::assertNothingSent();
});

it('instalar el Worker sube el script y pasa los buzones al portal', function () {
    $cf = cloudflareFalso(true);
    CorreoDev::cambiar($this->admin, Dev::find($this->dev->id), 'activo', 'pixel');
    Webmail::fijarBuzonAdmin($this->admin, 'contacto');
    $r = Webmail::instalarWorker($this->admin);
    expect($r)->toBe(['buzones' => 2, 'fallos' => []])->and(Webmail::workerInstalado())->toBeTrue()
        ->and(collect($cf->reglas)->pluck('actions.0.type')->unique()->all())->toBe(['worker'])
        ->and($cf->llamadas)->toContain('PUT /client/v4/accounts/C1/workers/scripts/furbytes-correo');
    Http::assertSent(fn (Request $q) => str_contains($q->url(), '/workers/scripts/') && str_contains($q->body(), url('/api/correo/entrante'))
        && str_contains($q->body(), Webmail::secreto()));
});

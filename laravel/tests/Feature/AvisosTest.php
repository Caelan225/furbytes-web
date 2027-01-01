<?php

use App\Mail\Aviso;
use App\Models\Factura;
use App\Support\Avisos;
use App\Support\Facturas;
use Illuminate\Support\Facades\Mail;

beforeEach(fn () => Mail::fake());

it('sin SMTP_HOST ni SMTP_PASS el correo va al registro; con ellos, por SMTP', function () {
    expect(config('mail.default'))->toBeIn(['log', 'array']);
    $fijar = function (string $k, ?string $v) {
        if ($v === null) {
            unset($_ENV[$k], $_SERVER[$k]);
            putenv($k);
        } else {
            $_ENV[$k] = $_SERVER[$k] = $v;
            putenv("$k=$v");
        }
    };
    $antes = $_ENV['MAIL_MAILER'] ?? null;
    $fijar('MAIL_MAILER', null);
    $fijar('SMTP_HOST', 'smtp.resend.com');
    $fijar('SMTP_PASS', 'clave');
    $c = require config_path('mail.php');
    $fijar('SMTP_HOST', null);
    $fijar('SMTP_PASS', null);
    $sin = require config_path('mail.php');
    $fijar('MAIL_MAILER', $antes);
    expect($sin['default'])->toBe('log');
    expect($c['default'])->toBe('smtp')->and($c['mailers']['smtp']['host'])->toBe('smtp.resend.com')
        ->and($c['mailers']['smtp']['scheme'])->toBe('smtps')->and($c['from']['address'])->toBe('no-responder@furbytes.xyz');
});

it('emitir avisa al cliente; registrar un pago y marcar como pagada también', function () {
    $cl = cuenta('cliente');
    $f = Factura::create(['cliente_id' => $cl->id, 'fecha_emision' => '2026-12-01', 'fecha_vencimiento' => '2099-01-01', 'estado' => 'borrador']);
    Facturas::guardarLineas($f, [['descripcion' => 'x', 'cantidad' => 1, 'precio_unitario' => 10000]]);
    Mail::assertNothingSent();
    Facturas::emitir($f);
    Facturas::avisarEmitida($f->fresh());
    Facturas::registrarPago($f->fresh(), 4000, '2026-12-02', 'transferencia');
    Facturas::avisarPago($f->fresh(), 4000);
    Facturas::marcarPagada($f->fresh(), '2026-12-03', 'efectivo');
    Facturas::avisarPago($f->fresh(), 6000);
    Mail::assertSent(Aviso::class, 3);
});

it('un cliente desactivado no recibe avisos', function () {
    $cl = cuenta('cliente', ['activo' => false]);
    expect(Avisos::aUsuario($cl, 'Hola', ['x']))->toBeFalse();
    Mail::assertNothingSent();
});

it('los avisos escapan el HTML de los datos del usuario', function () {
    $html = (new Aviso('Asunto', ['Hola <script>alert(1)</script>'], '<b>Ana</b>', null, 'Abrir', null))->render();
    expect($html)->not->toContain('<script>alert(1)</script>')->not->toContain('<b>Ana</b>');
});

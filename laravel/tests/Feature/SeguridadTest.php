<?php

it('envía cabeceras de seguridad y /healthz responde', function () {
    $r = $this->get('/healthz')->assertOk()->assertJson(['ok' => true]);
    expect($r->headers->get('X-Content-Type-Options'))->toBe('nosniff')
        ->and($r->headers->get('X-Frame-Options'))->toBe('SAMEORIGIN')
        ->and($r->headers->get('Content-Security-Policy'))->toContain("object-src 'none'");
});

it('HSTS solo detrás de HTTPS (cabecera del proxy)', function () {
    $this->get('/healthz')->assertHeaderMissing('Strict-Transport-Security');
    $this->withHeaders(['X-Forwarded-Proto' => 'https'])->get('/healthz')->assertHeader('Strict-Transport-Security');
});

it('el login limita los intentos', function () {
    \Filament\Facades\Filament::setCurrentPanel('cliente');
    $u = cuenta('cliente');
    foreach (range(1, 6) as $i) {
        $t = \Livewire\Livewire::test(\App\Filament\Auth\Entrar::class)->fillForm(['email' => $u->email, 'password' => 'mala'])->call('authenticate');
    }
    $t->assertNotified();
});

it('con APP_URL https los enlaces salen en https aunque el proxy diga http', function () {
    config(['app.url' => 'https://www.furbytes.xyz']);
    (new \App\Providers\AppServiceProvider(app()))->boot();
    expect(url('/portal'))->toStartWith('https://');
});

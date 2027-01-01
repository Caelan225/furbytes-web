<?php

use App\Http\Controllers\SitioController;
use Illuminate\Support\Facades\Route;

Route::controller(SitioController::class)->group(function () {
    Route::get('/', 'inicio');
    Route::get('/contacto', 'contacto');
    Route::get('/proyectos', 'proyectos');
    Route::get('/proyectos/{slug}', 'proyecto');
    Route::get('/blog', 'blog');
    Route::get('/blog/{slug}', 'articulo');
    Route::get('/planes', 'planes');
});

// Direcciones de la web anterior (estática): redirecciones permanentes para no romper enlaces.
Route::permanentRedirect('/index.html', '/');
Route::permanentRedirect('/contacto.html', '/contacto');
Route::permanentRedirect('/portal/registro.html', '/portal/cliente/register');
Route::permanentRedirect('/portal/postular.html', '/postular');
Route::redirect('/postular', '/portal/dev/register');
Route::permanentRedirect('/portal/olvido.html', '/portal/cliente/password-reset/request');
Route::redirect('/portal', '/portal/cliente/login');
Route::redirect('/portal/index.html', '/portal/cliente/login');
Route::redirect('/portal/panel.html', '/portal/cliente');

// Factura imprimible (admins y el cliente dueño).
Route::get('/portal/factura/{factura}', [\App\Http\Controllers\FacturaController::class, 'ver'])->middleware('auth')->name('factura.ver');

// Webmail: HTML aislado de un correo y descarga de adjuntos (solo la cuenta dueña).
Route::middleware('auth')->controller(\App\Http\Controllers\CorreoController::class)->group(function () {
    Route::get('/portal/correo/{correo}/html', 'html')->whereNumber('correo')->name('correo.html');
    Route::get('/portal/correo/{correo}/adjuntos/{adjunto}', 'adjunto')->whereNumber(['correo', 'adjunto'])->name('correo.adjunto');
});

// Healthcheck (como /healthz de la app Node): responde si la app y la base de datos funcionan.
Route::get('/healthz', function () {
    \Illuminate\Support\Facades\DB::select('SELECT 1');

    return response()->json(['ok' => true]);
});

// Forward-auth de Traefik (como en la app Node): sin límite de intentos ni CSRF, solo lee la sesión.
Route::get('/portal/api/forward-auth', \App\Http\Controllers\ForwardAuthController::class);

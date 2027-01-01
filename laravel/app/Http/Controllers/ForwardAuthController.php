<?php

namespace App\Http\Controllers;

use App\Support\Siguiente;
use Illuminate\Http\Request;

// GET /portal/api/forward-auth: lo llama el middleware forwardAuth de Traefik antes de cada petición a un
// servicio protegido. 200 si hay sesión de admin; si no, 302 al login con ?next=.
class ForwardAuthController extends Controller
{
    public function __invoke(Request $request)
    {
        $u = $request->user();
        if ($u?->esAdmin() && $u->activo) {
            return response('', 200, ['Cache-Control' => 'no-store', 'X-Auth-User' => $u->email]);
        }
        // Detrás de Cloudflare Tunnel X-Forwarded-Proto puede valer "http": se usa el protocolo de APP_URL.
        $proto = parse_url(config('app.url'), PHP_URL_SCHEME) ?: 'https';
        $host = trim(explode(',', (string) $request->header('X-Forwarded-Host'))[0]);
        $uri = (string) ($request->header('X-Forwarded-Uri') ?: '/');
        $original = $host ? Siguiente::validar("$proto://$host".(str_starts_with($uri, '/') ? $uri : "/$uri")) : null;
        $login = url('/portal/admin/login');

        return redirect()->away($original ? "$login?next=".rawurlencode($original) : $login, 302)->header('Cache-Control', 'no-store');
    }
}

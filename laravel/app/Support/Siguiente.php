<?php

namespace App\Support;

// "?next=": a dónde vuelve un admin tras iniciar sesión (p. ej. un panel protegido con forward-auth).
// Solo URLs http(s) de furbytes.xyz o sus subdominios, sin credenciales: nunca una redirección abierta.
class Siguiente
{
    const CLAVE = 'furbytes.next';

    public static function validar(mixed $valor): ?string
    {
        if (! is_string($valor) || $valor === '' || strlen($valor) > 2000) {
            return null;
        }
        $p = parse_url($valor);
        $protocolos = app()->isProduction() ? ['https'] : ['https', 'http'];
        if (! $p || ! in_array(strtolower($p['scheme'] ?? ''), $protocolos, true) || isset($p['user']) || isset($p['pass']) || empty($p['host'])) {
            return null;
        }
        $host = strtolower($p['host']);
        $dominio = config('furbytes.dominio_next');
        if ($host !== $dominio && ! str_ends_with($host, ".$dominio")) {
            return null;
        }

        return $valor;
    }
}

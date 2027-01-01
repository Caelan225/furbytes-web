<?php

namespace App\Support;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\ValidationException;

// Email Routing de Cloudflare: crea, apaga y borra las reglas alias@furbytes.xyz (reenvío al correo personal o
// al Worker que entrega en el buzón del portal). Necesita CLOUDFLARE_API_TOKEN; sin token no hace nada y el
// panel sigue con la activación manual.
class Cloudflare
{
    const API = 'https://api.cloudflare.com/client/v4';
    const PREFIJO_REGLA = 'furbytes dev: ';
    const WORKER = 'furbytes-correo';

    // Pasa cada correo crudo al portal. Si el portal lo rechaza, Cloudflare lo devuelve al remitente con el motivo.
    const CODIGO_WORKER = <<<'JS'
export default {
  async email(message, env) {
    const crudo = await new Response(message.raw).arrayBuffer();
    let res;
    try {
      res = await fetch(env.DESTINO, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.SECRETO, 'Content-Type': 'message/rfc822', 'X-Para': message.to, 'X-De': message.from },
        body: crudo,
      });
    } catch (e) {
      throw new Error('furbytes no está disponible; inténtalo más tarde');
    }
    if (res.status === 404) return message.setReject('Esta dirección no existe');
    if (res.status === 413) return message.setReject('El mensaje es demasiado grande');
    if (!res.ok) throw new Error('furbytes no pudo recibir el mensaje (' + res.status + ')');
  },
};
JS;

    private static ?string $zona = null;

    public static function configurado(): bool
    {
        return (bool) (config('furbytes.cloudflare.token') && config('furbytes.cloudflare.cuenta_id'));
    }

    private static function fallo(string $mensaje): ValidationException
    {
        return ValidationException::withMessages(['cloudflare' => $mensaje]);
    }

    private static function revisar(Response $r, string $sinPermiso, string $otro): mixed
    {
        $datos = $r->json() ?? [];
        if ($r->failed() || ($datos['success'] ?? true) === false) {
            $detalle = implode('; ', array_filter(array_column($datos['errors'] ?? [], 'message'))) ?: 'HTTP '.$r->status();
            throw self::fallo((in_array($r->status(), [401, 403]) ? $sinPermiso : $otro).': '.$detalle);
        }

        return $datos['result'] ?? null;
    }

    private static function llamar(string $metodo, string $ruta, ?array $cuerpo = null): mixed
    {
        try {
            $r = Http::withToken(config('furbytes.cloudflare.token'))->timeout(15)->acceptJson()
                ->send($metodo, self::API.$ruta, $cuerpo === null ? [] : ['json' => $cuerpo]);
        } catch (ConnectionException) {
            throw self::fallo('No se pudo conectar con Cloudflare. Inténtalo de nuevo en un momento.');
        }

        return self::revisar($r, 'Cloudflare rechazó el token (revisa sus permisos de Email Routing)', 'Cloudflare respondió con un error');
    }

    private static function cuenta(): string
    {
        return config('furbytes.cloudflare.cuenta_id');
    }

    private static function zona(): string
    {
        if ($z = self::$zona ?? config('furbytes.cloudflare.zona_id')) {
            return self::$zona = $z;
        }
        $dominio = config('furbytes.cloudflare.dominio');
        $zonas = self::llamar('GET', '/zones?name='.urlencode($dominio));
        if (! $zonas) {
            throw self::fallo("Cloudflare no encontró la zona $dominio (el token necesita \"Zona → Leer\" o fija CLOUDFLARE_ZONE_ID).");
        }

        return self::$zona = $zonas[0]['id'];
    }

    public static function olvidarZona(): void
    {
        self::$zona = null;
    }

    private static function direccion(string $alias): string
    {
        return mb_strtolower($alias.'@'.config('furbytes.cloudflare.dominio'));
    }

    private static function buscarDestino(string $email): ?array
    {
        $lista = self::llamar('GET', '/accounts/'.self::cuenta().'/email/routing/addresses?per_page=50') ?? [];

        return collect($lista)->first(fn ($d) => mb_strtolower($d['email']) === mb_strtolower($email));
    }

    private static function buscarRegla(string $alias): ?array
    {
        $reglas = self::llamar('GET', '/zones/'.self::zona().'/email/routing/rules?per_page=50') ?? [];
        $a = self::direccion($alias);

        return collect($reglas)->first(fn ($r) => collect($r['matchers'] ?? [])
            ->contains(fn ($m) => ($m['type'] ?? '') === 'literal' && ($m['field'] ?? '') === 'to' && mb_strtolower((string) ($m['value'] ?? '')) === $a));
    }

    private static function idRegla(array $r): string
    {
        return $r['id'] ?? $r['tag'];
    }

    /** Deja el reenvío funcionando. Con worker, el correo llega al buzón del portal (sin destino que confirmar). */
    public static function activar(string $alias, string $destino, bool $worker = false): bool
    {
        $d = null;
        if (! $worker) {
            $d = self::buscarDestino($destino) ?? self::llamar('POST', '/accounts/'.self::cuenta().'/email/routing/addresses', ['email' => $destino]);
        }
        $cuerpo = [
            'name' => self::PREFIJO_REGLA.$alias, 'enabled' => true,
            'matchers' => [['type' => 'literal', 'field' => 'to', 'value' => self::direccion($alias)]],
            'actions' => [$worker ? ['type' => 'worker', 'value' => [self::WORKER]] : ['type' => 'forward', 'value' => [$destino]]],
        ];
        $r = self::buscarRegla($alias);
        $r ? self::llamar('PUT', '/zones/'.self::zona().'/email/routing/rules/'.self::idRegla($r), $cuerpo)
            : self::llamar('POST', '/zones/'.self::zona().'/email/routing/rules', $cuerpo);

        return $worker || (bool) ($d['verified'] ?? false);
    }

    public static function desactivar(string $alias): void
    {
        if ($r = self::buscarRegla($alias)) {
            self::llamar('PUT', '/zones/'.self::zona().'/email/routing/rules/'.self::idRegla($r),
                ['name' => $r['name'], 'matchers' => $r['matchers'], 'actions' => $r['actions'], 'enabled' => false]);
        }
    }

    public static function quitar(string $alias): void
    {
        if ($r = self::buscarRegla($alias)) {
            self::llamar('DELETE', '/zones/'.self::zona().'/email/routing/rules/'.self::idRegla($r));
        }
    }

    public static function instalarWorker(string $destino, string $secreto): void
    {
        $meta = json_encode(['main_module' => 'worker.js', 'compatibility_date' => '2025-01-01', 'bindings' => [
            ['type' => 'plain_text', 'name' => 'DESTINO', 'text' => $destino],
            ['type' => 'secret_text', 'name' => 'SECRETO', 'text' => $secreto],
        ]], JSON_UNESCAPED_SLASHES);
        try {
            $r = Http::withToken(config('furbytes.cloudflare.token'))->timeout(30)
                ->attach('metadata', $meta, 'metadata.json', ['Content-Type' => 'application/json'])
                ->attach('worker.js', self::CODIGO_WORKER, 'worker.js', ['Content-Type' => 'application/javascript+module'])
                ->put(self::API.'/accounts/'.self::cuenta().'/workers/scripts/'.self::WORKER);
        } catch (ConnectionException) {
            throw self::fallo('No se pudo conectar con Cloudflare. Inténtalo de nuevo en un momento.');
        }
        self::revisar($r, 'Cloudflare rechazó el token (necesita "Cuenta → Workers Scripts → Edit")', 'Cloudflare no aceptó el Worker');
    }

    /** Estado real en Cloudflare, para la ficha del dev. */
    public static function estado(string $alias, string $destino): array
    {
        $r = self::buscarRegla($alias);
        $d = self::buscarDestino($destino);
        $accion = $r['actions'][0] ?? null;
        $alWorker = ($accion['type'] ?? '') === 'worker';

        return [
            'regla' => $r ? (($r['enabled'] ?? false) ? 'activa' : 'desactivada') : 'no existe',
            'al_buzon' => $alWorker,
            'reenvia_a' => $alWorker ? 'buzón del portal' : (($accion['type'] ?? '') === 'forward' ? implode(', ', $accion['value'] ?? []) : null),
            'destino_agregado' => (bool) $d,
            'destino_verificado' => (bool) ($d['verified'] ?? false),
        ];
    }
}

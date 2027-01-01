<?php

namespace App\Support;

use App\Mail\CorreoSaliente;
use App\Models\Actividad;
use App\Models\Ajuste;
use App\Models\Buzon;
use App\Models\Correo;
use App\Models\CorreoAdjunto;
use App\Models\Dev;
use App\Models\Usuario;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use ZBateson\MailMimeParser\Header\AddressHeader;
use ZBateson\MailMimeParser\Header\DateHeader;
use ZBateson\MailMimeParser\MailMimeParser;
use ZBateson\MailMimeParser\Message;

// Webmail de las cuentas @furbytes.xyz (devs y admins).
// Recibir: Email Routing de Cloudflare → Worker "furbytes-correo" → POST /api/correo/entrante (correo crudo).
// Enviar: SMTP (Resend) con remitente alias@furbytes.xyz.
class Webmail
{
    const MAX_ENTRANTE = 25 * 1024 * 1024;
    const MAX_ADJUNTOS_SALIENTES = 10 * 1024 * 1024;
    const MAX_ENVIOS_DIA = 100;
    const CARPETAS = ['entrada' => 'Recibidos', 'enviados' => 'Enviados', 'papelera' => 'Papelera'];

    // ---------------------------------------------------------------- ajustes
    public static function workerInstalado(): bool
    {
        return Ajuste::valor('correo.worker') === '1';
    }

    public static function secreto(): string
    {
        $s = Ajuste::valor('correo.secreto');
        if (! $s) {
            $s = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
            Ajuste::fijar('correo.secreto', $s);
        }

        return $s;
    }

    // ---------------------------------------------------------------- buzones
    /** Dirección activa de una cuenta: la de su ficha de dev (si está activa) o la de admin. */
    public static function buzonDe(int $usuarioId): ?string
    {
        $dev = Dev::where('usuario_id', $usuarioId)->where('correo_estado', 'activo')->whereNotNull('correo_alias')->value('correo_alias');
        if ($dev) {
            return $dev;
        }

        return Buzon::query()->join('usuarios', 'usuarios.id', '=', 'buzones.usuario_id')
            ->where('buzones.usuario_id', $usuarioId)->where('usuarios.rol', 'admin')->value('buzones.alias');
    }

    public static function duenoDe(string $alias): ?int
    {
        $a = mb_strtolower($alias);
        $dev = Dev::query()->join('usuarios', 'usuarios.id', '=', 'devs.usuario_id')
            ->where('devs.correo_alias', $a)->where('devs.correo_estado', 'activo')->where('usuarios.activo', 1)->value('devs.usuario_id');

        return $dev ?? Buzon::query()->join('usuarios', 'usuarios.id', '=', 'buzones.usuario_id')
            ->where('buzones.alias', $a)->where('usuarios.rol', 'admin')->where('usuarios.activo', 1)->value('buzones.usuario_id');
    }

    /** Devs y admins comparten el espacio de nombres: una dirección no puede estar en dos cuentas. */
    public static function aliasLibre(string $alias, int $usuarioId, string $campo = 'alias'): void
    {
        if (Dev::where('correo_alias', $alias)->where('usuario_id', '<>', $usuarioId)->exists()
            || Buzon::where('alias', $alias)->where('usuario_id', '<>', $usuarioId)->exists()) {
            throw Casos::error($campo, 'Esa dirección ya la tiene otra cuenta.');
        }
    }

    public static function direccion(string $alias): string
    {
        return $alias.'@'.Casos::DOMINIO;
    }

    // ---------------------------------------------------------------- recepción
    private static function lista(Message $m, string $cabecera): string
    {
        $h = $m->getHeader($cabecera);

        return $h instanceof AddressHeader ? implode(', ', array_filter(array_map(fn ($a) => $a->getEmail(), $h->getAddresses()))) : '';
    }

    public static function guardarEntrante(int $usuarioId, string $crudo): int
    {
        $m = (new MailMimeParser)->parse($crudo, false);
        $de = $m->getHeader('From');
        $primero = $de instanceof AddressHeader ? ($de->getAddresses()[0] ?? null) : null;
        $fecha = $m->getHeader('Date');
        $cuando = $fecha instanceof DateHeader && $fecha->getDateTime() ? $fecha->getDateTime() : null;
        $html = $m->getHtmlContent();

        return DB::transaction(function () use ($m, $usuarioId, $crudo, $primero, $cuando, $html) {
            $c = Correo::create([
                'usuario_id' => $usuarioId, 'carpeta' => 'entrada', 'origen' => 'entrada',
                'de' => (string) $primero?->getEmail(), 'de_nombre' => (string) $primero?->getName(),
                'para' => self::lista($m, 'To'), 'cc' => self::lista($m, 'Cc'), 'responder_a' => self::lista($m, 'Reply-To'),
                'asunto' => mb_substr((string) $m->getHeaderValue('Subject'), 0, 500),
                'texto' => mb_substr((string) $m->getTextContent(), 0, 1_000_000),
                'html' => $html !== null ? mb_substr($html, 0, 2_000_000) : null,
                'message_id' => self::conAngulos($m->getHeaderValue('Message-ID')),
                'en_respuesta_a' => self::conAngulos($m->getHeaderValue('In-Reply-To')),
                'referencias' => mb_substr(trim((string) $m->getHeader('References')?->getRawValue()), 0, 4000),
                'tamano' => strlen($crudo),
                'fecha' => ($cuando ? \Carbon\Carbon::instance($cuando) : now())->utc()->format('Y-m-d\TH:i:s.v\Z'),
            ]);
            foreach ($m->getAllAttachmentParts() as $a) {
                $datos = (string) $a->getBinaryContentStream()?->getContents();
                CorreoAdjunto::create([
                    'correo_id' => $c->id, 'nombre' => mb_substr($a->getFilename() ?: 'adjunto', 0, 200),
                    'tipo' => mb_substr($a->getContentType('application/octet-stream'), 0, 100),
                    'tamano' => strlen($datos), 'cid' => $a->getContentId() ? trim($a->getContentId(), '<>') : null, 'datos' => $datos,
                ]);
            }

            return $c->id;
        });
    }

    private static function conAngulos(?string $id): ?string
    {
        $id = trim((string) $id);

        return $id === '' ? null : '<'.trim($id, '<>').'>';
    }

    // ---------------------------------------------------------------- lectura
    public static function adjuntosVisibles(Correo $c)
    {
        return $c->adjuntos()->get(['id', 'nombre', 'tipo', 'tamano', 'cid'])
            ->filter(fn ($a) => ! $a->cid || ! str_contains((string) $c->html, 'cid:'.$a->cid))->values();
    }

    /** HTML del correo con las imágenes incrustadas (cid:) pasadas a data:, para un iframe aislado. */
    public static function html(Correo $c): string
    {
        $html = (string) $c->html;
        foreach ($c->adjuntos()->whereNotNull('cid')->where('tipo', 'like', 'image/%')->where('tamano', '<', 2_000_000)->get() as $a) {
            $html = str_replace('cid:'.$a->cid, 'data:'.$a->tipo.';base64,'.base64_encode($a->datos), $html);
        }

        return '<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank"><style>body{font-family:system-ui,sans-serif;color:#111;background:#fff;margin:12px;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>'.$html.'</body></html>';
    }

    public static function marcarLeido(Correo $c): void
    {
        // Mirando "como" otra cuenta no se cambia nada (ni siquiera el "leído").
        if (! $c->leido && ! VerComo::activo()) {
            $c->update(['leido' => true]);
        }
    }

    // ---------------------------------------------------------------- carpetas
    public static function mover(Correo $c, string $carpeta): void
    {
        // "Restaurar" desde la papelera vuelve a la carpeta de origen.
        $c->update(['carpeta' => $carpeta === 'papelera' ? 'papelera' : $c->origen]);
    }

    /** A la papelera; desde la papelera, definitivo. Devuelve si fue definitivo. */
    public static function borrar(Correo $c): bool
    {
        if ($c->carpeta === 'papelera') {
            $c->delete();

            return true;
        }
        $c->update(['carpeta' => 'papelera']);

        return false;
    }

    // ---------------------------------------------------------------- envío
    /** @return list<string> */
    public static function direcciones(mixed $v, string $campo, bool $requerido): array
    {
        $partes = array_values(array_filter(array_map(fn ($x) => mb_strtolower(trim((string) $x)),
            is_array($v) ? $v : preg_split('/[,;\s]+/', (string) $v))));
        if ($requerido && ! $partes) {
            throw Casos::error($campo, 'Escribe al menos un destinatario.');
        }
        foreach ($partes as $p) {
            if (strlen($p) > 254 || ! preg_match('/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i', $p)) {
                throw Casos::error($campo, '"'.mb_substr($p, 0, 60).'" no es un correo válido.');
            }
        }

        return array_values(array_unique($partes));
    }

    /**
     * @param array{para:mixed,cc?:mixed,asunto?:string,texto:string,responde_a?:int|null} $datos
     * @param list<array{nombre:string,tipo:string,datos:string}> $adjuntos
     */
    public static function enviar(Usuario $u, array $datos, array $adjuntos = []): Correo
    {
        $alias = self::buzonDe($u->id) ?? throw Casos::error('para', 'Tu cuenta aún no tiene correo @furbytes.xyz activo.');
        $para = self::direcciones($datos['para'] ?? '', 'para', true);
        $cc = self::direcciones($datos['cc'] ?? '', 'cc', false);
        if (count($para) + count($cc) > 20) {
            throw Casos::error('para', 'Máximo 20 destinatarios.');
        }
        $asunto = mb_substr(trim((string) ($datos['asunto'] ?? '')), 0, 300) ?: '(sin asunto)';
        $cuerpo = (string) ($datos['texto'] ?? '');
        if (trim($cuerpo) === '') {
            throw Casos::error('texto', 'Escribe el mensaje.');
        }
        $hoy = Correo::where('usuario_id', $u->id)->where('origen', 'enviados')->where('fecha', '>', now()->subDay()->utc()->format('Y-m-d\TH:i:s.v\Z'))->count();
        if ($hoy >= self::MAX_ENVIOS_DIA) {
            throw Casos::error('para', 'Llegaste al máximo de '.self::MAX_ENVIOS_DIA.' correos en 24 horas.');
        }
        $adjuntos = array_slice($adjuntos, 0, 10);
        $pesoAdjuntos = array_sum(array_map(fn ($a) => strlen($a['datos']), $adjuntos));
        if ($pesoAdjuntos > self::MAX_ADJUNTOS_SALIENTES) {
            throw Casos::error('adjuntos', 'Los adjuntos superan 10 MB.');
        }

        $inReplyTo = null;
        $refs = '';
        if (! empty($datos['responde_a'])) {
            $orig = Correo::where('usuario_id', $u->id)->findOrFail($datos['responde_a']);
            $inReplyTo = $orig->message_id;
            $refs = mb_substr(trim($orig->referencias.' '.$orig->message_id), -4000);
        }
        // Los devs firman con su alias (no se expone su nombre real); los admins, con su nombre.
        $firma = ($u->esAdmin() ? $u->nombre : Dev::where('usuario_id', $u->id)->value('alias')) ?: $alias;
        $firma = str_replace(['"', '\\'], '', $firma);
        $messageId = '<'.Str::uuid().'@'.Casos::DOMINIO.'>';
        try {
            Mail::send(new CorreoSaliente(self::direccion($alias), "$firma · furbytes", $para, $cc, $asunto, $cuerpo, $messageId,
                $inReplyTo, array_values(array_filter(preg_split('/\s+/', $refs))), $adjuntos));
        } catch (\Throwable $e) {
            throw Casos::error('para', 'No se pudo enviar: '.$e->getMessage());
        }

        return DB::transaction(function () use ($u, $alias, $firma, $para, $cc, $asunto, $cuerpo, $messageId, $inReplyTo, $refs, $adjuntos, $pesoAdjuntos) {
            $c = Correo::create([
                'usuario_id' => $u->id, 'carpeta' => 'enviados', 'origen' => 'enviados', 'de' => self::direccion($alias), 'de_nombre' => $firma,
                'para' => implode(', ', $para), 'cc' => implode(', ', $cc), 'asunto' => $asunto, 'texto' => $cuerpo,
                'message_id' => $messageId, 'en_respuesta_a' => $inReplyTo, 'referencias' => $refs, 'leido' => true,
                'tamano' => strlen($cuerpo) + $pesoAdjuntos,
            ]);
            foreach ($adjuntos as $a) {
                CorreoAdjunto::create(['correo_id' => $c->id, 'nombre' => mb_substr($a['nombre'], 0, 200), 'tipo' => $a['tipo'], 'tamano' => strlen($a['datos']), 'datos' => $a['datos']]);
            }

            return $c;
        });
    }

    // ---------------------------------------------------------------- configuración (admin)
    /** Instala o actualiza el Worker y pasa todos los buzones activos a entregarse en el portal. */
    public static function instalarWorker(Usuario $admin): array
    {
        if (! Cloudflare::configurado()) {
            throw Casos::error('cloudflare', 'Falta CLOUDFLARE_API_TOKEN en el servidor.');
        }
        Cloudflare::instalarWorker(url('/api/correo/entrante'), self::secreto());
        Ajuste::fijar('correo.worker', '1');
        $buzones = Dev::query()->join('usuarios', 'usuarios.id', '=', 'devs.usuario_id')->where('devs.correo_estado', 'activo')->whereNotNull('devs.correo_alias')
            ->get(['devs.correo_alias as alias', 'usuarios.email'])
            ->concat(Buzon::query()->join('usuarios', 'usuarios.id', '=', 'buzones.usuario_id')->get(['buzones.alias', 'usuarios.email']));
        $fallos = [];
        foreach ($buzones as $b) {
            try {
                Cloudflare::activar($b->alias, $b->email, true);
            } catch (\Throwable $e) {
                $fallos[] = "{$b->alias}: ".$e->getMessage();
            }
        }
        Actividad::registrar($admin->id, 'correo_worker', '', null, 'buzones: '.count($buzones).($fallos ? ', fallos: '.count($fallos) : ''));

        return ['buzones' => count($buzones), 'fallos' => $fallos];
    }

    /** Buzón propio del admin (si no usa el de su ficha de dev). Puede usar direcciones reservadas. */
    public static function fijarBuzonAdmin(Usuario $admin, string $alias): string
    {
        $alias = Casos::aliasCorreo($alias, permitirReservados: true);
        self::aliasLibre($alias, $admin->id);
        $anterior = Buzon::find($admin->id)?->alias;
        if (Cloudflare::configurado()) {
            if ($anterior && $anterior !== $alias) {
                Cloudflare::quitar($anterior);
            }
            Cloudflare::activar($alias, $admin->email, self::workerInstalado());
        }
        DB::transaction(function () use ($admin, $alias) {
            Buzon::updateOrCreate(['usuario_id' => $admin->id], ['alias' => $alias]);
            Actividad::registrar($admin->id, 'buzon_admin', '', null, self::direccion($alias));
        });

        return $alias;
    }

    public static function quitarBuzonAdmin(Usuario $admin): void
    {
        $anterior = Buzon::find($admin->id)?->alias;
        if (! $anterior) {
            return;
        }
        if (Cloudflare::configurado()) {
            Cloudflare::quitar($anterior);
        }
        Buzon::where('usuario_id', $admin->id)->delete();
        Actividad::registrar($admin->id, 'buzon_admin', '', null, "$anterior: quitado");
    }
}

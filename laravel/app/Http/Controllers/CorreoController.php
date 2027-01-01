<?php

namespace App\Http\Controllers;

use App\Models\Ajuste;
use App\Models\Correo;
use App\Support\Casos;
use App\Support\Webmail;
use Illuminate\Http\Request;

class CorreoController extends Controller
{
    // POST /api/correo/entrante: lo llama el Worker de Cloudflare con el correo crudo (sin sesión ni CSRF).
    public function entrante(Request $request)
    {
        $token = preg_replace('/^Bearer\s+/i', '', (string) $request->header('Authorization'));
        $secreto = Ajuste::valor('correo.secreto');
        if (! $secreto || $token === '' || ! hash_equals($secreto, $token)) {
            return response()->json(['error' => 'No autorizado.'], 401);
        }
        [$local, $dominio] = array_pad(explode('@', mb_strtolower((string) $request->header('X-Para'))), 2, '');
        $dueno = $dominio === Casos::DOMINIO ? Webmail::duenoDe($local) : null;
        if (! $dueno) {
            return response()->json(['error' => 'Dirección desconocida.'], 404);
        }
        if ((int) $request->header('Content-Length') > Webmail::MAX_ENTRANTE) {
            return response()->json(['error' => 'El mensaje es demasiado grande.'], 413);
        }
        $crudo = $request->getContent();
        if ($crudo === '') {
            return response()->json(['error' => 'Correo vacío.'], 400);
        }
        if (strlen($crudo) > Webmail::MAX_ENTRANTE) {
            return response()->json(['error' => 'El mensaje es demasiado grande.'], 413);
        }

        return response()->json(['ok' => true, 'id' => Webmail::guardarEntrante($dueno, $crudo)], 201);
    }

    private function propio(int $id): Correo
    {
        return Correo::where('usuario_id', auth()->id())->findOrFail($id);
    }

    // HTML del correo para un iframe aislado: sin scripts ni recursos remotos (no hay píxeles de rastreo).
    public function html(int $correo)
    {
        return response(Webmail::html($this->propio($correo)), 200, [
            'Content-Type' => 'text/html; charset=utf-8',
            'Content-Security-Policy' => "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; frame-ancestors 'self'; sandbox allow-popups allow-popups-to-escape-sandbox",
            'X-Frame-Options' => 'SAMEORIGIN',
        ]);
    }

    public function adjunto(int $correo, int $adjunto)
    {
        $a = $this->propio($correo)->adjuntos()->findOrFail($adjunto);

        return response($a->datos, 200, [
            'Content-Type' => 'application/octet-stream',
            'Content-Disposition' => "attachment; filename*=UTF-8''".rawurlencode($a->nombre),
            'Content-Security-Policy' => "default-src 'none'; sandbox",
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}

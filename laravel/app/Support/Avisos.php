<?php

namespace App\Support;

use App\Mail\Aviso;
use App\Models\Usuario;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

// Avisos por correo del portal. Un fallo de envío nunca rompe la acción que lo provoca: se registra.
class Avisos
{
    /** @param string|list<string> $para */
    public static function enviar(string|array $para, string $asunto, array $parrafos, string $nombre = '', ?string $ruta = null, string $boton = 'Abrir el portal', ?string $nota = null, ?string $urlAbsoluta = null): bool
    {
        $destinos = array_values(array_filter((array) $para));
        $url = $urlAbsoluta ?? ($ruta ? url($ruta) : null);
        $envio = function () use ($destinos, $asunto, $parrafos, $nombre, $url, $boton, $nota) {
            foreach ($destinos as $d) {
                try {
                    Mail::to($d)->send(new Aviso($asunto, $parrafos, $nombre, $url, $boton, $nota));
                } catch (\Throwable $e) {
                    // Sin el destinatario completo: no se dejan datos personales en los logs.
                    Log::warning("[correo] Error al enviar \"$asunto\": ".$e->getMessage());
                }
            }
        };
        // El SMTP no retrasa la respuesta: se envía cuando ya terminó la petición (en los tests, al momento).
        app()->runningUnitTests() || app()->runningInConsole() ? $envio() : \Illuminate\Support\defer($envio);

        return $destinos !== [];
    }

    public static function aUsuario(?Usuario $u, string $asunto, array $parrafos, ?string $ruta = null, string $boton = 'Abrir el portal'): bool
    {
        return $u && $u->activo ? self::enviar($u->email, $asunto, $parrafos, $u->nombre, $ruta, $boton) : false;
    }

    public static function aAdmins(string $asunto, array $parrafos, ?string $ruta = null, string $boton = 'Abrir el portal'): bool
    {
        return self::enviar(Usuario::where('rol', 'admin')->where('activo', true)->pluck('email')->all(), $asunto, $parrafos, '', $ruta, $boton);
    }
}

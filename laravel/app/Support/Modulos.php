<?php

namespace App\Support;

use App\Models\Ajuste;

// Módulos que un admin activa o desactiva desde el panel (port de server/modulos.js). Si nunca se
// tocaron, valen lo que diga la configuración; al cambiarlos se guardan en ajustes ("modulo.<clave>").
class Modulos
{
    public static function lista(): array
    {
        return [
            'registro' => ['nombre' => 'Registro de clientes', 'descripcion' => 'Cualquiera puede crear una cuenta de cliente desde la web. Apagado, solo tú creas cuentas desde el panel.', 'defecto' => config('furbytes.registro_abierto')],
            'casos' => ['nombre' => 'Casos de clientes', 'descripcion' => 'Los clientes envían casos nuevos desde su portal. Apagado, siguen viendo los que ya tienen, pero no pueden enviar más.', 'defecto' => true],
            'postulacion' => ['nombre' => 'Postulaciones de devs', 'descripcion' => 'La página de postulación acepta postulaciones nuevas de desarrolladores.', 'defecto' => config('furbytes.postulacion_abierta')],
            'correos_dev' => ['nombre' => 'Correos @furbytes.xyz', 'descripcion' => 'Los devs pueden pedir su dirección @furbytes.xyz desde su perfil. Las que ya activaste siguen igual.', 'defecto' => true],
            'menores' => ['nombre' => 'Devs menores de edad', 'descripcion' => 'Los menores pueden postular (con autorización de un tutor) y recibir casos. Apagado, no pueden postular ni recibir casos nuevos.', 'aviso' => 'Actívalo solo después de revisar los aspectos legales.', 'defecto' => config('furbytes.menores_habilitados')],
        ];
    }

    public static function activo(string $clave): bool
    {
        $m = self::lista()[$clave] ?? throw new \InvalidArgumentException("Módulo desconocido: $clave");
        $valor = Ajuste::valor("modulo.$clave");

        return $valor === null ? (bool) $m['defecto'] : $valor === '1';
    }

    public static function fijar(string $clave, bool $activo): void
    {
        if (! array_key_exists($clave, self::lista())) {
            throw new \InvalidArgumentException("Módulo desconocido: $clave");
        }
        Ajuste::fijar("modulo.$clave", $activo ? '1' : '0');
    }

    public static function exigir(string $clave, string $mensaje): void
    {
        abort_unless(self::activo($clave), 403, $mensaje);
    }
}

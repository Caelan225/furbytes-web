<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Actividad extends ModeloPortal
{
    protected $table = 'actividad';

    const UPDATED_AT = null;
    public function usuario(): BelongsTo { return $this->belongsTo(Usuario::class, "usuario_id"); }

    public static function registrar(?int $usuarioId, string $accion, string $entidad = "", ?int $entidadId = null, string $detalle = ""): void
    {
        static::create(["usuario_id" => $usuarioId, "accion" => $accion, "entidad" => $entidad, "entidad_id" => $entidadId, "detalle" => mb_substr($detalle, 0, 500)]);
    }
}

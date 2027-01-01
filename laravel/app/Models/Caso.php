<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Caso extends ModeloPortal
{
    protected $attributes = ['moneda' => 'CLP'];
    protected $table = 'casos';

    const ESTADOS = ["recibido","evaluacion","cotizado","aceptado","en_desarrollo","en_revision","entregado","cerrado","rechazado","cancelado"];
    public function cliente(): BelongsTo { return $this->belongsTo(Usuario::class, "cliente_id"); }
    public function dev(): BelongsTo { return $this->belongsTo(Usuario::class, "asignado_a"); }
    public function factura(): BelongsTo { return $this->belongsTo(Factura::class, "factura_id"); }
    public function mensajes(): HasMany { return $this->hasMany(CasoMensaje::class, "caso_id"); }
    public function entregas(): HasMany { return $this->hasMany(CasoEntrega::class, "caso_id"); }
}

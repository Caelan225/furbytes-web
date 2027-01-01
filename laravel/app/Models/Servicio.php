<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Servicio extends ModeloPortal
{
    protected $attributes = ['moneda' => 'CLP'];
    protected $table = 'servicios';

    public function cliente(): BelongsTo { return $this->belongsTo(Usuario::class, "cliente_id"); }
}

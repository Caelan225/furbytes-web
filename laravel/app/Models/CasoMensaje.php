<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CasoMensaje extends ModeloPortal
{
    protected $table = 'caso_mensajes';

    const UPDATED_AT = null;
    public function caso(): BelongsTo { return $this->belongsTo(Caso::class, "caso_id"); }
    public function autor(): BelongsTo { return $this->belongsTo(Usuario::class, "autor_id"); }
}

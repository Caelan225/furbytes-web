<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CasoEntrega extends ModeloPortal
{
    protected $table = 'caso_entregas';

    const UPDATED_AT = null;
    public function caso(): BelongsTo { return $this->belongsTo(Caso::class, "caso_id"); }
    public function dev(): BelongsTo { return $this->belongsTo(Usuario::class, "dev_id"); }
}

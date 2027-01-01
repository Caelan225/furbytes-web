<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PagoDev extends ModeloPortal
{
    protected $attributes = ['moneda' => 'CLP'];
    protected $table = 'pagos_dev';

    const UPDATED_AT = null;
    public function dev(): BelongsTo { return $this->belongsTo(Usuario::class, "dev_id"); }
    public function caso(): BelongsTo { return $this->belongsTo(Caso::class, "caso_id"); }
}

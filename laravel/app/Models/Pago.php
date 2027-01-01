<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Pago extends ModeloPortal
{
    protected $table = 'pagos';

    const UPDATED_AT = null;
    public function factura(): BelongsTo { return $this->belongsTo(Factura::class, "factura_id"); }
}

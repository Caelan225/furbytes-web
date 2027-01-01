<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class FacturaLinea extends ModeloPortal
{
    protected $table = 'factura_lineas';

    public $timestamps = false;
    protected $casts = ["cantidad" => "float"];
    public function factura(): BelongsTo { return $this->belongsTo(Factura::class, "factura_id"); }
    public function servicio(): BelongsTo { return $this->belongsTo(Servicio::class, "servicio_id"); }
}

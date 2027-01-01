<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CorreoAdjunto extends ModeloPortal
{
    protected $table = 'correo_adjuntos';

    public $timestamps = false;
    protected $hidden = ["datos"];
    public function correo(): BelongsTo { return $this->belongsTo(Correo::class, "correo_id"); }
}

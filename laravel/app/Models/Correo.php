<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Correo extends ModeloPortal
{
    protected $table = 'correos';

    public $timestamps = false;
    protected $casts = ["leido" => "boolean"];
    public function usuario(): BelongsTo { return $this->belongsTo(Usuario::class, "usuario_id"); }
    public function adjuntos(): HasMany { return $this->hasMany(CorreoAdjunto::class, "correo_id"); }
}

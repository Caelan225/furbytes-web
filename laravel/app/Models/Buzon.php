<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Buzon extends ModeloPortal
{
    protected $table = 'buzones';

    const UPDATED_AT = null;
    protected $primaryKey = "usuario_id";
    public $incrementing = false;
    protected $guarded = [];
    public function usuario(): BelongsTo { return $this->belongsTo(Usuario::class, "usuario_id"); }
}

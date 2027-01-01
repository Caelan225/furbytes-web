<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Dev extends ModeloPortal
{
    protected $table = 'devs';

    protected $primaryKey = "usuario_id";
    public $incrementing = false;
    protected $guarded = [];
    public function usuario(): BelongsTo { return $this->belongsTo(Usuario::class, "usuario_id"); }
    public function tutor(): BelongsTo { return $this->belongsTo(Usuario::class, "tutor_id"); }
}

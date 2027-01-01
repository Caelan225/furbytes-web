<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Articulo extends Model
{
    protected $table = 'articulos';
    protected $guarded = ['id'];
    protected $casts = ["etiquetas" => "array", "publicado_en" => "datetime"];

    public function autor(): \Illuminate\Database\Eloquent\Relations\BelongsTo { return $this->belongsTo(Usuario::class, "autor_id"); }

    public function scopePublicados($q) { return $q->whereNotNull("publicado_en")->where("publicado_en", "<=", now())->orderByDesc("publicado_en"); }
}

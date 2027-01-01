<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Proyecto extends Model
{
    protected $table = 'proyectos';
    protected $guarded = ['id'];
    protected $casts = ["etiquetas" => "array", "galeria" => "array", "destacado" => "boolean", "publicado" => "boolean"];
}

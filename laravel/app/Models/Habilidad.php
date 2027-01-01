<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Habilidad extends Model
{
    protected $table = 'habilidades';
    protected $guarded = ['id'];
    protected $casts = ["visible" => "boolean"];
}

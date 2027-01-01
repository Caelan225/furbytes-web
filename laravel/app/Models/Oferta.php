<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Oferta extends Model
{
    protected $table = 'ofertas';
    protected $guarded = ['id'];
    protected $casts = ["visible" => "boolean"];
}

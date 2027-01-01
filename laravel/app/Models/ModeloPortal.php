<?php

namespace App\Models;

use App\Models\Concerns\TextosNoNulos;
use Illuminate\Database\Eloquent\Model;

// Base de las tablas heredadas de la app Node: marcas de tiempo "creado_en"/"actualizado_en" en texto
// ISO-8601 UTC con milisegundos (el mismo formato que strftime('%Y-%m-%dT%H:%M:%fZ') de SQLite).
abstract class ModeloPortal extends Model
{
    use TextosNoNulos;

    const CREATED_AT = 'creado_en';
    const UPDATED_AT = 'actualizado_en';

    protected $dateFormat = 'Y-m-d\TH:i:s.v\Z';

    protected $guarded = ['id'];
}

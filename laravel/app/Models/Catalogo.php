<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Catalogo extends ModeloPortal
{
    protected $table = 'catalogo';

    protected $casts = ["activo" => "boolean", "publico" => "boolean", "mostrar_precio" => "boolean"];
}

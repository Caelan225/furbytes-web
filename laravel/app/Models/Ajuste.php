<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Ajuste extends ModeloPortal
{
    protected $table = 'ajustes';

    const CREATED_AT = null;
    protected $primaryKey = "clave";
    protected $keyType = "string";
    public $incrementing = false;
    protected $guarded = [];

    public static function valor(string $clave, ?string $porDefecto = null): ?string
    {
        return static::find($clave)?->valor ?? $porDefecto;
    }

    public static function fijar(string $clave, string $valor): void
    {
        static::updateOrCreate(["clave" => $clave], ["valor" => $valor]);
    }
}

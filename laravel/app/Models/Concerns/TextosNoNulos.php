<?php

namespace App\Models\Concerns;

use Illuminate\Support\Facades\Schema;

// Las tablas heredadas de la app Node usan TEXT NOT NULL DEFAULT '' para los textos opcionales, y los
// formularios mandan null cuando un campo queda vacío: al guardar, null pasa a '' en esas columnas.
trait TextosNoNulos
{
    /** @var array<string, list<string>> */
    private static array $columnasTextoNoNulo = [];

    protected static function bootTextosNoNulos(): void
    {
        static::saving(function ($m) {
            foreach (self::columnasTextoNoNulo($m->getTable()) as $col) {
                if (array_key_exists($col, $m->getAttributes()) && $m->getAttributes()[$col] === null) {
                    $m->setAttribute($col, '');
                }
            }
        });
    }

    public static function columnasTextoNoNulo(string $tabla): array
    {
        return self::$columnasTextoNoNulo[$tabla] ??= collect(Schema::getColumns($tabla))
            ->filter(fn ($c) => ! $c['nullable'] && in_array($c['default'], ["''", "('')"], true))
            ->pluck('name')->all();
    }
}

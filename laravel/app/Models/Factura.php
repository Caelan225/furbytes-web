<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Factura extends ModeloPortal
{
    protected $attributes = ['moneda' => 'CLP'];
    protected $table = 'facturas';

    public function cliente(): BelongsTo { return $this->belongsTo(Usuario::class, "cliente_id"); }
    public function lineas(): HasMany { return $this->hasMany(FacturaLinea::class, "factura_id")->orderBy("orden"); }
    public function pagos(): HasMany { return $this->hasMany(Pago::class, "factura_id"); }

    public function pagado(): int { return (int) $this->pagos()->sum("importe"); }

    // "vencida" no se guarda: una factura pendiente vence al terminar el día del vencimiento.
    public function estadoEfectivo(?string $hoy = null): string
    {
        $hoy ??= \App\Support\Facturas::hoy();
        return $this->estado === "pendiente" && $this->fecha_vencimiento < $hoy ? "vencida" : $this->estado;
    }
}

<?php

namespace App\Filament\Admin\Resources\Facturas\Pages;

use App\Filament\Admin\Resources\Facturas\FacturaResource;
use App\Models\Actividad;
use App\Models\Factura;
use App\Support\Facturas;
use Filament\Resources\Pages\CreateRecord;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

class CreateFactura extends CreateRecord
{
    protected static string $resource = FacturaResource::class;

    protected function handleRecordCreation(array $data): Model
    {
        $emitir = (bool) ($this->data['emitir'] ?? false);
        $f = DB::transaction(function () use ($data, $emitir) {
            $f = Factura::create(collect($data)->only(['cliente_id', 'moneda', 'fecha_emision', 'fecha_vencimiento', 'notas'])->all() + ['estado' => 'borrador', 'total' => 0]);
            Facturas::guardarLineas($f, EditFactura::lineas($data['lineas'] ?? []));
            Actividad::registrar(auth()->id(), 'factura_creada', 'factura', $f->id);
            if ($emitir) {
                Facturas::emitir($f);
            }

            return $f;
        });
        if ($emitir) {
            Facturas::avisarEmitida($f);
        }

        return $f;
    }

    protected function getRedirectUrl(): string
    {
        return FacturaResource::getUrl('edit', ['record' => $this->record]);
    }
}

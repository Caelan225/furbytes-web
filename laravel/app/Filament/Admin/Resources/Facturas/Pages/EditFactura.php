<?php

namespace App\Filament\Admin\Resources\Facturas\Pages;

use App\Filament\Admin\Resources\Facturas\FacturaResource;
use App\Filament\Campos;
use App\Support\Facturas;
use Filament\Actions\Action;
use Filament\Resources\Pages\EditRecord;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

class EditFactura extends EditRecord
{
    protected static string $resource = FacturaResource::class;

    public function getTitle(): string
    {
        return 'Factura '.Facturas::numeroTexto($this->record->numero);
    }

    /** Líneas del formulario (precio como texto) a líneas del modelo (precio en centésimas). */
    public static function lineas(array $lineas): array
    {
        return collect($lineas)->values()->map(fn ($l) => [
            'descripcion' => trim($l['descripcion']), 'cantidad' => (float) $l['cantidad'],
            'precio_unitario' => Campos::aCentesimas($l['precio_unitario']) ?? 0, 'servicio_id' => $l['servicio_id'] ?: null,
        ])->all();
    }

    protected function mutateFormDataBeforeFill(array $data): array
    {
        $data['lineas'] = $this->record->lineas->map(fn ($l) => [
            'descripcion' => $l->descripcion, 'cantidad' => $l->cantidad + 0, 'servicio_id' => $l->servicio_id,
            'precio_unitario' => rtrim(rtrim(number_format($l->precio_unitario / 100, 2, ',', ''), '0'), ','),
        ])->all();

        return $data;
    }

    protected function handleRecordUpdate(Model $record, array $data): Model
    {
        if ($record->estado === 'pendiente') {
            Facturas::actualizarPendiente($record, $data['fecha_vencimiento'], (string) ($data['notas'] ?? ''));

            return $record;
        }
        abort_unless($record->estado === 'borrador', 409, 'Una factura pagada o anulada no se puede modificar.');
        $emitir = (bool) ($this->data['emitir'] ?? false);
        DB::transaction(function () use ($record, $data, $emitir) {
            $record->update(collect($data)->only(['cliente_id', 'moneda', 'fecha_emision', 'fecha_vencimiento', 'notas'])->all());
            Facturas::guardarLineas($record, self::lineas($data['lineas'] ?? []));
            if ($emitir) {
                Facturas::emitir($record);
            }
        });
        if ($emitir) {
            Facturas::avisarEmitida($record);
        }

        return $record;
    }

    protected function getHeaderActions(): array
    {
        return [
            Action::make('ver')->label('Ver / imprimir')->icon('heroicon-o-printer')->color('gray')->url(fn () => route('factura.ver', $this->record))->openUrlInNewTab(),
            ...FacturaResource::acciones(),
        ];
    }
}

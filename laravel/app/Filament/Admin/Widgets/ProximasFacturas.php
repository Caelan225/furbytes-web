<?php

namespace App\Filament\Admin\Widgets;

use App\Filament\Admin\Resources\Facturas\FacturaResource;
use App\Filament\Campos;
use App\Models\Factura;
use App\Support\Facturas;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use Filament\Widgets\TableWidget;

class ProximasFacturas extends TableWidget
{
    protected static ?int $sort = 2;
    protected int|string|array $columnSpan = 'full';
    protected static ?string $heading = 'Facturas pendientes por vencimiento';

    public function table(Table $table): Table
    {
        return $table->query(Factura::query()->with('cliente')->where('estado', 'pendiente')->orderBy('fecha_vencimiento'))
            ->paginated([10])
            ->columns([
                TextColumn::make('numero')->label('N.º')->formatStateUsing(fn ($state) => Facturas::numeroTexto($state)),
                TextColumn::make('cliente.nombre')->label('Cliente'),
                TextColumn::make('fecha_vencimiento')->label('Vence')->date('d-m-Y')
                    ->color(fn (Factura $f) => $f->fecha_vencimiento < Facturas::hoy() ? 'danger' : null),
                Campos::columnaImporte('total', 'Total'),
            ])
            ->recordUrl(fn (Factura $f) => FacturaResource::getUrl('edit', ['record' => $f]))
            ->emptyStateHeading('No hay facturas pendientes');
    }
}

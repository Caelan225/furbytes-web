<?php

namespace App\Filament\Cliente\Resources\Facturas;

use App\Filament\Admin\Resources\Facturas\FacturaResource as Admin;
use App\Filament\Campos;
use App\Filament\Cliente\Resources\Facturas\Pages\ManageFacturas;
use App\Models\Factura;
use App\Support\Facturas;
use Filament\Actions\Action;
use Filament\Resources\Resource;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;

// Facturas del cliente (sin borradores).
class FacturaResource extends Resource
{
    protected static ?string $model = Factura::class;
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-document-text';
    protected static ?int $navigationSort = 20;
    protected static ?string $modelLabel = 'factura';
    protected static ?string $pluralModelLabel = 'Facturas';

    public static function getEloquentQuery(): Builder
    {
        return parent::getEloquentQuery()->where('cliente_id', auth()->id())->where('estado', '<>', 'borrador');
    }

    public static function canCreate(): bool
    {
        return false;
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('fecha_emision', 'desc')->modifyQueryUsing(fn (Builder $query) => $query->withSum('pagos as pagado_sum', 'importe'))
            ->columns([
                TextColumn::make('numero')->label('N.º')->formatStateUsing(fn ($state) => Facturas::numeroTexto($state)),
                TextColumn::make('fecha_emision')->label('Emisión')->date('d-m-Y')->sortable(),
                TextColumn::make('fecha_vencimiento')->label('Vence')->date('d-m-Y')->sortable(),
                Campos::columnaImporte('total', 'Total'),
                TextColumn::make('saldo')->label('Pendiente')->alignEnd()
                    ->state(fn (Factura $record) => $record->estado === 'pendiente' ? max(0, $record->total - (int) $record->pagado_sum) : null)
                    ->formatStateUsing(fn ($state, Factura $record) => Facturas::formatear($state, $record->moneda))->placeholder('—'),
                TextColumn::make('estado_efectivo')->label('Estado')->badge()->state(fn (Factura $record) => $record->estadoEfectivo())
                    ->formatStateUsing(fn ($state) => Admin::ETIQUETAS[$state])->color(fn ($state) => Admin::COLORES[$state]),
            ])
            ->recordUrl(fn (Factura $record) => route('factura.ver', $record))
            ->recordActions([Action::make('ver')->label('Ver / imprimir')->icon('heroicon-o-printer')->url(fn (Factura $record) => route('factura.ver', $record))])
            ->emptyStateHeading('Aún no tienes facturas');
    }

    public static function getPages(): array
    {
        return ['index' => ManageFacturas::route('/')];
    }
}

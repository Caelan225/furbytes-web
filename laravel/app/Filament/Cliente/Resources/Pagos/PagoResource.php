<?php

namespace App\Filament\Cliente\Resources\Pagos;

use App\Filament\Cliente\Resources\Pagos\Pages\ManagePagos;
use App\Models\Pago;
use App\Support\Facturas;
use Filament\Resources\Resource;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;

class PagoResource extends Resource
{
    protected static ?string $model = Pago::class;
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-banknotes';
    protected static ?int $navigationSort = 30;
    protected static ?string $modelLabel = 'pago';
    protected static ?string $pluralModelLabel = 'Pagos';

    public static function getEloquentQuery(): Builder
    {
        return parent::getEloquentQuery()->whereHas('factura', fn ($f) => $f->where('cliente_id', auth()->id()))->with('factura');
    }

    public static function canCreate(): bool
    {
        return false;
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('fecha', 'desc')->columns([
            TextColumn::make('fecha')->date('d-m-Y'),
            TextColumn::make('factura.numero')->label('Factura')->formatStateUsing(fn ($state) => Facturas::numeroTexto($state))
                ->url(fn (Pago $record) => route('factura.ver', $record->factura_id)),
            TextColumn::make('metodo')->label('Método')->formatStateUsing(fn ($state) => ucfirst($state)),
            TextColumn::make('referencia')->placeholder('—'),
            TextColumn::make('importe')->alignEnd()->formatStateUsing(fn ($state, Pago $record) => Facturas::formatear((int) $state, $record->factura->moneda)),
        ])->emptyStateHeading('Sin pagos registrados');
    }

    public static function getPages(): array
    {
        return ['index' => ManagePagos::route('/')];
    }
}

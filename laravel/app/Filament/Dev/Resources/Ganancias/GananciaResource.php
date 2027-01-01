<?php

namespace App\Filament\Dev\Resources\Ganancias;

use App\Filament\Dev\Resources\Ganancias\Pages\ManageGanancias;
use App\Models\PagoDev;
use App\Support\Facturas;
use Filament\Resources\Resource;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;

class GananciaResource extends Resource
{
    protected static ?string $model = PagoDev::class;
    protected static ?string $slug = 'ganancias';
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-wallet';
    protected static ?int $navigationSort = 20;
    protected static ?string $modelLabel = 'pago';
    protected static ?string $pluralModelLabel = 'Ganancias';
    protected static ?string $navigationLabel = 'Ganancias';

    public static function getEloquentQuery(): Builder
    {
        return parent::getEloquentQuery()->where('dev_id', auth()->id())->with('caso');
    }

    public static function canCreate(): bool
    {
        return false;
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('id', 'desc')->columns([
            TextColumn::make('caso.titulo')->label('Caso')->description(fn (PagoDev $record) => $record->caso_id ? "#{$record->caso_id}" : null)->limit(50),
            TextColumn::make('monto')->alignEnd()->formatStateUsing(fn ($state, PagoDev $record) => Facturas::formatear((int) $state, $record->moneda)),
            TextColumn::make('estado')->badge()->formatStateUsing(fn ($state) => $state === 'pagado' ? 'Pagado' : 'Pendiente')
                ->color(fn ($state) => $state === 'pagado' ? 'success' : 'warning'),
            TextColumn::make('pagado_en')->label('Pagado el')->date('d-m-Y')->placeholder('—'),
            TextColumn::make('referencia')->placeholder('—'),
        ])->emptyStateHeading('Aún no tienes pagos');
    }

    public static function getPages(): array
    {
        return ['index' => ManageGanancias::route('/')];
    }
}

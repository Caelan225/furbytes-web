<?php

namespace App\Filament\Cliente\Resources\Servicios;

use App\Filament\Admin\Resources\Servicios\ServicioResource as Admin;
use App\Filament\Campos;
use App\Filament\Cliente\Resources\Servicios\Pages\ManageServicios;
use App\Models\Servicio;
use App\Support\Facturas;
use Filament\Resources\Resource;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;

class ServicioResource extends Resource
{
    protected static ?string $model = Servicio::class;
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-server-stack';
    protected static ?int $navigationSort = 10;
    protected static ?string $modelLabel = 'servicio';
    protected static ?string $pluralModelLabel = 'Servicios';

    public static function getEloquentQuery(): Builder
    {
        return parent::getEloquentQuery()->where('cliente_id', auth()->id());
    }

    public static function canCreate(): bool
    {
        return false;
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('id', 'desc')->columns([
            TextColumn::make('nombre')->description(fn (Servicio $record) => $record->descripcion ?: null)->wrap(),
            Campos::columnaImporte('precio', 'Precio'),
            TextColumn::make('periodicidad')->formatStateUsing(fn ($state) => Facturas::PERIODICIDADES[$state] ?? $state),
            TextColumn::make('estado')->badge()->formatStateUsing(fn ($state) => Admin::ESTADOS[$state])
                ->color(fn ($state) => match ($state) { 'activo' => 'success', 'pausado' => 'warning', default => 'gray' }),
            TextColumn::make('proxima_renovacion')->label('Próxima renovación')->date('d-m-Y')->placeholder('—'),
        ])->emptyStateHeading('Aún no tienes servicios contratados');
    }

    public static function getPages(): array
    {
        return ['index' => ManageServicios::route('/')];
    }
}

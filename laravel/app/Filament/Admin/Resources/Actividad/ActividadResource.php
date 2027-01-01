<?php

namespace App\Filament\Admin\Resources\Actividad;

use App\Filament\Admin\Resources\Actividad\Pages\ManageActividad;
use App\Models\Actividad;
use Filament\Resources\Resource;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Filters\SelectFilter;
use Filament\Tables\Table;

// Registro de actividad, solo lectura.
class ActividadResource extends Resource
{
    protected static ?string $model = Actividad::class;
    protected static ?string $slug = 'actividad';
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-clipboard-document-list';
    protected static string|\UnitEnum|null $navigationGroup = 'Configuración';
    protected static ?int $navigationSort = 90;
    protected static ?string $modelLabel = 'registro';
    protected static ?string $pluralModelLabel = 'Actividad';
    protected static ?string $navigationLabel = 'Actividad';

    public static function canCreate(): bool
    {
        return false;
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('id', 'desc')->modifyQueryUsing(fn ($query) => $query->with('usuario'))
            ->columns([
                TextColumn::make('creado_en')->label('Cuándo')->dateTime('d-m-Y H:i', config('furbytes.zona'))->sortable(),
                TextColumn::make('usuario.nombre')->label('Quién')->placeholder('sistema')->searchable(),
                TextColumn::make('accion')->label('Acción')->badge()->color('gray')->searchable(),
                TextColumn::make('entidad')->formatStateUsing(fn ($state, Actividad $a) => $state ? "$state #{$a->entidad_id}" : '—'),
                TextColumn::make('detalle')->wrap()->limit(120)->searchable(),
            ])
            ->filters([SelectFilter::make('accion')->label('Acción')->options(fn () => Actividad::distinct()->orderBy('accion')->pluck('accion', 'accion')->all())]);
    }

    public static function getPages(): array
    {
        return ['index' => ManageActividad::route('/')];
    }
}

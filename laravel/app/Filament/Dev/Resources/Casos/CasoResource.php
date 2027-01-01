<?php

namespace App\Filament\Dev\Resources\Casos;

use App\Filament\Dev\Resources\Casos\Pages;
use App\Filament\Dev\Resources\Casos\RelationManagers;
use App\Models\Caso;
use App\Support\Casos;
use App\Support\Devs;
use App\Support\Facturas;
use Filament\Actions\ViewAction;
use Filament\Infolists\Components\TextEntry;
use Filament\Resources\Resource;
use Filament\Schemas\Components\Section;
use Filament\Schemas\Schema;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;

// Casos asignados al dev. Nunca muestra datos del cliente; solo lo que furbytes le cuenta.
class CasoResource extends Resource
{
    protected static ?string $model = Caso::class;
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-briefcase';
    protected static ?int $navigationSort = 10;
    protected static ?string $modelLabel = 'caso';
    protected static ?string $pluralModelLabel = 'Mis casos';

    public static function canAccess(): bool
    {
        return Devs::habilitado();
    }

    public static function getEloquentQuery(): Builder
    {
        return parent::getEloquentQuery()->where('asignado_a', auth()->id())
            ->select(['id', 'titulo', 'descripcion', 'tipo', 'plazo', 'enlaces', 'estado', 'pago_dev', 'moneda', 'instrucciones_dev', 'entrega_estimada', 'creado_en', 'actualizado_en', 'asignado_a']);
    }

    public static function canCreate(): bool
    {
        return false;
    }

    public static function infolist(Schema $schema): Schema
    {
        $texto = fn ($state) => nl2br(e($state));

        return $schema->columns(3)->components([
            Section::make('El trabajo')->columnSpan(2)->columns(2)->schema([
                TextEntry::make('tipo')->placeholder('—'),
                TextEntry::make('plazo')->date('d-m-Y')->placeholder('—'),
                TextEntry::make('descripcion')->label('Descripción')->columnSpanFull()->formatStateUsing($texto)->html(),
                TextEntry::make('enlaces')->columnSpanFull()->placeholder('—')->formatStateUsing($texto)->html(),
                TextEntry::make('instrucciones_dev')->label('Instrucciones de furbytes')->columnSpanFull()->placeholder('—')->formatStateUsing($texto)->html(),
            ]),
            Section::make('Estado')->columnSpan(1)->schema([
                TextEntry::make('estado')->badge()->formatStateUsing(fn ($state) => Casos::ESTADOS[$state])->color(fn ($state) => Casos::COLORES[$state]),
                TextEntry::make('pago_dev')->label('Tu pago')->formatStateUsing(fn ($state, Caso $record) => Facturas::formatear($state === null ? null : (int) $state, $record->moneda))->placeholder('—'),
                TextEntry::make('entrega_estimada')->label('Entrega estimada')->date('d-m-Y')->placeholder('—'),
            ]),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('actualizado_en', 'desc')->columns([
            TextColumn::make('id')->label('#'),
            TextColumn::make('titulo')->label('Título')->limit(60),
            TextColumn::make('estado')->badge()->formatStateUsing(fn ($state) => Casos::ESTADOS[$state])->color(fn ($state) => Casos::COLORES[$state]),
            TextColumn::make('pago_dev')->label('Tu pago')->alignEnd()->formatStateUsing(fn ($state, Caso $record) => Facturas::formatear($state === null ? null : (int) $state, $record->moneda))->placeholder('—'),
            TextColumn::make('actualizado_en')->label('Actualizado')->since(),
        ])->recordActions([ViewAction::make()])->emptyStateHeading('Aún no tienes casos asignados');
    }

    public static function getRelations(): array
    {
        return [RelationManagers\MensajesRelationManager::class, RelationManagers\EntregasRelationManager::class];
    }

    public static function getPages(): array
    {
        return ['index' => Pages\ListCasos::route('/'), 'view' => Pages\VerCaso::route('/{record}')];
    }
}

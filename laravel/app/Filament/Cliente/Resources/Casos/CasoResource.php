<?php

namespace App\Filament\Cliente\Resources\Casos;

use App\Filament\Cliente\Resources\Casos\Pages;
use App\Models\Caso;
use App\Support\Casos;
use App\Support\Facturas;
use Filament\Actions\ViewAction;
use Filament\Forms\Components\DatePicker;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Infolists\Components\TextEntry;
use Filament\Resources\Resource;
use Filament\Schemas\Components\Section;
use Filament\Schemas\Schema;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;

// Casos (pedidos de trabajo) del cliente. Nunca ve quién trabaja en su caso: habla solo con furbytes.
class CasoResource extends Resource
{
    protected static ?string $model = Caso::class;
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-briefcase';
    protected static ?int $navigationSort = 5;
    protected static ?string $modelLabel = 'caso';
    protected static ?string $pluralModelLabel = 'Casos';

    public static function getEloquentQuery(): Builder
    {
        return parent::getEloquentQuery()->where('cliente_id', auth()->id());
    }

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(2)->components([
            TextInput::make('titulo')->label('¿Qué necesitas?')->required()->maxLength(150)->columnSpanFull(),
            Textarea::make('descripcion')->label('Cuéntanos los detalles')->required()->maxLength(5000)->rows(6)->columnSpanFull(),
            TextInput::make('tipo')->label('Tipo de proyecto')->placeholder('Web, tienda, app, mantención…')->maxLength(80),
            TextInput::make('presupuesto')->label('Presupuesto aproximado')->maxLength(80),
            DatePicker::make('plazo')->label('¿Para cuándo?')->native(false)->displayFormat('d-m-Y')->minDate(now()),
            Textarea::make('enlaces')->label('Enlaces de referencia (uno por línea)')->rows(3)->columnSpanFull(),
        ]);
    }

    public static function infolist(Schema $schema): Schema
    {
        $texto = fn ($state) => nl2br(e($state));

        return $schema->columns(3)->components([
            Section::make('Tu pedido')->columnSpan(2)->columns(2)->schema([
                TextEntry::make('creado_en')->label('Enviado')->dateTime('d-m-Y H:i', config('furbytes.zona')),
                TextEntry::make('tipo')->placeholder('—'),
                TextEntry::make('presupuesto')->placeholder('—'),
                TextEntry::make('plazo')->date('d-m-Y')->placeholder('—'),
                TextEntry::make('descripcion')->label('Detalles')->columnSpanFull()->formatStateUsing($texto)->html(),
                TextEntry::make('enlaces')->columnSpanFull()->placeholder('—')->formatStateUsing($texto)->html(),
            ]),
            Section::make('Estado')->columnSpan(1)->schema([
                TextEntry::make('estado')->badge()->formatStateUsing(fn ($state) => Casos::ESTADOS[$state])->color(fn ($state) => Casos::COLORES[$state]),
                TextEntry::make('precio')->formatStateUsing(fn ($state, Caso $record) => Facturas::formatear($state === null ? null : (int) $state, $record->moneda))->placeholder('Sin cotizar'),
                TextEntry::make('entrega_estimada')->label('Entrega estimada')->date('d-m-Y')->placeholder('—'),
            ]),
            Section::make('Cotización')->columnSpanFull()->visible(fn (Caso $record) => $record->cotizacion !== '')
                ->schema([TextEntry::make('cotizacion')->hiddenLabel()->formatStateUsing($texto)->html()]),
            Section::make('Entrega')->columnSpanFull()->visible(fn (Caso $record) => $record->mensaje_entrega !== '')
                ->schema([TextEntry::make('mensaje_entrega')->hiddenLabel()->formatStateUsing($texto)->html()]),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('creado_en', 'desc')->columns([
            TextColumn::make('id')->label('#'),
            TextColumn::make('titulo')->label('Título')->limit(60),
            TextColumn::make('estado')->badge()->formatStateUsing(fn ($state) => Casos::ESTADOS[$state])->color(fn ($state) => Casos::COLORES[$state]),
            TextColumn::make('precio')->alignEnd()->formatStateUsing(fn ($state, Caso $record) => Facturas::formatear($state === null ? null : (int) $state, $record->moneda))->placeholder('—'),
            TextColumn::make('actualizado_en')->label('Actualizado')->since(),
        ])->recordActions([ViewAction::make()])->emptyStateHeading('Aún no has enviado casos')
            ->emptyStateDescription('Cuéntanos qué necesitas y te enviamos una cotización.');
    }

    public static function getRelations(): array
    {
        return [RelationManagers\MensajesRelationManager::class];
    }

    public static function getPages(): array
    {
        return ['index' => Pages\ListCasos::route('/'), 'view' => Pages\VerCaso::route('/{record}')];
    }
}

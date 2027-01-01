<?php

namespace App\Filament\Admin\Resources\Catalogo;

use App\Filament\Admin\Resources\Catalogo\Pages\ManageCatalogo;
use App\Models\Catalogo;
use App\Support\Facturas;
use Filament\Actions\DeleteAction;
use Filament\Actions\EditAction;
use Filament\Forms\Components\DateTimePicker;
use Filament\Forms\Components\FileUpload;
use Filament\Forms\Components\MarkdownEditor;
use Filament\Forms\Components\Select;
use Filament\Forms\Components\TagsInput;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Forms\Components\Toggle;
use Filament\Resources\Resource;
use Filament\Schemas\Schema;
use Filament\Tables\Columns\ImageColumn;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Columns\ToggleColumn;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

// Contenido del sitio público: Catálogo y planes.
class CatalogoResource extends Resource
{
    protected static ?string $model = Catalogo::class;

    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-tag';

    protected static string|\UnitEnum|null $navigationGroup = 'Sitio web';

    protected static ?int $navigationSort = 70;

    protected static ?string $slug = 'catalogo';

    protected static ?string $modelLabel = 'servicio del catálogo';

    protected static ?string $pluralModelLabel = 'Catálogo y planes';

    protected static ?string $navigationLabel = 'Catálogo y planes';

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(1)->components([
            TextInput::make('grupo')->maxLength(80)->datalist(fn () => Catalogo::query()->distinct()->pluck('grupo')->filter()->values()->all()),
            TextInput::make('nombre')->required()->maxLength(160),
            Textarea::make('descripcion')->label('Descripción')->rows(3)->maxLength(1000),
            Select::make('periodicidad')->options(Facturas::PERIODICIDADES)->default('unico')->required(),
            Select::make('moneda')->options(array_combine(array_keys(Facturas::MONEDAS), array_keys(Facturas::MONEDAS)))->default('CLP')->required(),
            TextInput::make('precio')->label('Precio de referencia')->numeric()->minValue(0)->helperText('En la moneda elegida, sin puntos de miles. Vacío = a cotizar.')
                ->formatStateUsing(fn ($state) => $state === null ? null : $state / 100)
                ->dehydrateStateUsing(fn ($state) => ($state === null || $state === '') ? null : (int) round($state * 100)),
            Toggle::make('activo')->label('Activo (se puede usar al crear servicios de clientes)')->default(true),
            Toggle::make('publico')->label('Mostrar en la página pública de planes'),
            Toggle::make('mostrar_precio')->label('Mostrar el precio en la web'),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->reorderable('orden')->defaultSort('orden')
            ->columns([
                TextColumn::make('grupo')->badge(),
                TextColumn::make('nombre')->searchable(),
                TextColumn::make('precio')->formatStateUsing(fn ($state, $record) => Facturas::formatear($state, $record->moneda))->placeholder('A cotizar'),
                TextColumn::make('periodicidad'),
                ToggleColumn::make('activo'),
                ToggleColumn::make('publico')->label('Web'),
            ])
            ->recordActions([EditAction::make(), DeleteAction::make()]);
    }

    public static function getPages(): array
    {
        return ['index' => ManageCatalogo::route('/')];
    }
}

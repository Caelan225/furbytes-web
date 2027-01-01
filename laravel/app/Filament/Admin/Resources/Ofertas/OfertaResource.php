<?php

namespace App\Filament\Admin\Resources\Ofertas;

use App\Filament\Admin\Resources\Ofertas\Pages\ManageOfertas;
use App\Models\Oferta;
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

// Contenido del sitio público: Servicios (portada).
class OfertaResource extends Resource
{
    protected static ?string $model = Oferta::class;

    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-squares-2x2';

    protected static string|\UnitEnum|null $navigationGroup = 'Sitio web';

    protected static ?int $navigationSort = 10;

    protected static ?string $modelLabel = 'servicio de la portada';

    protected static ?string $pluralModelLabel = 'Servicios (portada)';

    protected static ?string $navigationLabel = 'Servicios (portada)';

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(1)->components([
            TextInput::make('titulo')->label('Título')->required()->maxLength(120),
            Select::make('icono')->label('Icono')->options(['web' => 'Web / plataformas', 'backend' => 'Backend / servidores', 'reversa' => 'Ingeniería inversa (lupa)', 'herramientas' => 'Herramientas (código)'])->default('web')->required(),
            Textarea::make('descripcion')->label('Descripción')->rows(3)->maxLength(600),
            Toggle::make('visible')->default(true),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->reorderable('orden')->defaultSort('orden')
            ->columns([
                TextColumn::make('titulo')->label('Título')->searchable(),
                TextColumn::make('descripcion')->label('Descripción')->limit(70),
                ToggleColumn::make('visible'),
            ])
            ->recordActions([EditAction::make(), DeleteAction::make()]);
    }

    public static function getPages(): array
    {
        return ['index' => ManageOfertas::route('/')];
    }
}

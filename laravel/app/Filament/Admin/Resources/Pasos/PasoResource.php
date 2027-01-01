<?php

namespace App\Filament\Admin\Resources\Pasos;

use App\Filament\Admin\Resources\Pasos\Pages\ManagePasos;
use App\Models\Paso;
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

// Contenido del sitio público: Cómo trabajo.
class PasoResource extends Resource
{
    protected static ?string $model = Paso::class;

    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-arrow-trending-up';

    protected static string|\UnitEnum|null $navigationGroup = 'Sitio web';

    protected static ?int $navigationSort = 40;

    protected static ?string $modelLabel = 'paso';

    protected static ?string $pluralModelLabel = 'Cómo trabajo';

    protected static ?string $navigationLabel = 'Cómo trabajo';

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(1)->components([
            TextInput::make('etiqueta')->label('Etiqueta')->helperText('Ej.: contacto, propuesta')->maxLength(40),
            TextInput::make('titulo')->label('Título')->required()->maxLength(120),
            Textarea::make('descripcion')->label('Descripción')->rows(2)->maxLength(400),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->reorderable('orden')->defaultSort('orden')
            ->columns([
                TextColumn::make('etiqueta'),
                TextColumn::make('titulo')->label('Título'),
                TextColumn::make('descripcion')->label('Descripción')->limit(70),
            ])
            ->recordActions([EditAction::make(), DeleteAction::make()]);
    }

    public static function getPages(): array
    {
        return ['index' => ManagePasos::route('/')];
    }
}

<?php

namespace App\Filament\Admin\Resources\Preguntas;

use App\Filament\Admin\Resources\Preguntas\Pages\ManagePreguntas;
use App\Models\Pregunta;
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

// Contenido del sitio público: Preguntas frecuentes.
class PreguntaResource extends Resource
{
    protected static ?string $model = Pregunta::class;

    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-question-mark-circle';

    protected static string|\UnitEnum|null $navigationGroup = 'Sitio web';

    protected static ?int $navigationSort = 50;

    protected static ?string $modelLabel = 'pregunta frecuente';

    protected static ?string $pluralModelLabel = 'Preguntas frecuentes';

    protected static ?string $navigationLabel = 'Preguntas frecuentes';

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(1)->components([
            TextInput::make('pregunta')->required()->maxLength(200),
            Textarea::make('respuesta')->required()->rows(4)->maxLength(2000),
            Toggle::make('visible')->default(true),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->reorderable('orden')->defaultSort('orden')
            ->columns([
                TextColumn::make('pregunta')->searchable(),
                ToggleColumn::make('visible'),
            ])
            ->recordActions([EditAction::make(), DeleteAction::make()]);
    }

    public static function getPages(): array
    {
        return ['index' => ManagePreguntas::route('/')];
    }
}

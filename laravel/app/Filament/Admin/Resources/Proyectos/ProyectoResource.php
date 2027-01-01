<?php

namespace App\Filament\Admin\Resources\Proyectos;

use App\Filament\Admin\Resources\Proyectos\Pages\ManageProyectos;
use App\Models\Proyecto;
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

// Contenido del sitio público: Proyectos.
class ProyectoResource extends Resource
{
    protected static ?string $model = Proyecto::class;

    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-photo';

    protected static string|\UnitEnum|null $navigationGroup = 'Sitio web';

    protected static ?int $navigationSort = 30;

    protected static ?string $modelLabel = 'proyecto';

    protected static ?string $pluralModelLabel = 'Proyectos';

    protected static ?string $navigationLabel = 'Proyectos';

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(1)->components([
            TextInput::make('titulo')->label('Título')->required()->maxLength(160)->live(onBlur: true)
                ->afterStateUpdated(fn ($state, $set, ?Model $record) => $record ? null : $set('slug', Str::slug((string) $state))),
            TextInput::make('slug')->label('Dirección (/proyectos/...)')->required()->maxLength(160)->alphaDash()->unique(ignoreRecord: true),
            Textarea::make('resumen')->label('Resumen')->rows(2)->maxLength(400),
            TagsInput::make('etiquetas')->label('Tecnologías'),
            FileUpload::make('imagen')->label('Imagen de portada')->image()->disk('public')->directory('proyectos')->imageEditor()->maxSize(4096),
            FileUpload::make('galeria')->label('Galería')->image()->multiple()->reorderable()->disk('public')->directory('proyectos')->maxFiles(12)->maxSize(4096),
            MarkdownEditor::make('cuerpo')->label('Descripción detallada (opcional)')->fileAttachmentsDisk('public')->fileAttachmentsDirectory('proyectos'),
            TextInput::make('enlace')->label('Enlace externo')->url()->maxLength(300),
            Toggle::make('destacado')->label('Mostrar en la portada')->default(true),
            Toggle::make('publicado')->default(true),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->reorderable('orden')->defaultSort('orden')
            ->columns([
                ImageColumn::make('imagen')->disk('public')->label(''),
                TextColumn::make('titulo')->label('Título')->searchable(),
                TextColumn::make('etiquetas')->badge(),
                ToggleColumn::make('destacado')->label('Portada'),
                ToggleColumn::make('publicado'),
            ])
            ->recordActions([EditAction::make(), DeleteAction::make()]);
    }

    public static function getPages(): array
    {
        return ['index' => ManageProyectos::route('/')];
    }
}

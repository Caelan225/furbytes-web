<?php

namespace App\Filament\Admin\Resources\Articulos;

use App\Filament\Admin\Resources\Articulos\Pages\ManageArticulos;
use App\Models\Articulo;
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

// Contenido del sitio público: Blog.
class ArticuloResource extends Resource
{
    protected static ?string $model = Articulo::class;

    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-newspaper';

    protected static string|\UnitEnum|null $navigationGroup = 'Sitio web';

    protected static ?int $navigationSort = 60;

    protected static ?string $modelLabel = 'artículo';

    protected static ?string $pluralModelLabel = 'Blog';

    protected static ?string $navigationLabel = 'Blog';

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(1)->components([
            TextInput::make('titulo')->label('Título')->required()->maxLength(200)->live(onBlur: true)
                ->afterStateUpdated(fn ($state, $set, ?Model $record) => $record ? null : $set('slug', Str::slug((string) $state))),
            TextInput::make('slug')->label('Dirección (/blog/...)')->required()->maxLength(200)->alphaDash()->unique(ignoreRecord: true),
            Textarea::make('resumen')->label('Resumen')->rows(2)->maxLength(400),
            FileUpload::make('portada')->image()->disk('public')->directory('blog')->imageEditor()->maxSize(4096),
            MarkdownEditor::make('cuerpo')->label('Contenido')->required()->fileAttachmentsDisk('public')->fileAttachmentsDirectory('blog'),
            TagsInput::make('etiquetas'),
            DateTimePicker::make('publicado_en')->label('Publicado el')->helperText('Vacío = borrador. Con fecha futura se publica ese día.')->seconds(false),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('id', 'desc')
            ->columns([
                TextColumn::make('titulo')->label('Título')->searchable(),
                TextColumn::make('publicado_en')->label('Publicado')->dateTime('d-m-Y H:i')->placeholder('Borrador')->sortable(),
                TextColumn::make('autor.nombre')->label('Autor'),
            ])
            ->recordActions([EditAction::make(), DeleteAction::make()]);
    }

    public static function getPages(): array
    {
        return ['index' => ManageArticulos::route('/')];
    }
}

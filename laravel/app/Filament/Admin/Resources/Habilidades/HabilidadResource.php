<?php

namespace App\Filament\Admin\Resources\Habilidades;

use App\Filament\Admin\Resources\Habilidades\Pages\ManageHabilidades;
use App\Models\Habilidad;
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

// Contenido del sitio público: Stack.
class HabilidadResource extends Resource
{
    protected static ?string $model = Habilidad::class;

    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-chart-bar';

    protected static string|\UnitEnum|null $navigationGroup = 'Sitio web';

    protected static ?int $navigationSort = 20;

    protected static ?string $modelLabel = 'área del stack';

    protected static ?string $pluralModelLabel = 'Stack';

    protected static ?string $navigationLabel = 'Stack';

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(1)->components([
            TextInput::make('area')->label('Área')->required()->maxLength(80),
            TextInput::make('detalle')->label('Detalle')->helperText('Ej.: Node.js · Python · C#')->maxLength(120),
            TextInput::make('nivel')->label('Nivel (%)')->integer()->minValue(0)->maxValue(100)->step(5)->default(70)->required(),
            Toggle::make('visible')->default(true),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->reorderable('orden')->defaultSort('orden')
            ->columns([
                TextColumn::make('area')->label('Área'),
                TextColumn::make('detalle'),
                TextColumn::make('nivel')->suffix('%'),
                ToggleColumn::make('visible'),
            ])
            ->recordActions([EditAction::make(), DeleteAction::make()]);
    }

    public static function getPages(): array
    {
        return ['index' => ManageHabilidades::route('/')];
    }
}

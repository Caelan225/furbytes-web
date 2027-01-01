<?php

namespace App\Filament\Compartido\Correos;

use App\Filament\Compartido\Correos\Pages;
use App\Models\Correo;
use App\Support\Webmail;
use Filament\Actions\BulkAction;
use Filament\Forms\Components\FileUpload;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Resources\Resource;
use Filament\Tables\Columns\IconColumn;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;

// Webmail alias@furbytes.xyz, para devs y admins con buzón. Se registra en los paneles admin y dev.
class CorreoResource extends Resource
{
    protected static ?string $model = Correo::class;
    protected static ?string $slug = 'correos';
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-inbox';
    protected static ?int $navigationSort = 25;
    protected static ?string $modelLabel = 'correo';
    protected static ?string $pluralModelLabel = 'Correo';
    protected static ?string $navigationLabel = 'Mi correo';

    public static function canAccess(): bool
    {
        return auth()->check() && Webmail::buzonDe(auth()->id()) !== null;
    }

    public static function getNavigationBadge(): ?string
    {
        $n = Correo::where('usuario_id', auth()->id())->where('carpeta', 'entrada')->where('leido', false)->count();

        return $n ? (string) $n : null;
    }

    public static function getEloquentQuery(): Builder
    {
        return parent::getEloquentQuery()->where('usuario_id', auth()->id());
    }

    /** Campos para redactar o responder. */
    public static function campos(): array
    {
        return [
            TextInput::make('para')->label('Para')->required()->placeholder('uno@correo.cl, otro@correo.cl'),
            TextInput::make('cc')->label('CC'),
            TextInput::make('asunto')->maxLength(300),
            Textarea::make('texto')->label('Mensaje')->required()->rows(12)->maxLength(200_000),
            FileUpload::make('adjuntos')->multiple()->maxFiles(10)->maxSize(10 * 1024)->storeFiles(false)->previewable(false),
        ];
    }

    /** Pasa los archivos subidos a adjuntos del webmail. */
    public static function adjuntos(array $archivos): array
    {
        return array_values(array_map(fn ($f) => [
            'nombre' => $f->getClientOriginalName(), 'datos' => file_get_contents($f->getRealPath()),
            'tipo' => preg_match('#^[\w.+-]+/[\w.+-]+$#', (string) $f->getMimeType()) ? $f->getMimeType() : 'application/octet-stream',
        ], array_filter($archivos, fn ($f) => is_object($f))));
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('fecha', 'desc')
            ->modifyQueryUsing(fn ($query) => $query->withCount(['adjuntos' => fn ($q) => $q->whereNull('cid')]))
            ->recordClasses(fn (Correo $record) => $record->leido ? null : 'font-semibold')
            ->columns([
                IconColumn::make('leido')->label('')->boolean()->trueIcon('heroicon-o-envelope-open')->falseIcon('heroicon-s-envelope')
                    ->trueColor('gray')->falseColor('primary')->width('1%'),
                TextColumn::make('de')->label('De / Para')
                    ->state(fn (Correo $record) => $record->origen === 'enviados' ? 'Para: '.$record->para : ($record->de_nombre ?: $record->de))
                    ->searchable(['de', 'de_nombre', 'para'])->limit(40),
                TextColumn::make('asunto')->searchable(['asunto', 'texto'])->limit(70)->placeholder('(sin asunto)')
                    ->description(fn (Correo $record) => mb_substr(preg_replace('/\s+/', ' ', trim($record->texto)), 0, 100)),
                IconColumn::make('adjuntos_count')->label('')->icon(fn ($state) => $state ? 'heroicon-o-paper-clip' : null)->width('1%'),
                TextColumn::make('fecha')->dateTime('d-m-Y H:i', config('furbytes.zona'))->sortable(),
            ])
            ->recordUrl(fn (Correo $record) => Pages\VerCorreo::getUrl(['record' => $record]))
            ->toolbarActions([
                BulkAction::make('leidos')->label('Marcar como leídos')->icon('heroicon-o-envelope-open')
                    ->action(fn (Collection $records) => Correo::whereKey($records->modelKeys())->update(['leido' => 1]))->deselectRecordsAfterCompletion(),
                BulkAction::make('papelera')->label('A la papelera / borrar')->icon('heroicon-o-trash')->color('danger')->requiresConfirmation()
                    ->modalDescription('Los que ya están en la papelera se borran para siempre.')
                    ->action(fn (Collection $records) => $records->each(fn (Correo $c) => Webmail::borrar($c)))->deselectRecordsAfterCompletion(),
            ])
            ->emptyStateHeading('No hay correos aquí');
    }

    public static function getPages(): array
    {
        return [
            'index' => Pages\ListCorreos::route('/'),
            'view' => Pages\VerCorreo::route('/{record}'),
        ];
    }
}

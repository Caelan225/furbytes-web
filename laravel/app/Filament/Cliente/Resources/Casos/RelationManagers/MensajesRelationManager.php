<?php

namespace App\Filament\Cliente\Resources\Casos\RelationManagers;

use App\Models\CasoMensaje;
use App\Support\Casos;
use Filament\Actions\Action;
use Filament\Forms\Components\Textarea;
use Filament\Notifications\Notification;
use Filament\Resources\RelationManagers\RelationManager;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;

// Conversación con furbytes (solo el canal "cliente").
class MensajesRelationManager extends RelationManager
{
    protected static string $relationship = 'mensajes';
    protected static ?string $title = 'Mensajes con furbytes';

    public function isReadOnly(): bool
    {
        return false;
    }

    public function table(Table $table): Table
    {
        return $table->defaultSort('id')->paginated(false)
            ->modifyQueryUsing(fn ($query) => $query->where('canal', 'cliente')->with('autor'))
            ->columns([
                TextColumn::make('autor_id')->label('De')->formatStateUsing(fn ($state, CasoMensaje $record) => $record->autor_id === auth()->id() ? 'Tú' : Casos::autorVisible($record->autor))->weight('bold'),
                TextColumn::make('texto')->wrap()->formatStateUsing(fn ($state) => nl2br(e($state)))->html(),
                TextColumn::make('creado_en')->label('Cuándo')->dateTime('d-m-Y H:i', config('furbytes.zona')),
            ])
            ->emptyStateHeading('Sin mensajes')
            ->headerActions([
                Action::make('escribir')->label('Escribir')->icon('heroicon-o-chat-bubble-left')
                    ->visible(fn () => ! in_array($this->getOwnerRecord()->estado, ['cerrado', 'cancelado', 'rechazado'], true))
                    ->schema([Textarea::make('texto')->label('Mensaje')->required()->maxLength(3000)->rows(5)])
                    ->action(function (array $data) {
                        Casos::mensaje($this->getOwnerRecord(), auth()->user(), 'cliente', $data['texto']);
                        Notification::make()->success()->title('Mensaje enviado')->send();
                    }),
            ]);
    }
}

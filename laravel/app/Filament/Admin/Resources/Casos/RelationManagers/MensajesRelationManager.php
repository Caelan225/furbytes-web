<?php

namespace App\Filament\Admin\Resources\Casos\RelationManagers;

use App\Models\CasoMensaje;
use App\Support\Casos;
use Filament\Actions\Action;
use Filament\Forms\Components\Textarea;
use Filament\Notifications\Notification;
use Filament\Resources\RelationManagers\RelationManager;
use Filament\Schemas\Components\Tabs\Tab;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;

// Dos canales: con el cliente y con el dev. Ninguno de los dos ve el otro.
class MensajesRelationManager extends RelationManager
{
    protected static string $relationship = 'mensajes';
    protected static ?string $title = 'Mensajes';

    public function isReadOnly(): bool
    {
        return false;
    }

    public function getTabs(): array
    {
        return [
            'cliente' => Tab::make('Con el cliente')->modifyQueryUsing(fn ($query) => $query->where('canal', 'cliente')),
            'dev' => Tab::make('Con el dev')->modifyQueryUsing(fn ($query) => $query->where('canal', 'dev')),
        ];
    }

    public function table(Table $table): Table
    {
        return $table->defaultSort('id')->paginated(false)->modifyQueryUsing(fn ($query) => $query->with('autor.dev'))
            ->columns([
                TextColumn::make('autor_id')->label('De')->formatStateUsing(fn ($state, CasoMensaje $m) => Casos::autorVisible($m->autor))->weight('bold'),
                TextColumn::make('texto')->wrap()->formatStateUsing(fn ($state) => nl2br(e($state)))->html(),
                TextColumn::make('creado_en')->label('Cuándo')->dateTime('d-m-Y H:i', config('furbytes.zona')),
            ])
            ->emptyStateHeading('Sin mensajes')
            ->headerActions([
                Action::make('escribir')->label(fn () => $this->activeTab === 'dev' ? 'Escribir al dev' : 'Escribir al cliente')->icon('heroicon-o-chat-bubble-left')
                    ->visible(fn () => $this->activeTab !== 'dev' || $this->getOwnerRecord()->asignado_a)
                    ->schema([Textarea::make('texto')->label('Mensaje')->required()->maxLength(3000)->rows(5)])
                    ->action(function (array $data) {
                        Casos::mensaje($this->getOwnerRecord(), auth()->user(), $this->activeTab === 'dev' ? 'dev' : 'cliente', $data['texto']);
                        Notification::make()->success()->title('Mensaje enviado')->send();
                    }),
            ]);
    }
}

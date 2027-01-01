<?php

namespace App\Filament\Dev\Resources\Casos\Pages;

use App\Filament\Dev\Resources\Casos\CasoResource;
use App\Support\Casos;
use Filament\Actions\Action;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Notifications\Notification;
use Filament\Resources\Pages\ViewRecord;

class VerCaso extends ViewRecord
{
    protected static string $resource = CasoResource::class;

    public function getTitle(): string
    {
        return "Caso #{$this->record->id}: {$this->record->titulo}";
    }

    protected function getHeaderActions(): array
    {
        return [
            Action::make('entregar')->label('Enviar entrega')->icon('heroicon-o-paper-airplane')->color('success')
                ->visible(fn () => $this->record->estado === 'en_desarrollo')
                ->modalDescription('furbytes la revisa antes de que llegue al cliente.')
                ->schema([
                    Textarea::make('nota')->label('¿Qué entregas?')->required()->maxLength(3000)->rows(5),
                    TextInput::make('enlace')->label('Enlace (repositorio, demo, archivo)')->url()->maxLength(500),
                ])
                ->action(function (array $data) {
                    Casos::enviarEntrega($this->record, auth()->user(), $data['nota'], $data['enlace'] ?? '');
                    $this->record->refresh();
                    Notification::make()->success()->title('Entrega enviada para revisión')->send();
                }),
        ];
    }
}

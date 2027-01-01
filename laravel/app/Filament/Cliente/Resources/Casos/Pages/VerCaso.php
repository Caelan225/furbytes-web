<?php

namespace App\Filament\Cliente\Resources\Casos\Pages;

use App\Filament\Cliente\Resources\Casos\CasoResource;
use App\Support\Casos;
use Filament\Actions\Action;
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
            Action::make('aceptar')->label('Aceptar cotización')->icon('heroicon-o-check')->color('success')->requiresConfirmation()
                ->visible(fn () => $this->record->estado === 'cotizado')
                ->action(function () {
                    Casos::responderCotizacion($this->record, auth()->user(), true);
                    $this->record->refresh();
                    Notification::make()->success()->title('¡Gracias! Empezamos a trabajar en tu caso.')->send();
                }),
            Action::make('rechazar')->label('Rechazar')->icon('heroicon-o-x-mark')->color('danger')->requiresConfirmation()
                ->visible(fn () => $this->record->estado === 'cotizado')
                ->action(function () {
                    Casos::responderCotizacion($this->record, auth()->user(), false);
                    $this->record->refresh();
                    Notification::make()->success()->title('Cotización rechazada')->send();
                }),
            Action::make('cancelar')->label('Cancelar caso')->icon('heroicon-o-trash')->color('gray')->requiresConfirmation()
                ->visible(fn () => in_array($this->record->estado, ['recibido', 'evaluacion'], true))
                ->action(function () {
                    Casos::cancelarPorCliente($this->record, auth()->user());
                    $this->record->refresh();
                    Notification::make()->success()->title('Caso cancelado')->send();
                }),
        ];
    }
}

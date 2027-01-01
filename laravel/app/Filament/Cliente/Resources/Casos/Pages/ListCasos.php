<?php

namespace App\Filament\Cliente\Resources\Casos\Pages;

use App\Filament\Cliente\Resources\Casos\CasoResource;
use App\Support\Casos;
use App\Support\Modulos;
use Filament\Actions\CreateAction;
use Filament\Resources\Pages\ListRecords;

class ListCasos extends ListRecords
{
    protected static string $resource = CasoResource::class;

    protected function getHeaderActions(): array
    {
        return [CreateAction::make()->label('Nuevo caso')->visible(fn () => Modulos::activo('casos'))
            ->using(fn (array $data) => Casos::crear(auth()->user(), $data))
            ->successNotificationTitle('Recibimos tu caso. Te avisaremos por correo cuando lo revisemos.')
            ->successRedirectUrl(fn ($record) => CasoResource::getUrl('view', ['record' => $record]))];
    }

    public function getSubheading(): ?string
    {
        return Modulos::activo('casos') ? null : 'Por ahora no estamos recibiendo casos nuevos. Escríbenos por correo.';
    }
}

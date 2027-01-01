<?php

namespace App\Filament\Admin\Resources\Servicios\Pages;

use App\Filament\Admin\Resources\Servicios\ServicioResource;
use Filament\Resources\Pages\ManageRecords;

class ManageServicios extends ManageRecords
{
    protected static string $resource = ServicioResource::class;

    protected function getHeaderActions(): array
    {
        return [\Filament\Actions\CreateAction::make()->label('Nuevo servicio')];
    }
}

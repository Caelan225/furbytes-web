<?php

namespace App\Filament\Admin\Resources\Actividad\Pages;

use App\Filament\Admin\Resources\Actividad\ActividadResource;
use Filament\Resources\Pages\ManageRecords;

class ManageActividad extends ManageRecords
{
    protected static string $resource = ActividadResource::class;

    protected function getHeaderActions(): array
    {
        return [];
    }
}

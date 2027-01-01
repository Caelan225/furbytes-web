<?php

namespace App\Filament\Admin\Resources\PagosDev\Pages;

use App\Filament\Admin\Resources\PagosDev\PagoDevResource;
use Filament\Resources\Pages\ManageRecords;

class ManagePagosDev extends ManageRecords
{
    protected static string $resource = PagoDevResource::class;

    protected function getHeaderActions(): array
    {
        return [];
    }
}

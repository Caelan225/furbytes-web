<?php

namespace App\Filament\Admin\Resources\Pasos\Pages;

use App\Filament\Admin\Resources\Pasos\PasoResource;
use Filament\Actions\CreateAction;
use Filament\Resources\Pages\ManageRecords;

class ManagePasos extends ManageRecords
{
    protected static string $resource = PasoResource::class;

    protected function getHeaderActions(): array
    {
        return [CreateAction::make()];
    }
}

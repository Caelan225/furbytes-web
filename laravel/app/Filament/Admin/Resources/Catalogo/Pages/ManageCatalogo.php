<?php

namespace App\Filament\Admin\Resources\Catalogo\Pages;

use App\Filament\Admin\Resources\Catalogo\CatalogoResource;
use Filament\Actions\CreateAction;
use Filament\Resources\Pages\ManageRecords;

class ManageCatalogo extends ManageRecords
{
    protected static string $resource = CatalogoResource::class;

    protected function getHeaderActions(): array
    {
        return [CreateAction::make()];
    }
}

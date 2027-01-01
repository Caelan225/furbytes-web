<?php

namespace App\Filament\Admin\Resources\Ofertas\Pages;

use App\Filament\Admin\Resources\Ofertas\OfertaResource;
use Filament\Actions\CreateAction;
use Filament\Resources\Pages\ManageRecords;

class ManageOfertas extends ManageRecords
{
    protected static string $resource = OfertaResource::class;

    protected function getHeaderActions(): array
    {
        return [CreateAction::make()];
    }
}

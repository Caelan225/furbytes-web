<?php

namespace App\Filament\Admin\Resources\Facturas\Pages;

use App\Filament\Admin\Resources\Facturas\FacturaResource;
use Filament\Actions\CreateAction;
use Filament\Resources\Pages\ListRecords;

class ListFacturas extends ListRecords
{
    protected static string $resource = FacturaResource::class;

    protected function getHeaderActions(): array
    {
        return [CreateAction::make()->label('Nueva factura')];
    }
}

<?php

namespace App\Filament\Cliente\Resources\Facturas\Pages;

use App\Filament\Cliente\Resources\Facturas\FacturaResource;
use Filament\Resources\Pages\ManageRecords;

class ManageFacturas extends ManageRecords
{
    protected static string $resource = FacturaResource::class;
}

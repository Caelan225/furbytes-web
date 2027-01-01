<?php

namespace App\Filament\Admin\Resources\Casos\Pages;

use App\Filament\Admin\Resources\Casos\CasoResource;
use Filament\Resources\Pages\ListRecords;
use Filament\Schemas\Components\Tabs\Tab;

class ListCasos extends ListRecords
{
    protected static string $resource = CasoResource::class;

    public function getTabs(): array
    {
        return [
            'abiertos' => Tab::make('Abiertos')->modifyQueryUsing(fn ($query) => $query->whereNotIn('estado', \App\Support\Casos::FINALES)),
            'todos' => Tab::make('Todos'),
        ];
    }
}

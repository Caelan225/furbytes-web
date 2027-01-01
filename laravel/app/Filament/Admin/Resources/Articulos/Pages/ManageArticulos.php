<?php

namespace App\Filament\Admin\Resources\Articulos\Pages;

use App\Filament\Admin\Resources\Articulos\ArticuloResource;
use Filament\Actions\CreateAction;
use Filament\Resources\Pages\ManageRecords;

class ManageArticulos extends ManageRecords
{
    protected static string $resource = ArticuloResource::class;

    protected function getHeaderActions(): array
    {
        return [CreateAction::make()->mutateDataUsing(fn (array $data): array => [...$data, 'autor_id' => auth()->id()])];
    }
}

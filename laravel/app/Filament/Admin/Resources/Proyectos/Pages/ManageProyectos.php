<?php

namespace App\Filament\Admin\Resources\Proyectos\Pages;

use App\Filament\Admin\Resources\Proyectos\ProyectoResource;
use Filament\Actions\CreateAction;
use Filament\Resources\Pages\ManageRecords;

class ManageProyectos extends ManageRecords
{
    protected static string $resource = ProyectoResource::class;

    protected function getHeaderActions(): array
    {
        return [CreateAction::make()];
    }
}

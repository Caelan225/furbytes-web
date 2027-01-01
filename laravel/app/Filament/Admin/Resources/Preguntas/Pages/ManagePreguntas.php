<?php

namespace App\Filament\Admin\Resources\Preguntas\Pages;

use App\Filament\Admin\Resources\Preguntas\PreguntaResource;
use Filament\Actions\CreateAction;
use Filament\Resources\Pages\ManageRecords;

class ManagePreguntas extends ManageRecords
{
    protected static string $resource = PreguntaResource::class;

    protected function getHeaderActions(): array
    {
        return [CreateAction::make()];
    }
}

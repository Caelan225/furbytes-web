<?php

namespace App\Filament\Admin\Resources\Casos\Pages;

use App\Filament\Admin\Resources\Casos\CasoResource;
use App\Support\Casos;
use Filament\Resources\Pages\EditRecord;
use Illuminate\Database\Eloquent\Model;

class EditCaso extends EditRecord
{
    protected static string $resource = CasoResource::class;

    protected function handleRecordUpdate(Model $record, array $data): Model
    {
        $estado = $data['estado'];
        unset($data['estado']);
        $data['enlaces'] = Casos::urlsVarias($data['enlaces'] ?? '');
        $record->update($data);
        Casos::cambiarEstado($record, auth()->user(), $estado);

        return $record;
    }

    protected function getRedirectUrl(): string
    {
        return CasoResource::getUrl('view', ['record' => $this->record]);
    }
}

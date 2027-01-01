<?php

namespace App\Filament\Admin\Resources\Devs\Pages;

use App\Filament\Admin\Resources\Devs\DevResource;
use Filament\Resources\Pages\ManageRecords;
use Filament\Schemas\Components\Tabs\Tab;

class ManageDevs extends ManageRecords
{
    protected static string $resource = DevResource::class;

    public function getTabs(): array
    {
        return ['todos' => Tab::make('Todos'),
            'postulando' => Tab::make('Postulaciones')->modifyQueryUsing(fn ($query) => $query->where('estado', 'postulando'))
                ->badge(fn () => \App\Models\Dev::where('estado', 'postulando')->count() ?: null),
            'aprobado' => Tab::make('Aprobados')->modifyQueryUsing(fn ($query) => $query->where('estado', 'aprobado'))];
    }
}

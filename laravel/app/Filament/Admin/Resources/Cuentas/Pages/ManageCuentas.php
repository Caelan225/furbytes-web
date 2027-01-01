<?php

namespace App\Filament\Admin\Resources\Cuentas\Pages;

use App\Filament\Admin\Resources\Cuentas\CuentaResource;
use App\Models\Usuario;
use App\Support\Cuentas;
use Filament\Actions\CreateAction;
use Filament\Resources\Pages\ManageRecords;
use Filament\Schemas\Components\Tabs\Tab;

class ManageCuentas extends ManageRecords
{
    protected static string $resource = CuentaResource::class;

    protected function getHeaderActions(): array
    {
        return [CreateAction::make()->label('Nueva cuenta')->using(fn (array $data) => Cuentas::crear(auth()->user(), $data))];
    }

    public function getTabs(): array
    {
        $tab = fn (string $rol, string $titulo) => Tab::make($titulo)->modifyQueryUsing(fn ($query) => $query->where(fn ($w) => $w->where('rol', $rol)
            ->orWhereHas('rolesExtra', fn ($r) => $r->where('rol', $rol))
            ->when($rol === 'dev', fn ($w) => $w->orWhereHas('dev'))));

        return ['todas' => Tab::make('Todas'), 'admin' => $tab('admin', 'Admins'), 'cliente' => $tab('cliente', 'Clientes'),
            'dev' => $tab('dev', 'Devs'), 'tutor' => $tab('tutor', 'Tutores')];
    }
}

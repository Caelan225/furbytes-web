<?php

namespace App\Providers\Filament;

use Filament\Panel;

class DevPanelProvider extends PanelBase
{
    protected function id(): string
    {
        return 'dev';
    }

    protected function configurar(Panel $panel): Panel
    {
        return $panel->registration(\App\Filament\Auth\Postular::class)->emailVerification();
    }

}

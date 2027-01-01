<?php

namespace App\Providers\Filament;

use Filament\Panel;

class ClientePanelProvider extends PanelBase
{
    protected function id(): string
    {
        return 'cliente';
    }

    protected function configurar(Panel $panel): Panel
    {
        return $panel
            ->registration(config("furbytes.registro_abierto") ? \App\Filament\Auth\Registro::class : false)
            ->emailVerification();
    }
}

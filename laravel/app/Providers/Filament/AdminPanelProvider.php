<?php

namespace App\Providers\Filament;

use Filament\Panel;

class AdminPanelProvider extends PanelBase
{
    protected function id(): string
    {
        return 'admin';
    }

    protected function configurar(Panel $panel): Panel
    {
        return $panel->default()->navigationGroups(['Portal', 'Casos', 'Facturación', 'Sitio web', 'Configuración']);
    }
}

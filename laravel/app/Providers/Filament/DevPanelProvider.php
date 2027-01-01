<?php

namespace App\Providers\Filament;

use Filament\Panel;

class DevPanelProvider extends PanelBase
{
    protected function id(): string
    {
        return 'dev';
    }

}

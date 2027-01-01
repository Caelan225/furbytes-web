<?php

namespace App\Providers\Filament;

use Filament\Panel;

class TutorPanelProvider extends PanelBase
{
    protected function id(): string
    {
        return 'tutor';
    }

}

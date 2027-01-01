<?php

namespace App\Filament\Admin\Pages;

use App\Models\Actividad;
use App\Support\Modulos as M;
use Filament\Actions\Action;
use Filament\Forms\Components\Toggle;
use Filament\Notifications\Notification;
use Filament\Pages\Page;
use Filament\Schemas\Schema;

// Funciones activables del portal (registro, casos, postulaciones, correos @furbytes.xyz, menores).
class Modulos extends Page
{
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-adjustments-horizontal';
    protected static string|\UnitEnum|null $navigationGroup = 'Configuración';
    protected static ?int $navigationSort = 10;
    protected static ?string $title = 'Módulos';
    protected string $view = 'filament.formulario';

    public ?array $data = [];

    public function mount(): void
    {
        $this->form->fill(collect(M::lista())->mapWithKeys(fn ($m, $clave) => [$clave => M::activo($clave)])->all());
    }

    public function form(Schema $schema): Schema
    {
        return $schema->statePath('data')->components(
            collect(M::lista())->map(fn ($m, $clave) => Toggle::make($clave)->label($m['nombre'])
                ->helperText($m['descripcion'].(isset($m['aviso']) ? ' '.$m['aviso'] : '')))->values()->all()
        );
    }

    protected function getFormActions(): array
    {
        return [Action::make('guardar')->label('Guardar')->submit('guardar')];
    }

    public function guardar(): void
    {
        foreach ($this->form->getState() as $clave => $activo) {
            if (M::activo($clave) !== (bool) $activo) {
                M::fijar($clave, (bool) $activo);
                Actividad::registrar(auth()->id(), 'modulo', 'modulo', null, "$clave: ".($activo ? 'activado' : 'desactivado'));
            }
        }
        Notification::make()->success()->title('Módulos guardados')->send();
    }
}

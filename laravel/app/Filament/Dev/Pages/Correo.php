<?php

namespace App\Filament\Dev\Pages;

use App\Support\Casos;
use App\Support\Devs;
use App\Support\Modulos;
use Filament\Actions\Action;
use Filament\Forms\Components\Placeholder;
use Filament\Forms\Components\TextInput;
use Filament\Notifications\Notification;
use Filament\Pages\Page;
use Filament\Schemas\Schema;

// Pedir una dirección alias@furbytes.xyz (un admin la activa).
class Correo extends Page
{
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-at-symbol';
    protected static ?int $navigationSort = 30;
    protected static ?string $title = 'Correo furbytes';
    protected string $view = 'filament.formulario';

    public ?array $data = [];

    public static function canAccess(): bool
    {
        return Devs::ficha() !== null;
    }

    public function mount(): void
    {
        $d = Devs::ficha();
        $this->form->fill(['alias' => $d->correo_alias ?? mb_strtolower($d->alias)]);
    }

    public function form(Schema $schema): Schema
    {
        $d = Devs::ficha();

        return $schema->statePath('data')->components([
            Placeholder::make('estado')->label('Estado')->content(fn () => Casos::ESTADOS_CORREO[$d->correo_estado]
                .($d->correo_alias ? ' · '.$d->correo_alias.'@'.Casos::DOMINIO : '')),
            TextInput::make('alias')->label('Dirección que quieres')->suffix('@'.Casos::DOMINIO)->required()->maxLength(32)
                ->disabled(fn () => $d->correo_estado === 'activo' || ! Modulos::activo('correos_dev'))
                ->helperText(Modulos::activo('correos_dev') ? 'Letras, números, puntos o guiones.' : 'Las solicitudes están cerradas por ahora.'),
        ]);
    }

    protected function getFormActions(): array
    {
        return [Action::make('guardar')->label('Pedir dirección')->submit('guardar')
            ->visible(fn () => Modulos::activo('correos_dev') && Devs::ficha()->correo_estado !== 'activo')];
    }

    public function guardar(): void
    {
        Devs::pedirCorreo(auth()->user(), $this->form->getState()['alias']);
        Notification::make()->success()->title('Solicitud enviada. Te avisaremos cuando esté activa.')->send();
    }
}

<?php

namespace App\Filament\Auth;

use App\Models\Dev;
use App\Support\Casos;
use Filament\Auth\Pages\EditProfile;
use Filament\Facades\Filament;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Schemas\Components\Section;
use Filament\Schemas\Schema;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

// Perfil propio. El correo y el rol solo los cambia un admin. En el panel de dev se edita además la ficha pública.
class Perfil extends EditProfile
{
    private function esDev(): bool
    {
        return Filament::getCurrentPanel()?->getId() === 'dev' && Dev::find($this->getUser()->getKey());
    }

    protected function mutateFormDataBeforeFill(array $data): array
    {
        if ($this->esDev()) {
            $data += Dev::find($this->getUser()->getKey())->only(['habilidades', 'bio', 'portafolio', 'github', 'disponibilidad']);
        }

        return $data;
    }

    public function form(Schema $schema): Schema
    {
        $panel = Filament::getCurrentPanel()?->getId();

        return $schema->components([
            Section::make('Tus datos')->schema([
                TextInput::make('nombre')->required()->maxLength(120),
                TextInput::make('email')->label('Correo')->disabled()->dehydrated(false)->helperText('Para cambiarlo, escríbenos.'),
                ...($panel === 'cliente' || $panel === 'admin' ? [
                    TextInput::make('empresa')->maxLength(120),
                    TextInput::make('rut')->label('RUT')->maxLength(20),
                    TextInput::make('direccion')->label('Dirección')->maxLength(300),
                ] : []),
                TextInput::make('telefono')->label('Teléfono')->tel()->maxLength(40),
            ]),
            Section::make('Tu perfil de dev')->visible(fn () => $this->esDev())->schema([
                Textarea::make('habilidades')->required()->maxLength(1000),
                Textarea::make('bio')->label('Sobre ti')->maxLength(2000),
                TextInput::make('portafolio')->url()->maxLength(300),
                TextInput::make('github')->label('GitHub')->url()->maxLength(300),
                TextInput::make('disponibilidad')->maxLength(200),
            ]),
            Section::make('Contraseña')->description('Déjalo vacío para no cambiarla.')->schema([
                $this->getPasswordFormComponent()->minLength(10)->maxLength(200),
                $this->getPasswordConfirmationFormComponent(),
                $this->getCurrentPasswordFormComponent(),
            ]),
        ]);
    }

    protected function handleRecordUpdate(Model $record, array $data): Model
    {
        $ficha = collect($data)->only(['habilidades', 'bio', 'portafolio', 'github', 'disponibilidad'])->all();
        $data = collect($data)->except(array_keys($ficha))->only(['nombre', 'empresa', 'rut', 'direccion', 'telefono', 'password'])->all();

        return DB::transaction(function () use ($record, $data, $ficha) {
            $record = parent::handleRecordUpdate($record, $data);
            if ($ficha && $this->esDev()) {
                Dev::find($record->getKey())->update($ficha);
            }

            return $record;
        });
    }
}

<?php

namespace App\Filament\Auth;

use Filament\Auth\Pages\Register;
use Filament\Forms\Components\TextInput;
use Filament\Schemas\Schema;
use SensitiveParameter;

// Registro público de clientes (REGISTRO_ABIERTO=0 lo desactiva). La cuenta queda sin verificar hasta
// abrir el enlace del correo.
class Registro extends Register
{
    public function mount(): void
    {
        abort_unless(\App\Support\Modulos::activo('registro'), 404);
        parent::mount();
    }

    public function form(Schema $schema): Schema
    {
        return $schema->components([
            $this->getNameFormComponent()->label('Nombre'),
            TextInput::make('empresa')->label('Empresa (opcional)')->maxLength(200),
            $this->getEmailFormComponent(),
            $this->getPasswordFormComponent(),
            $this->getPasswordConfirmationFormComponent(),
        ]);
    }

    protected function mutateFormDataBeforeRegister(#[SensitiveParameter] array $data): array
    {
        $data['email'] = mb_strtolower(trim($data['email']));
        $data['empresa'] = trim((string) ($data['empresa'] ?? ''));

        return [...$data, 'rol' => 'cliente', 'verificado' => false, 'activo' => true];
    }
}

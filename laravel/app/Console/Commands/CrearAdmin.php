<?php

namespace App\Console\Commands;

use App\Models\Usuario;
use App\Support\Cuentas;
use Illuminate\Console\Command;

// Crea un admin o cambia la contraseña de un admin existente. Nunca convierte a un cliente en admin.
class CrearAdmin extends Command
{
    protected $signature = 'furbytes:crear-admin {email} {--nombre=Administrador}';
    protected $description = 'Crea un admin o le cambia la contraseña (la pide por consola)';

    public function handle(): int
    {
        $email = mb_strtolower(trim($this->argument('email')));
        $clave = (string) $this->secret('Contraseña (mínimo 10 caracteres)');
        if (mb_strlen($clave) < 10) {
            $this->error('La contraseña debe tener al menos 10 caracteres.');

            return self::FAILURE;
        }
        $u = Usuario::where('email', $email)->first();
        if ($u && ! $u->esAdmin()) {
            $this->error('Ese correo es una cuenta que no es de admin: no se convierte.');

            return self::FAILURE;
        }
        if ($u) {
            $u->update(['password' => $clave, 'activo' => true]);
            Cuentas::borrarSesiones($u);
            $this->info('Contraseña actualizada.');
        } else {
            Usuario::create(['email' => $email, 'nombre' => $this->option('nombre'), 'rol' => 'admin', 'password' => $clave, 'verificado' => 1, 'activo' => true]);
            $this->info('Admin creado.');
        }

        return self::SUCCESS;
    }
}

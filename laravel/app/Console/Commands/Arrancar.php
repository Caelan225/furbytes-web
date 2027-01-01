<?php

namespace App\Console\Commands;

use App\Models\Usuario;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

// Arranque del contenedor: migraciones, importación única desde la base Node (si la de Laravel está vacía),
// contenido inicial del sitio y, si no hay ningún admin, el de ADMIN_EMAIL/ADMIN_PASSWORD.
// Se puede ejecutar en cada arranque: cada paso es idempotente. La base Node solo se lee (queda como respaldo).
class Arrancar extends Command
{
    protected $signature = 'furbytes:arrancar';
    protected $description = 'Prepara la base de datos al arrancar el contenedor';

    public function handle(): int
    {
        $this->call('migrate', ['--force' => true]);
        if ($this->call('furbytes:importar', ['--si-vacia' => true]) !== self::SUCCESS) {
            // Una importación a medias no debe dejar arrancar la app sobre una base incompleta.
            $this->error('La importación desde la base Node falló: la app no arranca para no perder datos.');

            return self::FAILURE;
        }
        $this->call('db:seed', ['--force' => true]);
        $this->adminInicial();

        return self::SUCCESS;
    }

    // ADMIN_EMAIL/ADMIN_PASSWORD solo se aplican si no hay ningún admin (como en la app Node).
    private function adminInicial(): void
    {
        $email = mb_strtolower(trim((string) config('furbytes.admin_email')));
        $clave = (string) config('furbytes.admin_password');
        if ($email === '' || $clave === '' || Usuario::where('rol', 'admin')->exists()) {
            return;
        }
        if (Usuario::where('email', $email)->exists()) {
            $this->warn('ADMIN_EMAIL ya es otra cuenta: no se convierte en admin. Usa "php artisan furbytes:crear-admin".');

            return;
        }
        DB::transaction(fn () => Usuario::create(['email' => $email, 'nombre' => 'Administrador', 'rol' => 'admin', 'password' => $clave, 'verificado' => 1, 'activo' => true]));
        $this->info("Admin inicial creado: $email");
    }
}

<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

// Importa la base SQLite de la app Node (esquema v7) a la de Laravel: copia 1:1 de las tablas, con los
// mismos IDs. Las sesiones y los enlaces de un solo uso no se copian (todos vuelven a iniciar sesión;
// las invitaciones sin usar se reenvían desde el panel). Las contraseñas scrypt se conservan y se
// convierten a bcrypt en el primer inicio de sesión (App\Seguridad\HasherFurbytes).
class ImportarNode extends Command
{
    protected $signature = 'furbytes:importar {ruta? : Ruta de portal.db de la app Node}
        {--si-vacia : No hace nada (ni falla) si ya hay cuentas o no existe la base de origen; para el arranque del contenedor}';

    protected $description = 'Importa los datos de la app Node (cuentas, facturas, casos, correos...)';

    // Orden de copia (las referenciadas primero).
    const TABLAS = ['usuarios', 'usuario_roles', 'servicios', 'facturas', 'factura_lineas', 'pagos', 'catalogo', 'devs',
        'casos', 'caso_mensajes', 'caso_entregas', 'pagos_dev', 'actividad', 'ajustes', 'correos', 'correo_adjuntos', 'buzones'];

    public function handle(): int
    {
        $ruta = $this->argument('ruta') ?? config('furbytes.db_node');
        $siVacia = (bool) $this->option('si-vacia');

        if (! is_file($ruta)) {
            if ($siVacia) {
                return self::SUCCESS;
            }
            $this->error("No existe la base de origen: $ruta");

            return self::FAILURE;
        }
        if (DB::table('usuarios')->exists()) {
            if ($siVacia) {
                return self::SUCCESS;
            }
            $this->error('La base de Laravel ya tiene cuentas: la importación solo se hace sobre una base vacía.');

            return self::FAILURE;
        }

        $db = DB::connection();
        $db->statement('ATTACH DATABASE ? AS node', [$ruta]);
        try {
            $version = (int) $db->selectOne('PRAGMA node.user_version')->user_version;
            if ($version !== 7) {
                $this->error("La base de origen tiene el esquema v$version; se esperaba v7.");

                return self::FAILURE;
            }

            $db->statement('PRAGMA foreign_keys = OFF');
            $resumen = [];
            $db->transaction(function () use ($db, &$resumen) {
                // El catálogo de una base nueva podría traer filas: se reemplaza por el de producción.
                $db->table('catalogo')->delete();
                foreach (self::TABLAS as $tabla) {
                    $destino = array_column($db->select("PRAGMA main.table_info($tabla)"), 'name');
                    $origen = array_column($db->select("PRAGMA node.table_info($tabla)"), 'name');
                    $cols = implode(', ', array_map(fn ($c) => "\"$c\"", array_values(array_intersect($origen, $destino))));
                    $db->statement("INSERT INTO main.$tabla ($cols) SELECT $cols FROM node.$tabla");
                    $n = $db->table("node.$tabla")->count();
                    $m = $db->table("main.$tabla")->count();
                    if ($n !== $m) {
                        throw new \RuntimeException("$tabla: origen $n filas, destino $m.");
                    }
                    $resumen[] = [$tabla, $m];
                }
                $rotas = $db->select('PRAGMA main.foreign_key_check');
                if ($rotas) {
                    throw new \RuntimeException('Claves foráneas rotas tras importar: '.json_encode(array_slice($rotas, 0, 5)));
                }
            });
            $db->statement('PRAGMA foreign_keys = ON');

            $this->table(['Tabla', 'Filas'], $resumen);
            $sinClave = $db->table('usuarios')->whereNull('clave_hash')->count();
            if ($sinClave) {
                $this->warn("$sinClave cuenta(s) aún sin contraseña (invitación pendiente): reenvía la invitación desde el panel.");
            }
            $this->info('Importación completa.');

            return self::SUCCESS;
        } finally {
            $db->statement('DETACH DATABASE node');
        }
    }
}

<?php

use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;

pest()->extend(Tests\TestCase::class)->use(RefreshDatabase::class)->in('Feature', 'Unit');

// Crea una cuenta lista para entrar (con clave y correo confirmado).
function cuenta(string $rol = 'cliente', array $datos = []): Usuario
{
    static $n = 0;
    $n++;
    $u = new Usuario($datos + ['email' => "$rol$n@prueba.test", 'nombre' => ucfirst($rol)." $n", 'rol' => $rol, 'activo' => true, 'verificado' => 1]);
    $u->password = 'clave-de-prueba-123';
    $u->save();

    return $u->fresh();
}

function admin(array $datos = []): Usuario
{
    return cuenta('admin', $datos);
}

function dev(array $ficha = [], array $datos = []): Usuario
{
    $u = cuenta('dev', $datos);
    \App\Models\Dev::create($ficha + ['usuario_id' => $u->id, 'alias' => 'dev'.$u->id, 'fecha_nacimiento' => '1995-05-05', 'estado' => 'aprobado', 'habilidades' => 'PHP']);

    return $u->fresh();
}

// Caso con la cotización ya aceptada, listo para asignar.
function casoAceptado(Usuario $cliente, int $precio = 10000000): \App\Models\Caso
{
    return \App\Models\Caso::create(['cliente_id' => $cliente->id, 'titulo' => 'Tienda online', 'descripcion' => 'Una tienda', 'estado' => 'aceptado', 'precio' => $precio, 'moneda' => 'CLP']);
}

// Cambia de cuenta dentro de un mismo test (AuthenticateSession invalida la sesión de la cuenta anterior).
function como(Usuario $u): \Tests\TestCase
{
    test()->flushSession();
    auth()->forgetGuards();

    return test()->actingAs($u);
}

<?php

namespace Database\Seeders;

use App\Models\{Habilidad, Oferta, Paso, Pregunta, Proyecto};
use Illuminate\Database\Seeder;

// Contenido inicial del sitio (el que tenía la web estática). Cada bloque solo se siembra si su tabla
// está vacía, así que se puede ejecutar en cada arranque sin pisar lo editado en el panel.
class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $this->sembrar(Oferta::class, [
            ['icono' => 'web', 'titulo' => 'Desarrollo web y plataformas a medida', 'descripcion' => 'Webs, tiendas, paneles de gestión y plataformas completas hechas para tu negocio: usuarios, pagos, reservas o lo que necesites, sin plantillas genéricas.'],
            ['icono' => 'backend', 'titulo' => 'Backend y APIs', 'descripcion' => 'Servidores, APIs REST, bases de datos, autenticación (cuentas propias, OAuth, Discord) y despliegue en tu infraestructura o en la nube.'],
            ['icono' => 'reversa', 'titulo' => 'Ingeniería inversa', 'descripcion' => 'Análisis de clientes y binarios, protocolos de red sin documentar, interoperabilidad y migración de sistemas heredados sin código fuente.'],
            ['icono' => 'herramientas', 'titulo' => 'Herramientas y automatización', 'descripcion' => 'Lanzadores, scripts, bots e integraciones que te ahorran trabajo repetitivo y conectan tus sistemas entre sí.'],
        ]);
        $this->sembrar(Habilidad::class, [
            ['area' => 'Backend', 'detalle' => 'Node.js · Python · C#', 'nivel' => 90],
            ['area' => 'Ingeniería inversa', 'detalle' => 'IL2CPP · red · binarios', 'nivel' => 85],
            ['area' => 'Bases de datos', 'detalle' => 'SQL · PostgreSQL · SQLite', 'nivel' => 80],
            ['area' => 'Frontend', 'detalle' => 'HTML · CSS · JavaScript', 'nivel' => 75],
            ['area' => 'Unity y scripting', 'detalle' => 'C# · Lua', 'nivel' => 70],
        ]);
        $this->sembrar(Proyecto::class, [
            ['slug' => 'servidor-privado-unity', 'titulo' => 'Servidor privado de un juego en Unity', 'resumen' => 'Proyecto de fin de carrera: reimplementación del lado servidor a partir del cliente, con login propio, Discord y lanzador.', 'etiquetas' => ['IL2CPP', 'Lua', 'C#', 'redes']],
            ['slug' => 'sistema-de-cuentas', 'titulo' => 'Sistema de cuentas y autenticación', 'resumen' => 'Registro, inicio de sesión y OAuth con Discord, integrado dentro de un cliente existente sin acceso a su código.', 'etiquetas' => ['Node.js', 'OAuth', 'SQL']],
            ['slug' => 'furbytes-xyz', 'titulo' => 'furbytes.xyz', 'resumen' => 'Esta web: portfolio, portal de clientes y devs, facturación y correo, con tema de terminal.', 'etiquetas' => ['Laravel', 'Filament', 'PHP']],
        ]);
        $this->sembrar(Paso::class, [
            ['etiqueta' => 'contacto', 'titulo' => 'Me cuentas la idea', 'descripcion' => 'Hablamos de lo que necesitas, plazos y presupuesto.'],
            ['etiqueta' => 'propuesta', 'titulo' => 'Plan y presupuesto', 'descripcion' => 'Alcance cerrado, entregas por fases y precio claro.'],
            ['etiqueta' => 'desarrollo', 'titulo' => 'Construcción', 'descripcion' => 'Avances frecuentes y `git` compartido si lo quieres.'],
            ['etiqueta' => 'entrega', 'titulo' => 'Entrega y soporte', 'descripcion' => 'Código documentado, despliegue y soporte tras la entrega.'],
        ]);
        $this->sembrar(Pregunta::class, [
            ['pregunta' => '¿Cómo calculas el presupuesto?', 'respuesta' => 'Según el alcance: tras una primera conversación te envío una propuesta con tareas, plazos y precio cerrado por fases. Para trabajos abiertos, también trabajo por horas.'],
            ['pregunta' => '¿Trabajas en remoto?', 'respuesta' => 'Sí, todo el trabajo es en remoto. Nos coordinamos por correo, Discord o videollamada, como te resulte más cómodo.'],
            ['pregunta' => '¿Haces ingeniería inversa de cualquier software?', 'respuesta' => 'Solo con fines legítimos: interoperabilidad, migración de sistemas propios, auditoría o investigación, y siempre sobre software que tengas derecho a analizar.'],
            ['pregunta' => '¿Qué recibo al terminar?', 'respuesta' => 'El código fuente completo, documentación para mantenerlo y ayuda con el despliegue. Tras la entrega hay un periodo de soporte para corregir errores.'],
            ['pregunta' => '¿Y si solo tengo una idea?', 'respuesta' => 'Perfecto. Te ayudo a concretarla, a decidir la tecnología y a priorizar lo que de verdad hace falta en una primera versión.'],
        ]);
    }

    private function sembrar(string $modelo, array $filas): void
    {
        if ($modelo::query()->exists()) {
            return;
        }
        foreach ($filas as $i => $fila) {
            $modelo::create([...$fila, 'orden' => ($i + 1) * 10]);
        }
    }
}

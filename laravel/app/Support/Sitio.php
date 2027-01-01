<?php

namespace App\Support;

use App\Models\Ajuste;
use Illuminate\Support\Facades\Cache;

// Textos sueltos del sitio público, editables desde "Textos del sitio" en el panel de admin.
// Se guardan en ajustes con la clave "sitio.<campo>"; si no se han editado, valen los de aquí.
class Sitio
{
    const DEFECTOS = [
        'aviso' => 'Disponible para **proyectos freelance** y colaboraciones · respuesta en menos de 48 h.',
        'estado' => 'disponible',
        'hero_etiqueta' => '● furry + bytes · desarrollador de software',
        'hero_titulo' => 'Código que funciona,',
        'hero_titulo_destacado' => 'y se entiende',
        'hero_texto' => 'Soy desarrollador de software especializado en **desarrollo web, plataformas a medida, backend e ingeniería inversa**. Construyo webs, plataformas, APIs y herramientas, y me meto donde otros no miran: protocolos sin documentar, binarios y sistemas heredados.',
        'hero_nota' => '# presupuesto sin compromiso · trabajo en remoto',
        'terminal' => "\$ whoami\n# desarrollador · backend · reverse engineering\n\$ cat stack.txt\n→ C# · Python · Node.js · Lua · SQL\n✓ webs y plataformas a medida\n✓ APIs, servidores y auth (OAuth / Discord)\n✓ Unity · IL2CPP · análisis de binarios\n# ¿proyecto en mente? → ./contacto",
        'servicios_titulo' => '¿Qué puedo hacer por ti?',
        'servicios_texto' => 'Desde una API limpia hasta entender cómo funciona por dentro un programa del que no tienes el código. Trabajo de forma documentada para que lo que entrego se pueda mantener.',
        'stack_titulo' => 'Stack y experiencia',
        'stack_texto' => 'Las tecnologías con las que trabajo a diario y el nivel con el que las manejo.',
        'proyectos_titulo' => 'Proyectos',
        'proyectos_texto' => 'Una selección de trabajos recientes.',
        'proceso_titulo' => 'Cómo trabajo',
        'proceso_texto' => 'Un proceso sencillo y transparente: siempre sabes en qué punto está tu proyecto.',
        'cta_titulo' => '¿Tienes un proyecto en mente?',
        'cta_texto' => 'Escríbeme con una descripción breve y te respondo con ideas y un presupuesto orientativo, sin compromiso.',
        'contacto_titulo' => 'Hablemos',
        'contacto_texto' => 'Cuéntame en pocas líneas qué necesitas, para cuándo y si tienes un presupuesto aproximado. Respondo en menos de 48 h.',
        'correo' => 'xnicolasvegacl@proton.me',
        'discord' => 'parzival_25',
        'github' => 'Caelan225',
        'gpg_huella' => '2899 7EE3 39FE 14FD 8ED8 1625 572C B6F6 81E7 F9E3',
        'blog_titulo' => 'Blog',
        'blog_texto' => 'Notas sobre desarrollo, backend e ingeniería inversa.',
        'catalogo_titulo' => 'Servicios y planes',
        'catalogo_texto' => 'Lo que puedo construir para tu negocio. Pide una cotización sin compromiso.',
        'pie' => '**furbytes.xyz** — un juego de palabras entre *furry* y *bytes*. Portfolio de desarrollo de software: webs y plataformas a medida, backend, ingeniería inversa y herramientas.',
        'meta_descripcion' => 'furbytes.xyz: desarrollo web, plataformas a medida, backend e ingeniería inversa. Disponible para proyectos freelance.',
    ];

    public static function todos(): array
    {
        return Cache::rememberForever('sitio.textos', function () {
            $guardados = Ajuste::where('clave', 'like', 'sitio.%')->pluck('valor', 'clave')
                ->mapWithKeys(fn ($v, $k) => [substr($k, 6) => $v])->all();

            return array_merge(self::DEFECTOS, array_intersect_key($guardados, self::DEFECTOS));
        });
    }

    public static function texto(string $campo): string
    {
        return self::todos()[$campo] ?? '';
    }

    public static function guardar(array $valores): void
    {
        foreach (array_intersect_key($valores, self::DEFECTOS) as $campo => $valor) {
            Ajuste::fijar("sitio.$campo", (string) $valor);
        }
        Cache::forget('sitio.textos');
    }

    // Markdown en línea (negritas, cursivas, enlaces) con el HTML escapado.
    public static function enLinea(string $campo): \Illuminate\Support\HtmlString
    {
        return Markdown::enLinea(self::texto($campo));
    }
}

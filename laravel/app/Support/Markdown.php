<?php

namespace App\Support;

use Illuminate\Support\HtmlString;
use Illuminate\Support\Str;

// Markdown del contenido editable (blog, proyectos). El HTML crudo se escapa y los enlaces
// "javascript:" se descartan: el contenido lo escribe un admin, pero se muestra a cualquiera.
class Markdown
{
    const OPCIONES = ['html_input' => 'escape', 'allow_unsafe_links' => false, 'max_nesting_level' => 20];

    public static function html(?string $texto): HtmlString
    {
        return new HtmlString(Str::markdown((string) $texto, self::OPCIONES));
    }

    public static function enLinea(?string $texto): HtmlString
    {
        return new HtmlString(Str::inlineMarkdown((string) $texto, self::OPCIONES));
    }
}

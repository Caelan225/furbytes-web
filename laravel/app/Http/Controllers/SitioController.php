<?php

namespace App\Http\Controllers;

use App\Models\{Articulo, Catalogo, Habilidad, Oferta, Paso, Pregunta, Proyecto};

// Sitio público. Todo el contenido sale de la base de datos y se edita en el panel de admin.
class SitioController extends Controller
{
    public function inicio()
    {
        return view('sitio.inicio', [
            'ofertas' => Oferta::where('visible', true)->orderBy('orden')->get(),
            'habilidades' => Habilidad::where('visible', true)->orderBy('orden')->get(),
            'proyectos' => Proyecto::where('publicado', true)->where('destacado', true)->orderBy('orden')->take(6)->get(),
            'pasos' => Paso::orderBy('orden')->get(),
            'articulos' => Articulo::publicados()->take(3)->get(),
        ]);
    }

    public function contacto()
    {
        return view('sitio.contacto', ['preguntas' => Pregunta::where('visible', true)->orderBy('orden')->get()]);
    }

    public function proyectos()
    {
        return view('sitio.proyectos.index', ['proyectos' => Proyecto::where('publicado', true)->orderBy('orden')->get()]);
    }

    public function proyecto(string $slug)
    {
        return view('sitio.proyectos.show', ['proyecto' => Proyecto::where('publicado', true)->where('slug', $slug)->firstOrFail()]);
    }

    public function blog()
    {
        return view('sitio.blog.index', ['articulos' => Articulo::publicados()->simplePaginate(10)]);
    }

    public function articulo(string $slug)
    {
        return view('sitio.blog.show', ['articulo' => Articulo::publicados()->where('slug', $slug)->firstOrFail()]);
    }

    public function planes()
    {
        $grupos = Catalogo::where('activo', true)->where('publico', true)->orderBy('orden')->get()->groupBy('grupo');

        return view('sitio.planes', compact('grupos'));
    }
}

@extends('sitio.layout')
@section('titulo', 'Proyectos — furbytes')
@section('crumb', 'ls proyectos/')
@section('contenido')
<section class="hero">
  <div class="wrap">
    <div class="section-head"><h2>{{ App\Support\Sitio::texto('proyectos_titulo') }}</h2><p>{{ App\Support\Sitio::texto('proyectos_texto') }}</p></div>
    @include('sitio.proyectos.rejilla')
  </div>
</section>
@endsection

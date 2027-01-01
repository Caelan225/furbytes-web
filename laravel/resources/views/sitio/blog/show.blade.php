@extends('sitio.layout')
@section('titulo', $articulo->titulo.' — furbytes')
@section('descripcion', $articulo->resumen)
@section('crumb', 'cat blog/'.$articulo->slug)
@section('contenido')
<section class="hero">
  <div class="wrap">
    <a class="volver" href="/blog">← blog</a>
    <article class="prosa">
      <div class="meta">{{ $articulo->publicado_en->locale('es')->isoFormat('D [de] MMMM [de] YYYY') }}@if ($articulo->autor) · {{ $articulo->autor->nombre }}@endif</div>
      <h1>{{ $articulo->titulo }}</h1>
      @if ($articulo->portada)<img class="portada" src="{{ Storage::disk('public')->url($articulo->portada) }}" alt="">@endif
      {!! App\Support\Markdown::html($articulo->cuerpo) !!}
    </article>
  </div>
</section>
@endsection

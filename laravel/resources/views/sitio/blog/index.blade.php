@extends('sitio.layout')
@section('titulo', 'Blog — furbytes')
@section('crumb', 'ls blog/')
@section('contenido')
<section class="hero">
  <div class="wrap">
    <div class="section-head"><h2>{{ App\Support\Sitio::texto('blog_titulo') }}</h2><p>{{ App\Support\Sitio::texto('blog_texto') }}</p></div>
    @if ($articulos->isEmpty())<p class="muted"># todavía no hay artículos publicados.</p>@else @include('sitio.blog.lista') @endif
    @if ($articulos->hasPages())
      <div class="paginacion">
        @if ($articulos->previousPageUrl())<a href="{{ $articulos->previousPageUrl() }}">← más recientes</a>@endif
        @if ($articulos->nextPageUrl())<a href="{{ $articulos->nextPageUrl() }}">anteriores →</a>@endif
      </div>
    @endif
  </div>
</section>
@endsection

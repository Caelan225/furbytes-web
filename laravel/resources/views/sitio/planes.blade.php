@extends('sitio.layout')
@php use App\Support\Facturas; @endphp
@section('titulo', 'Servicios y planes — furbytes')
@section('crumb', 'cat planes.txt')
@section('contenido')
<section class="hero">
  <div class="wrap">
    <div class="section-head"><h2>{{ App\Support\Sitio::texto('catalogo_titulo') }}</h2><p>{{ App\Support\Sitio::texto('catalogo_texto') }}</p></div>
    @forelse ($grupos as $grupo => $items)
      <div class="grupo-catalogo">
        <h3># {{ $grupo ?: 'General' }}</h3>
        <div class="cards">
          @foreach ($items as $c)
            <div class="card">
              <h3>{{ $c->nombre }}</h3>
              <p class="muted">{{ $c->descripcion }}</p>
              @if ($c->mostrar_precio && $c->precio !== null)<div class="precio">{{ Facturas::formatear($c->precio, $c->moneda) }}@if ($c->periodicidad !== 'unico') / {{ $c->periodicidad === 'mensual' ? 'mes' : 'año' }}@endif</div>@endif
            </div>
          @endforeach
        </div>
      </div>
    @empty
      <p class="muted"># pronto publicaré aquí los servicios. Mientras, <a href="/contacto">escríbeme</a>.</p>
    @endforelse
    <p class="mas"><a href="/contacto">pedir una cotización →</a></p>
  </div>
</section>
@endsection

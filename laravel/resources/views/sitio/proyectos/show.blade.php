@extends('sitio.layout')
@section('titulo', $proyecto->titulo.' — furbytes')
@section('descripcion', $proyecto->resumen)
@section('crumb', 'cat proyectos/'.$proyecto->slug)
@section('contenido')
<section class="hero">
  <div class="wrap">
    <a class="volver" href="/proyectos">← proyectos</a>
    <div class="section-head"><h2>{{ $proyecto->titulo }}</h2><p>{{ $proyecto->resumen }}</p></div>
    @if ($proyecto->etiquetas)<div class="chips">@foreach ($proyecto->etiquetas as $e)<span>{{ $e }}</span>@endforeach</div>@endif
    @if ($proyecto->imagen)<img class="portada" src="{{ Storage::disk('public')->url($proyecto->imagen) }}" alt="">@endif
    @if ($proyecto->cuerpo)<div class="prosa">{!! App\Support\Markdown::html($proyecto->cuerpo) !!}</div>@endif
    @if ($proyecto->galeria)
      <div class="galeria">@foreach ($proyecto->galeria as $img)<a href="{{ Storage::disk('public')->url($img) }}" target="_blank" rel="noopener"><img src="{{ Storage::disk('public')->url($img) }}" alt="" loading="lazy"></a>@endforeach</div>
    @endif
    @if ($proyecto->enlace)<p class="mas"><a href="{{ $proyecto->enlace }}" target="_blank" rel="noopener nofollow">ver el proyecto →</a></p>@endif
  </div>
</section>
@endsection

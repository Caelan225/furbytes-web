<div class="shots">
  @foreach ($proyectos as $p)
    <div class="shot proj">
      @if ($p->imagen)<a href="/proyectos/{{ $p->slug }}"><img class="cover" src="{{ Storage::disk('public')->url($p->imagen) }}" alt="" loading="lazy"></a>@endif
      <div class="body">
        <h3>@if ($p->cuerpo || $p->galeria)<a href="/proyectos/{{ $p->slug }}">{{ $p->titulo }}</a>@else{{ $p->titulo }}@endif</h3>
        <p>{{ $p->resumen }}</p>
        @if ($p->etiquetas)<div class="chips">@foreach ($p->etiquetas as $e)<span>{{ $e }}</span>@endforeach</div>@endif
      </div>
    </div>
  @endforeach
</div>

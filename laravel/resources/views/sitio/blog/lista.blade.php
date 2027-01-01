<div class="articulos">
  @foreach ($articulos as $a)
    <article class="card">
      <div class="meta">{{ $a->publicado_en->locale('es')->isoFormat('D [de] MMMM [de] YYYY') }}@if ($a->etiquetas) · {{ implode(' · ', $a->etiquetas) }}@endif</div>
      <h3><a href="/blog/{{ $a->slug }}">{{ $a->titulo }}</a></h3>
      <p class="muted">{{ $a->resumen }}</p>
    </article>
  @endforeach
</div>

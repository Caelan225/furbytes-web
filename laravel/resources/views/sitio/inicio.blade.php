@extends('sitio.layout')
@php use App\Support\Sitio; $t = Sitio::todos(); @endphp

@section('contenido')
<section class="hero">
  <div class="wrap grid">
    <div>
      <span class="eyebrow">{{ $t['hero_etiqueta'] }}</span>
      <h1>{{ $t['hero_titulo'] }} <span class="green">{{ $t['hero_titulo_destacado'] }}</span>.</h1>
      <p class="lead">{{ Sitio::enLinea('hero_texto') }}</p>
      <div class="hero-actions">
        <a class="btn primary" href="/contacto">Cuéntame tu proyecto</a>
        <a class="btn ghost" href="#proyectos">Ver proyectos</a>
      </div>
      <p class="hero-note">{{ $t['hero_nota'] }}</p>
    </div>
    <div class="term">
      <div class="bar"><i class="r"></i><i class="y"></i><i class="g"></i><span>furbytes — zsh</span></div>
      <div class="body">
        @php $lineas = preg_split('/\R/', trim($t['terminal'])); $ultimaComentario = collect($lineas)->keys()->filter(fn ($i) => str_starts_with($lineas[$i], '#'))->last(); @endphp
        @foreach ($lineas as $i => $l)
          @if (str_starts_with($l, '$'))<div><span class="c">$</span> {{ ltrim(substr($l, 1)) }}</div>
          @elseif (str_starts_with($l, '#'))<div class="{{ $i === $ultimaComentario && $i > 1 ? 'warn' : 'd' }}">{{ $l }}</div>
          @elseif (str_starts_with($l, '→'))<div><span class="k">→</span> {{ ltrim(mb_substr($l, 1)) }}</div>
          @elseif (str_starts_with($l, '✓'))<div><span class="ok">✓</span> {{ ltrim(mb_substr($l, 1)) }}</div>
          @else<div>{{ $l }}</div>@endif
        @endforeach
        <div><span class="c">$</span> <span class="cursor"></span></div>
      </div>
    </div>
  </div>
</section>

@if ($ofertas->isNotEmpty())
<section id="servicios">
  <div class="wrap">
    <div class="section-head"><h2>{{ $t['servicios_titulo'] }}</h2><p>{{ $t['servicios_texto'] }}</p></div>
    <div class="cards four">
      @foreach ($ofertas as $o)
        <div class="card">
          <div class="ico">@include('sitio.icono', ['icono' => $o->icono])</div>
          <h3>{{ $o->titulo }}</h3>
          <p>{{ $o->descripcion }}</p>
        </div>
      @endforeach
    </div>
  </div>
</section>
@endif

@if ($habilidades->isNotEmpty())
<section id="stack" class="estado">
  <div class="wrap">
    <div class="section-head"><h2>{{ $t['stack_titulo'] }}</h2><p>{{ $t['stack_texto'] }}</p></div>
    <div class="progreso">
      <div class="phead"># dominio por área</div>
      @foreach ($habilidades as $h)
        <div class="pbar"><div class="lab"><span><b>{{ $h->area }}</b><span class="sub">{{ $h->detalle }}</span></span><span class="pct">{{ $h->nivel }}%</span></div><div class="track"><div class="fill w{{ (int) (round($h->nivel / 5) * 5) }}"></div></div></div>
      @endforeach
    </div>
  </div>
</section>
@endif

@if ($proyectos->isNotEmpty())
<section id="proyectos">
  <div class="wrap">
    <div class="section-head"><h2>{{ $t['proyectos_titulo'] }}</h2><p>{{ $t['proyectos_texto'] }}</p></div>
    @include('sitio.proyectos.rejilla')
    <p class="mas"><a href="/proyectos">ver todos los proyectos →</a></p>
  </div>
</section>
@endif

@if ($pasos->isNotEmpty())
<section id="proceso" class="estado">
  <div class="wrap">
    <div class="section-head"><h2>{{ $t['proceso_titulo'] }}</h2><p>{{ $t['proceso_texto'] }}</p></div>
    <div class="timeline">
      @foreach ($pasos as $i => $p)
        @php $clase = $i < $pasos->count() - 2 ? 'done' : ($i === $pasos->count() - 2 ? 'wip' : 'next'); @endphp
        <div class="step {{ $clase }}"><span class="tag">[{{ $i + 1 }}] {{ $p->etiqueta }}</span><h4>{{ $p->titulo }}</h4><p>{{ App\Support\Markdown::enLinea($p->descripcion) }}</p></div>
      @endforeach
    </div>
  </div>
</section>
@endif

@if ($articulos->isNotEmpty())
<section id="blog">
  <div class="wrap">
    <div class="section-head"><h2>{{ $t['blog_titulo'] }}</h2><p>{{ $t['blog_texto'] }}</p></div>
    @include('sitio.blog.lista')
    <p class="mas"><a href="/blog">ver todos los artículos →</a></p>
  </div>
</section>
@endif

<section>
  <div class="wrap">
    <div class="card center cta">
      <h2>{{ $t['cta_titulo'] }}</h2>
      <p class="muted">{{ $t['cta_texto'] }}</p>
      <div class="hero-actions">
        <a class="btn primary" href="/contacto">Contactar</a>
        <a class="btn ghost" href="https://github.com/{{ $t['github'] }}" target="_blank" rel="noopener">Ver GitHub</a>
      </div>
    </div>
  </div>
</section>
@endsection

@php
  use App\Support\Sitio;
  use App\Support\Modulos;
  $t = Sitio::todos();
  $github = 'https://github.com/'.$t['github'];
  $registro = Modulos::activo('registro');
  $postulacion = Modulos::activo('postulacion');
  $u = auth()->user();
  $panel = $u ? \App\Http\Responses\RespuestaLogin::panelDe($u) : null;
@endphp
<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>@yield('titulo', 'furbytes — desarrollador de software')</title>
<meta name="description" content="@yield('descripcion', $t['meta_descripcion'])">
<link rel="icon" href="/img/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/css/estilo.css?v={{ filemtime(public_path('css/estilo.css')) }}">
</head>
<body>
<div class="layout">

  <aside class="sidebar" id="sidebar">
    <a class="logo" href="/">
      <x-logo />
      <span class="wordmark"><span class="prompt">$</span> ./furbytes<span class="cursor"></span></span>
    </a>
    <div class="side-label">navegación</div>
    <nav>
      <a href="/" @class(['active' => request()->is('/')])>Inicio</a>
      <a href="/#servicios">Servicios</a>
      <a href="/#stack">Stack</a>
      <a href="/proyectos" @class(['active' => request()->is('proyectos*')])>Proyectos</a>
      <a href="/planes" @class(['active' => request()->is('planes')])>Planes</a>
      <a href="/blog" @class(['active' => request()->is('blog*')])>Blog</a>
      <a href="/#proceso">Cómo trabajo</a>
      <a href="/contacto#faq">FAQ</a>
    </nav>
    <div class="side-label">contacto</div>
    <nav>
      <a href="/contacto" @class(['active' => request()->is('contacto')])>Contactar</a>
      <a href="{{ $github }}" target="_blank" rel="noopener">GitHub</a>
      <a href="/contacto#gpg">Clave GPG</a>
    </nav>
    <div class="side-label">cuenta</div>
    <nav>
      @if ($u)
        <a href="{{ $panel }}">Mi panel</a>
      @else
        <a href="/portal/cliente/login">Iniciar sesión</a>
        @if ($registro)<a href="/portal/cliente/register">Registrarse</a>@endif
        @if ($postulacion)<a href="/postular">¿Eres dev? Postula</a>@endif
      @endif
    </nav>
    <div class="side-foot">
      <a class="btn primary" href="/contacto">Hablemos de tu proyecto</a>
      <div class="side-badge">estado: <b>{{ $t['estado'] }}</b> · freelance<br>furbytes.xyz</div>
    </div>
  </aside>
  <div class="overlay" id="overlay"></div>

  <div class="main-col">
    <header class="topbar">
      <button class="burger" aria-label="Abrir menú">☰</button>
      <a class="logo-sm" href="/"><x-logo /><span>./furbytes</span></a>
      <span class="crumb"><span class="green">furbytes</span>@xyz:~$ @yield('crumb', 'whoami')</span>
      <span class="spacer"></span>
      @if ($u)
        <a class="btn ghost cuenta" href="{{ $panel }}">Mi panel</a>
      @else
        <a class="btn ghost cuenta" href="/portal/cliente/login">Iniciar sesión</a>
        @if ($registro)<a class="btn ghost cuenta" href="/portal/cliente/register">Registrarse</a>@endif
        @if ($postulacion)<a class="btn ghost cuenta" href="/postular">¿Eres dev?</a>@endif
      @endif
      <a class="btn primary" href="/contacto">Contactar</a>
    </header>

    <div class="aviso">{{ Sitio::enLinea('aviso') }}</div>

    <main>
      @yield('contenido')
    </main>

    <footer>
      <div class="wrap">
        <div class="cols">
          <div class="f-about">
            <div class="f-logo"><span class="prompt">$</span> ./furbytes</div>
            <p class="legal">{{ Sitio::enLinea('pie') }}</p>
          </div>
          <nav><strong>Navegación</strong><a href="/#servicios">Servicios</a><a href="/#stack">Stack</a><a href="/proyectos">Proyectos</a><a href="/planes">Planes</a><a href="/blog">Blog</a><a href="/contacto#faq">FAQ</a></nav>
          <nav><strong>Contacto</strong><a href="/contacto">Contactar</a><a href="{{ $github }}" target="_blank" rel="noopener">GitHub</a><a href="/contacto#gpg">Clave GPG</a>
            @unless ($u)<a href="/portal/cliente/login">Iniciar sesión</a>@if ($registro)<a href="/portal/cliente/register">Registrarse</a>@endif @if ($postulacion)<a href="/postular">Postula como dev</a>@endif @endunless
          </nav>
        </div>
        <p class="copy">© {{ date('Y') }} furbytes · desarrollo de software.</p>
      </div>
    </footer>
  </div>
</div>
<script src="/js/menu.js"></script>
</body>
</html>

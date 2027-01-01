@extends('sitio.layout')
@php use App\Support\{Sitio, Modulos}; $t = Sitio::todos(); @endphp
@section('titulo', 'Contacto — furbytes')
@section('crumb', './contacto')
@section('contenido')
<section class="hero">
  <div class="wrap">
    <div class="section-head"><h2>{{ $t['contacto_titulo'] }}</h2><p>{{ $t['contacto_texto'] }}</p></div>
    <div class="contact-grid">
      @if ($t['correo'])
      <a class="card" href="mailto:{{ $t['correo'] }}?subject=Proyecto%20desde%20furbytes.xyz">
        <h3>Correo</h3><p class="muted">La forma más rápida de pedir presupuesto. Admite cifrado con mi clave GPG.</p>
        <div class="val">{{ $t['correo'] }}</div>
      </a>
      @endif
      @if ($t['discord'])
      <div class="card"><h3>Discord</h3><p class="muted">Para dudas rápidas o seguimiento del proyecto.</p><div class="val">{{ $t['discord'] }}</div></div>
      @endif
      <a class="card" href="https://github.com/{{ $t['github'] }}" target="_blank" rel="noopener">
        <h3>GitHub</h3><p class="muted">Código, proyectos personales y contribuciones.</p><div class="val">github.com/{{ $t['github'] }}</div>
      </a>
    </div>

    <div class="contact-grid dos">
      @if (Modulos::activo('casos'))
      <a class="card" href="/portal/cliente">
        <h3>Envía tu caso</h3><p class="muted">Crea tu cuenta o inicia sesión y describe tu proyecto: te enviamos una cotización y sigues el avance desde el portal.</p>
        <div class="val">portal de clientes →</div>
      </a>
      @endif
      @if (Modulos::activo('postulacion'))
      <a class="card" href="/postular">
        <h3>¿Eres dev?</h3><p class="muted">Postula para recibir proyectos a través de furbytes. Nosotros tratamos con el cliente; tú programas.</p>
        <div class="val">postula como dev →</div>
      </a>
      @endif
    </div>

    @if (is_file(public_path('gpg.asc')))
    <div class="card gpg" id="gpg">
      <h3>Clave GPG</h3>
      <p class="muted">Para enviarme mensajes cifrados o verificar que algo lo he firmado yo. Comprueba siempre la huella completa.</p>
      <div class="fp">{{ $t['gpg_huella'] }}</div>
      <div class="hero-actions"><a class="btn ghost" href="/gpg.asc" download>Descargar gpg.asc</a></div>
      <pre>{{ trim(file_get_contents(public_path('gpg.asc'))) }}</pre>
    </div>
    @endif
  </div>
</section>

@if ($preguntas->isNotEmpty())
<section id="faq" class="estado">
  <div class="wrap">
    <div class="section-head"><h2>Preguntas frecuentes</h2><p>Lo que suele preguntarse antes de empezar.</p></div>
    <div class="faq">
      @foreach ($preguntas as $q)<details><summary>{{ $q->pregunta }}</summary><p>{{ App\Support\Markdown::enLinea($q->respuesta) }}</p></details>@endforeach
    </div>
  </div>
</section>
@endif
@endsection

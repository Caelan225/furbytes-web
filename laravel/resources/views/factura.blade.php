@php use App\Support\Facturas; $estado = $f->estadoEfectivo(); $pagado = $f->pagos->sum('importe'); $d = fn ($v) => Facturas::formatear((int) $v, $f->moneda); $fe = fn ($x) => \Carbon\Carbon::parse($x)->format('d-m-Y'); @endphp
<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>{{ Facturas::numeroTexto($f->numero) }} — furbytes</title>
<link rel="icon" href="/img/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/css/estilo.css">
<link rel="stylesheet" href="/css/portal.css">
</head>
<body>
<main class="wrap portal-main" style="padding-top:24px">
  <div class="barra-factura">
    <a class="btn ghost sm" href="{{ $volver }}">← Volver</a>
    <button class="btn primary sm" type="button" onclick="window.print()">Imprimir / guardar PDF</button>
  </div>
  <article class="factura">
    <div class="cab">
      <div class="emisor">
        <b>{{ $emisor['nombre'] }}</b><br>
        @foreach (array_filter([$emisor['rut'] ? 'RUT '.$emisor['rut'] : null, $emisor['direccion'], $emisor['correo'], $emisor['web']]) as $x){{ $x }}<br>@endforeach
      </div>
      <div class="meta">
        <h1>{{ $f->estado === 'borrador' ? 'Borrador' : 'Factura '.Facturas::numeroTexto($f->numero) }}</h1>
        <div>Emisión: {{ $fe($f->fecha_emision) }}</div>
        <div>Vencimiento: {{ $fe($f->fecha_vencimiento) }}</div>
        <div>Estado: <span class="badge">{{ ucfirst($estado) }}</span></div>
      </div>
    </div>
    <div class="partes">
      @php $c = $f->cliente; @endphp
      <div class="parte"><h3>Cliente</h3><p>{{ implode("\n", array_filter([$c->empresa ?: $c->nombre, $c->empresa ? $c->nombre : null, $c->rut ? 'RUT '.$c->rut : null, $c->direccion, $c->email, $c->telefono])) }}</p></div>
      <div class="parte"><h3>Moneda</h3><p>{{ $f->moneda }}</p></div>
    </div>
    <table class="tabla">
      <thead><tr><th>Descripción</th><th class="num">Cantidad</th><th class="num">Precio unitario</th><th class="num">Importe</th></tr></thead>
      <tbody>
      @forelse ($f->lineas as $l)
        <tr><td>{{ $l->descripcion }}</td><td class="num">{{ str_replace('.', ',', (string) ($l->cantidad + 0)) }}</td><td class="num">{{ $d($l->precio_unitario) }}</td><td class="num">{{ $d($l->importe) }}</td></tr>
      @empty
        <tr><td colspan="4">Sin líneas.</td></tr>
      @endforelse
      </tbody>
    </table>
    <div class="totales">
      <div class="total"><span>Total</span><span>{{ $d($f->total) }}</span></div>
      @if ($pagado)<div><span>Pagado</span><span>{{ $d($pagado) }}</span></div>@endif
      @if ($f->estado === 'pendiente')<div><span>Pendiente</span><span>{{ $d(max(0, $f->total - $pagado)) }}</span></div>@endif
    </div>
    @if ($f->notas !== '')<div class="notas">{{ $f->notas }}</div>@endif
    @if ($f->pagos->isNotEmpty())
      <div class="notas"><h3>Pagos recibidos</h3>
        <table class="tabla"><thead><tr><th>Fecha</th><th>Método</th><th>Referencia</th><th class="num">Importe</th></tr></thead><tbody>
        @foreach ($f->pagos->sortBy('fecha') as $p)
          <tr><td>{{ $fe($p->fecha) }}</td><td>{{ ucfirst($p->metodo) }}</td><td>{{ $p->referencia ?: '—' }}</td><td class="num">{{ $d($p->importe) }}</td></tr>
        @endforeach
        </tbody></table>
      </div>
    @endif
    @if ($emisor['nota'])<p class="legal">{{ $emisor['nota'] }}</p>@endif
  </article>
</main>
</body>
</html>

@php use App\Support\Casos; use App\Support\Facturas; @endphp
<div class="space-y-6 text-sm">
  <div>
    <h3 class="font-semibold mb-2">Casos</h3>
    @forelse ($casos as $c)
      <div class="flex justify-between border-b border-white/10 py-1"><span>#{{ $c->id }} {{ $c->titulo }} · {{ Casos::ESTADOS[$c->estado] }}</span><span>{{ Facturas::formatear($c->pago_dev, $c->moneda) }}</span></div>
    @empty <p class="opacity-70">Sin casos.</p> @endforelse
  </div>
  <div>
    <h3 class="font-semibold mb-2">Pagos</h3>
    @forelse ($pagos as $p)
      <div class="flex justify-between border-b border-white/10 py-1"><span>{{ $p->caso?->titulo ?? '—' }} · {{ $p->estado === 'pagado' ? 'Pagado' : 'Pendiente' }}</span><span>{{ Facturas::formatear($p->monto, $p->moneda) }}</span></div>
    @empty <p class="opacity-70">Sin pagos.</p> @endforelse
  </div>
</div>

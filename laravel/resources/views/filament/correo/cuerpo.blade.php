@php($c = $getRecord())
@php($adjuntos = \App\Support\Webmail::adjuntosVisibles($c))
<div class="space-y-4">
    @if ($c->html)
        {{-- Aislado: sandbox sin scripts y CSP sin recursos remotos (no carga píxeles de rastreo). --}}
        <iframe src="{{ route('correo.html', $c->id) }}" sandbox="allow-popups allow-popups-to-escape-sandbox"
            style="width: 100%; min-height: 28rem; border: 0; border-radius: .5rem; background: #fff" referrerpolicy="no-referrer"
            title="Contenido del correo"></iframe>
    @else
        <div class="whitespace-pre-wrap break-words text-sm">{{ $c->texto }}</div>
    @endif
    @if ($adjuntos->isNotEmpty())
        <div class="flex flex-wrap gap-2">
            @foreach ($adjuntos as $a)
                <x-filament::button tag="a" size="sm" color="gray" icon="heroicon-o-paper-clip"
                    :href="route('correo.adjunto', [$c->id, $a->id])">
                    {{ $a->nombre }} ({{ \Illuminate\Support\Number::fileSize($a->tamano) }})
                </x-filament::button>
            @endforeach
        </div>
    @endif
</div>

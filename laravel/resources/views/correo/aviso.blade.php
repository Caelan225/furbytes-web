<x-mail::message>
Hola{{ $nombre !== '' ? ' '.$nombre : '' }}:

@foreach ($parrafos as $p)
{{ $p }}

@endforeach
@if ($url)
<x-mail::button :url="$url">
{{ $boton }}
</x-mail::button>
@endif
@if ($nota)
<small>{{ $nota }}</small>
@endif

— furbytes
</x-mail::message>

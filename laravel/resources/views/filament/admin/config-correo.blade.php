<x-filament-panels::page>
    <x-filament::section heading="Estado">
        <dl style="display:grid;grid-template-columns:repeat(auto-fit,minmax(16rem,1fr));gap:1rem;font-size:.875rem">
            <div><dt style="font-weight:600;opacity:.7">Envío (SMTP)</dt>
                <dd>{{ $smtp ? 'Configurado' : 'Sin configurar: los correos solo se anotan en el registro (faltan SMTP_HOST y SMTP_PASS).' }}</dd></div>
            <div><dt style="font-weight:600;opacity:.7">Cloudflare</dt>
                <dd>{{ $cloudflare ? 'Token configurado' : 'Sin token (CLOUDFLARE_API_TOKEN): los reenvíos se configuran a mano.' }}</dd></div>
            <div><dt style="font-weight:600;opacity:.7">Worker de correo</dt>
                <dd>{{ $worker ? 'Instalado: los correos llegan al buzón del portal.' : 'No instalado: los correos se reenvían al correo personal.' }}</dd></div>
            <div><dt style="font-weight:600;opacity:.7">Buzones activos</dt><dd>{{ $activos }}</dd></div>
            <div><dt style="font-weight:600;opacity:.7">Tu dirección</dt>
                <dd>
                    @if ($buzon)
                        {{ $buzon }}&#64;{{ $dominio }} ({{ $origen === 'dev' ? 'de tu ficha de dev' : 'buzón de admin' }})
                        · <a class="text-primary-400 underline" href="{{ \App\Filament\Compartido\Correos\CorreoResource::getUrl() }}">abrir</a>
                    @else
                        Sin dirección todavía.
                    @endif
                </dd></div>
        </dl>
    </x-filament::section>
    @unless ($cloudflare)
        <x-filament::section heading="Para activar Cloudflare">
            <p class="text-sm">Crea en Coolify la variable <code>CLOUDFLARE_API_TOKEN</code> con un token que tenga Email Routing
                (direcciones y reglas) y <em>Cuenta → Workers Scripts → Edit</em>. Luego pulsa «Instalar Worker de correo».</p>
        </x-filament::section>
    @endunless
</x-filament-panels::page>

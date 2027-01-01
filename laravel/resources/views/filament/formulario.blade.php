<x-filament-panels::page>
    <form wire:submit="guardar" class="space-y-6">
        {{ $this->form }}
        <div class="flex gap-3">
            @foreach ($this->getFormActions() as $accion)
                {{ $accion }}
            @endforeach
        </div>
    </form>
</x-filament-panels::page>

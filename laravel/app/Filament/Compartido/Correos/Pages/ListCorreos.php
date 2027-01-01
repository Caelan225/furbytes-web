<?php

namespace App\Filament\Compartido\Correos\Pages;

use App\Filament\Compartido\Correos\CorreoResource;
use App\Models\Correo;
use App\Support\Webmail;
use Filament\Actions\Action;
use Filament\Notifications\Notification;
use Filament\Resources\Pages\ListRecords;
use Filament\Schemas\Components\Tabs\Tab;

class ListCorreos extends ListRecords
{
    protected static string $resource = CorreoResource::class;

    public function getTitle(): string
    {
        return Webmail::direccion((string) Webmail::buzonDe(auth()->id()));
    }

    public function getTabs(): array
    {
        $sinLeer = Correo::where('usuario_id', auth()->id())->where('carpeta', 'entrada')->where('leido', false)->count();

        return collect(Webmail::CARPETAS)->map(fn ($nombre, $carpeta) => Tab::make($nombre)
            ->modifyQueryUsing(fn ($query) => $query->where('carpeta', $carpeta))
            ->badge($carpeta === 'entrada' && $sinLeer ? $sinLeer : null))->all();
    }

    protected function getHeaderActions(): array
    {
        return [
            Action::make('redactar')->label('Redactar')->icon('heroicon-o-pencil-square')->modalWidth('3xl')
                ->schema(CorreoResource::campos())->modalSubmitActionLabel('Enviar')
                ->action(function (array $data) {
                    Webmail::enviar(auth()->user(), $data, CorreoResource::adjuntos($data['adjuntos'] ?? []));
                    Notification::make()->success()->title('Correo enviado')->send();
                }),
        ];
    }
}

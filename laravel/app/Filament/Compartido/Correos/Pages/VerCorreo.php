<?php

namespace App\Filament\Compartido\Correos\Pages;

use App\Filament\Compartido\Correos\CorreoResource;
use App\Models\Correo;
use App\Support\Webmail;
use Filament\Actions\Action;
use Filament\Infolists\Components\TextEntry;
use Filament\Infolists\Components\ViewEntry;
use Filament\Notifications\Notification;
use Filament\Resources\Pages\ViewRecord;
use Filament\Schemas\Components\Section;
use Filament\Schemas\Schema;

class VerCorreo extends ViewRecord
{
    protected static string $resource = CorreoResource::class;

    public function mount(int|string $record): void
    {
        parent::mount($record);
        Webmail::marcarLeido($this->record);
    }

    public function getTitle(): string
    {
        return $this->record->asunto ?: '(sin asunto)';
    }

    public function infolist(Schema $schema): Schema
    {
        return $schema->columns(1)->components([
            Section::make()->columns(2)->schema([
                TextEntry::make('de')->label('De')->formatStateUsing(fn ($state, Correo $record) => $record->de_nombre ? "{$record->de_nombre} <$state>" : $state),
                TextEntry::make('fecha')->dateTime('d-m-Y H:i', config('furbytes.zona')),
                TextEntry::make('para'),
                TextEntry::make('cc')->label('CC')->visible(fn (Correo $record) => $record->cc !== ''),
            ]),
            Section::make()->schema([
                ViewEntry::make('cuerpo')->hiddenLabel()->view('filament.correo.cuerpo'),
            ]),
        ]);
    }

    protected function getHeaderActions(): array
    {
        $c = $this->record;
        $re = fn (string $a) => preg_match('/^re:/i', $a) ? $a : "Re: $a";

        return [
            Action::make('responder')->label('Responder')->icon('heroicon-o-arrow-uturn-left')->modalWidth('3xl')
                ->visible(fn () => $c->carpeta !== 'papelera')
                ->fillForm(fn () => [
                    'para' => $c->origen === 'enviados' ? $c->para : ($c->responder_a ?: $c->de),
                    'asunto' => $re($c->asunto),
                    'texto' => "\n\n".'El '.\Carbon\Carbon::parse($c->fecha)->tz(config('furbytes.zona'))->format('d-m-Y H:i').', '.($c->de_nombre ?: $c->de)." escribió:\n"
                        .preg_replace('/^/m', '> ', mb_substr($c->texto, 0, 20_000)),
                ])
                ->schema(CorreoResource::campos())->modalSubmitActionLabel('Enviar')
                ->action(function (array $data) use ($c) {
                    Webmail::enviar(auth()->user(), $data + ['responde_a' => $c->id], CorreoResource::adjuntos($data['adjuntos'] ?? []));
                    Notification::make()->success()->title('Respuesta enviada')->send();
                }),
            Action::make('no_leido')->label('Marcar como no leído')->icon('heroicon-o-envelope')->color('gray')
                ->action(function () use ($c) {
                    $c->update(['leido' => false]);
                    $this->redirect(ListCorreos::getUrl());
                }),
            Action::make('restaurar')->label('Restaurar')->icon('heroicon-o-arrow-path')->color('gray')
                ->visible(fn () => $c->carpeta === 'papelera')
                ->action(function () use ($c) {
                    Webmail::mover($c, $c->origen);
                    Notification::make()->success()->title('Correo restaurado')->send();
                }),
            Action::make('borrar')->label(fn () => $c->carpeta === 'papelera' ? 'Borrar para siempre' : 'A la papelera')
                ->icon('heroicon-o-trash')->color('danger')->requiresConfirmation(fn () => $c->carpeta === 'papelera')
                ->action(function () use ($c) {
                    Webmail::borrar($c);
                    $this->redirect(ListCorreos::getUrl());
                }),
        ];
    }
}

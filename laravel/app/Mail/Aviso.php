<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

// Aviso genérico del portal (port de correoAviso de plantillas-correo.js): saludo, párrafos,
// botón opcional y nota final.
class Aviso extends Mailable
{
    use Queueable;

    /** @param list<string> $parrafos */
    public function __construct(
        public string $asunto,
        public array $parrafos,
        public string $nombre = '',
        public ?string $url = null,
        public string $boton = 'Abrir el portal',
        public ?string $nota = null,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: $this->asunto);
    }

    public function content(): Content
    {
        return new Content(markdown: 'correo.aviso');
    }
}

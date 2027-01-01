<?php

namespace App\Mail;

use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Attachment;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Symfony\Component\Mime\Email;

// Correo escrito desde el webmail: remitente alias@furbytes.xyz, texto plano e hilos (In-Reply-To/References).
class CorreoSaliente extends Mailable
{
    /** @param list<array{nombre:string,tipo:string,datos:string}> $archivos */
    public function __construct(
        public string $deDireccion, public string $deNombre, public array $para, public array $copia,
        public string $asunto, public string $cuerpo, public string $messageId,
        public ?string $inReplyTo = null, public array $references = [], public array $archivos = [],
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(from: new Address($this->deDireccion, $this->deNombre), to: $this->para, cc: $this->copia, subject: $this->asunto,
            using: [function (Email $m) {
                $sin = fn (string $id) => trim($id, '<> ');
                $h = $m->getHeaders();
                $h->addIdHeader('Message-ID', $sin($this->messageId));
                if ($this->inReplyTo) {
                    $h->addIdHeader('In-Reply-To', $sin($this->inReplyTo));
                }
                if ($this->references) {
                    $h->addIdHeader('References', array_map($sin, $this->references));
                }
            }]);
    }

    public function content(): Content
    {
        return new Content(htmlString: null, text: 'correo.texto', with: ['cuerpo' => $this->cuerpo]);
    }

    public function attachments(): array
    {
        return array_map(fn ($a) => Attachment::fromData(fn () => $a['datos'], $a['nombre'])->withMime($a['tipo']), $this->archivos);
    }
}

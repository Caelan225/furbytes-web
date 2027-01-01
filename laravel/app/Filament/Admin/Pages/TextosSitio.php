<?php

namespace App\Filament\Admin\Pages;

use App\Support\Sitio;
use Filament\Actions\Action;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Notifications\Notification;
use Filament\Pages\Page;
use Filament\Schemas\Components\Section;
use Filament\Schemas\Schema;

// Textos sueltos del sitio público (hero, encabezados de sección, contacto, pie). Admiten **negrita**,
// *cursiva* y [enlaces](https://...) donde se indica.
class TextosSitio extends Page
{
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-pencil-square';
    protected static string|\UnitEnum|null $navigationGroup = 'Sitio web';
    protected static ?int $navigationSort = 1;
    protected static ?string $title = 'Textos del sitio';
    protected string $view = 'filament.formulario';

    public ?array $data = [];

    public function mount(): void
    {
        $this->form->fill(Sitio::todos());
    }

    public function form(Schema $schema): Schema
    {
        $md = 'Admite **negrita**, *cursiva* y [enlaces](https://...).';
        $t = fn (string $c, string $l) => TextInput::make($c)->label($l)->maxLength(300);
        $a = fn (string $c, string $l, int $f = 3) => Textarea::make($c)->label($l)->rows($f)->maxLength(2000);

        return $schema->statePath('data')->components([
            Section::make('General')->columns(2)->schema([
                $a('aviso', 'Aviso superior', 2)->helperText($md)->columnSpanFull(),
                $t('estado', 'Estado (barra lateral)')->helperText('Ej.: disponible, ocupado hasta marzo'),
                $t('meta_descripcion', 'Descripción para buscadores'),
                $a('pie', 'Texto del pie', 2)->helperText($md)->columnSpanFull(),
            ]),
            Section::make('Portada')->columns(2)->schema([
                $t('hero_etiqueta', 'Etiqueta'),
                $t('hero_nota', 'Nota bajo los botones'),
                $t('hero_titulo', 'Título'),
                $t('hero_titulo_destacado', 'Final del título (en verde)'),
                $a('hero_texto', 'Presentación')->helperText($md)->columnSpanFull(),
                $a('terminal', 'Terminal', 9)->helperText('Una línea por fila. Empieza con $ (comando), # (comentario), → o ✓.')->columnSpanFull(),
            ]),
            Section::make('Encabezados de sección')->columns(2)->schema([
                $t('servicios_titulo', 'Servicios: título'), $a('servicios_texto', 'Servicios: texto', 2),
                $t('stack_titulo', 'Stack: título'), $a('stack_texto', 'Stack: texto', 2),
                $t('proyectos_titulo', 'Proyectos: título'), $a('proyectos_texto', 'Proyectos: texto', 2),
                $t('proceso_titulo', 'Cómo trabajo: título'), $a('proceso_texto', 'Cómo trabajo: texto', 2),
                $t('blog_titulo', 'Blog: título'), $a('blog_texto', 'Blog: texto', 2),
                $t('catalogo_titulo', 'Planes: título'), $a('catalogo_texto', 'Planes: texto', 2),
                $t('cta_titulo', 'Llamada final: título'), $a('cta_texto', 'Llamada final: texto', 2),
            ]),
            Section::make('Contacto')->columns(2)->schema([
                $t('contacto_titulo', 'Título'), $a('contacto_texto', 'Texto', 2),
                TextInput::make('correo')->label('Correo público')->email()->maxLength(200)->helperText('Vacío = no se muestra.'),
                $t('discord', 'Discord')->helperText('Vacío = no se muestra.'),
                $t('github', 'Usuario de GitHub'),
                $t('gpg_huella', 'Huella GPG'),
            ]),
        ]);
    }

    protected function getFormActions(): array
    {
        return [Action::make('guardar')->label('Guardar')->submit('guardar')];
    }

    public function guardar(): void
    {
        $datos = array_map(fn ($v) => (string) ($v ?? ''), $this->form->getState());
        Sitio::guardar($datos);
        Notification::make()->success()->title('Textos guardados')->send();
    }
}

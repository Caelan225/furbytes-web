<?php

namespace App\Filament\Admin\Pages;

use App\Models\Buzon;
use App\Models\Dev;
use App\Support\Casos;
use App\Support\Cloudflare;
use App\Support\Webmail;
use Filament\Actions\Action;
use Filament\Forms\Components\TextInput;
use Filament\Notifications\Notification;
use Filament\Pages\Page;

// Correo @furbytes.xyz: Worker de Cloudflare (buzones en el portal) y el buzón propio de cada admin.
class ConfigCorreo extends Page
{
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-at-symbol';
    protected static string|\UnitEnum|null $navigationGroup = 'Configuración';
    protected static ?string $navigationLabel = 'Correo @furbytes.xyz';
    protected static ?string $title = 'Correo @furbytes.xyz';
    protected static ?string $slug = 'correo';
    protected string $view = 'filament.admin.config-correo';

    protected function getViewData(): array
    {
        $yo = auth()->id();

        return [
            'cloudflare' => Cloudflare::configurado(),
            'worker' => Webmail::workerInstalado(),
            'smtp' => config('mail.default') !== 'log',
            'buzon' => Webmail::buzonDe($yo),
            'origen' => Dev::where('usuario_id', $yo)->where('correo_estado', 'activo')->exists() ? 'dev' : (Buzon::find($yo) ? 'admin' : null),
            'activos' => Dev::where('correo_estado', 'activo')->count() + Buzon::count(),
            'dominio' => Casos::DOMINIO,
        ];
    }

    protected function getHeaderActions(): array
    {
        return [
            Action::make('worker')->label(fn () => Webmail::workerInstalado() ? 'Actualizar Worker de correo' : 'Instalar Worker de correo')
                ->icon('heroicon-o-cloud-arrow-up')->requiresConfirmation()
                ->modalDescription('Sube el Worker a Cloudflare y hace que todos los buzones activos lleguen al portal en vez de reenviarse.')
                ->disabled(fn () => ! Cloudflare::configurado())
                ->action(function () {
                    $r = Webmail::instalarWorker(auth()->user());
                    $n = Notification::make()->title("Worker listo: {$r['buzones']} buzón(es) pasan al portal");
                    $r['fallos'] ? $n->warning()->body(implode("\n", $r['fallos']))->persistent() : $n->success();
                    $n->send();
                }),
            Action::make('buzon')->label('Mi buzón de admin')->icon('heroicon-o-inbox')
                ->fillForm(fn () => ['alias' => Buzon::find(auth()->id())?->alias])
                ->schema([TextInput::make('alias')->label('Dirección')->suffix('@'.Casos::DOMINIO)->required()
                    ->helperText('Puedes usar direcciones reservadas (contacto, soporte, facturas…). Si tu ficha de dev tiene correo activo, se usa ese.')])
                ->action(function (array $data) {
                    $a = Webmail::fijarBuzonAdmin(auth()->user(), $data['alias']);
                    Notification::make()->success()->title('Buzón listo: '.Webmail::direccion($a))->send();
                }),
            Action::make('quitar')->label('Quitar mi buzón')->icon('heroicon-o-trash')->color('danger')->requiresConfirmation()
                ->visible(fn () => Buzon::find(auth()->id()) !== null)
                ->modalDescription('La dirección deja de recibir correos. Los correos ya guardados no se borran.')
                ->action(function () {
                    Webmail::quitarBuzonAdmin(auth()->user());
                    Notification::make()->success()->title('Buzón quitado')->send();
                }),
        ];
    }
}

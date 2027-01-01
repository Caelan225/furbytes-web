<?php

namespace App\Providers\Filament;

use Filament\Enums\ThemeMode;
use Filament\Http\Middleware\Authenticate;
use Filament\Http\Middleware\AuthenticateSession;
use Filament\Http\Middleware\DisableBladeIconComponents;
use Filament\Http\Middleware\DispatchServingFilamentEvent;
use Filament\Pages\Dashboard;
use Filament\Panel;
use Filament\PanelProvider;
use Filament\Support\Colors\Color;
use Illuminate\Cookie\Middleware\AddQueuedCookiesToResponse;
use Illuminate\Cookie\Middleware\EncryptCookies;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Routing\Middleware\SubstituteBindings;
use Illuminate\Session\Middleware\StartSession;
use Illuminate\Support\Str;
use Illuminate\View\Middleware\ShareErrorsFromSession;

// Configuración común de los cuatro paneles del portal (admin, cliente, dev, tutor). Cada panel vive en
// /portal/<id>, descubre sus recursos en app/Filament/<Id>/ y solo admite cuentas con ese rol
// (Usuario::canAccessPanel). La sesión es la misma para todos: una cuenta con varios roles cambia de panel
// desde el menú de usuario.
abstract class PanelBase extends PanelProvider
{
    abstract protected function id(): string;

    protected function configurar(Panel $panel): Panel
    {
        return $panel;
    }

    public function panel(Panel $panel): Panel
    {
        $id = $this->id();
        $ns = Str::studly($id);

        $panel = $panel
            ->id($id)
            ->path("portal/$id")
            ->brandName('furbytes')
            ->favicon(asset('img/favicon.svg'))
            ->colors(['primary' => Color::Emerald, 'gray' => Color::Zinc])
            ->defaultThemeMode(ThemeMode::Dark)
            ->login(\App\Filament\Auth\Entrar::class)
            ->passwordReset()
            ->profile(\App\Filament\Auth\Perfil::class, isSimple: false)
            ->spa()
            ->databaseNotifications(false)
            ->discoverResources(in: app_path("Filament/$ns/Resources"), for: "App\\Filament\\$ns\\Resources")
            ->discoverPages(in: app_path("Filament/$ns/Pages"), for: "App\\Filament\\$ns\\Pages")
            ->discoverWidgets(in: app_path("Filament/$ns/Widgets"), for: "App\\Filament\\$ns\\Widgets")
            ->pages([Dashboard::class])
            ->resources(in_array($id, ['admin', 'dev'], true) ? [\App\Filament\Compartido\Correos\CorreoResource::class] : [])
            ->userMenuItems(\App\Filament\MenuPaneles::items($id))
            ->middleware([
                EncryptCookies::class,
                AddQueuedCookiesToResponse::class,
                StartSession::class,
                AuthenticateSession::class,
                ShareErrorsFromSession::class,
                PreventRequestForgery::class,
                SubstituteBindings::class,
                DisableBladeIconComponents::class,
                DispatchServingFilamentEvent::class,
            ])
            ->authMiddleware([Authenticate::class]);

        return $this->configurar($panel);
    }
}

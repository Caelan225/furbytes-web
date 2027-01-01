<?php

namespace App\Filament;

use Filament\Actions\Action;

// Enlaces del menú de usuario a los otros paneles de la cuenta (p. ej. una cuenta cliente y dev).
class MenuPaneles
{
    const NOMBRES = ['admin' => 'Panel de administración', 'cliente' => 'Panel de cliente', 'dev' => 'Panel de dev', 'tutor' => 'Panel de tutor'];
    const ICONOS = ['admin' => 'heroicon-o-shield-check', 'cliente' => 'heroicon-o-briefcase', 'dev' => 'heroicon-o-code-bracket', 'tutor' => 'heroicon-o-academic-cap'];

    public static function items(string $actual): array
    {
        $items = [];
        foreach (self::NOMBRES as $id => $nombre) {
            if ($id === $actual) {
                continue;
            }
            $items[] = Action::make("panel-$id")
                ->label($nombre)
                ->icon(self::ICONOS[$id])
                ->url(fn () => url("/portal/$id"))
                ->visible(fn () => auth()->user()?->tieneRol($id) ?? false);
        }
        $items[] = Action::make('sitio')->label('Ir a furbytes.xyz')->icon('heroicon-o-globe-alt')->url(fn () => url('/'));

        return $items;
    }
}

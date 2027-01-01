<?php

namespace App\Filament\Dev\Widgets;

use App\Support\Casos;
use App\Support\Devs;
use App\Support\Facturas;
use Filament\Widgets\StatsOverviewWidget;
use Filament\Widgets\StatsOverviewWidget\Stat;
use Illuminate\Support\Facades\DB;

class Resumen extends StatsOverviewWidget
{
    protected ?string $pollingInterval = null;

    protected function getStats(): array
    {
        $d = Devs::ficha();
        if (! $d) {
            return [Stat::make('Ficha de dev', 'Sin ficha')->description('Un administrador puede crearla desde Cuentas.')];
        }
        $menor = Casos::edad($d->fecha_nacimiento) < 18;
        $suma = fn ($estado) => DB::table('pagos_dev')->where('dev_id', $d->usuario_id)->where('estado', $estado)->selectRaw('moneda, SUM(monto) t')->groupBy('moneda')
            ->get()->map(fn ($x) => Facturas::formatear((int) $x->t, $x->moneda))->implode(' · ') ?: '$0';

        return [
            Stat::make('Estado', Casos::ESTADOS_DEV[$d->estado])
                ->description(match (true) {
                    $d->estado === 'postulando' => 'Estamos revisando tu postulación',
                    $menor && ! $d->consentimiento_en => 'Falta la autorización de tu tutor',
                    default => null,
                })->color($d->estado === 'aprobado' ? 'success' : 'warning'),
            Stat::make('Casos activos', Casos::activosDe($d->usuario_id).' / '.$d->max_casos)->url($d->estado === 'aprobado' ? \App\Filament\Dev\Resources\Casos\CasoResource::getUrl() : null),
            Stat::make('Por cobrar', $suma('pendiente'))->description('Pagado: '.$suma('pagado')),
            Stat::make('Correo furbytes', $d->correo_alias ? $d->correo_alias.'@'.Casos::DOMINIO : '—')->description(Casos::ESTADOS_CORREO[$d->correo_estado])
                ->url(\App\Filament\Dev\Pages\Correo::getUrl()),
        ];
    }
}

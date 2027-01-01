<?php

namespace App\Filament\Cliente\Widgets;

use App\Models\Caso;
use App\Models\Factura;
use App\Models\Servicio;
use App\Support\Casos;
use App\Support\Facturas;
use Filament\Widgets\StatsOverviewWidget;
use Filament\Widgets\StatsOverviewWidget\Stat;

class Resumen extends StatsOverviewWidget
{
    protected ?string $pollingInterval = null;

    protected function getStats(): array
    {
        $uid = auth()->id();
        $pendientes = Factura::where('cliente_id', $uid)->where('estado', 'pendiente')->withSum('pagos as pagado_sum', 'importe')->orderBy('fecha_vencimiento')->get();
        $saldo = $pendientes->groupBy('moneda')->map(fn ($fs, $m) => Facturas::formatear($fs->sum(fn ($f) => max(0, $f->total - (int) $f->pagado_sum)), $m))->implode(' · ');
        $proxima = $pendientes->first();
        $vencida = $proxima && $proxima->fecha_vencimiento < Facturas::hoy();

        return [
            Stat::make('Saldo pendiente', $saldo ?: '$0')->description($pendientes->count().' factura(s) por pagar')->color($pendientes->isEmpty() ? 'success' : 'warning')
                ->url(\App\Filament\Cliente\Resources\Facturas\FacturaResource::getUrl()),
            Stat::make('Próximo vencimiento', $proxima ? \Carbon\Carbon::parse($proxima->fecha_vencimiento)->format('d-m-Y') : '—')
                ->description($proxima ? Facturas::numeroTexto($proxima->numero).($vencida ? ' · vencida' : '') : 'nada pendiente')->color($vencida ? 'danger' : 'gray'),
            Stat::make('Servicios activos', (string) Servicio::where('cliente_id', $uid)->where('estado', 'activo')->count()),
            Stat::make('Casos abiertos', (string) Caso::where('cliente_id', $uid)->whereNotIn('estado', Casos::FINALES)->count())
                ->description(Caso::where('cliente_id', $uid)->where('estado', 'cotizado')->exists() ? 'tienes una cotización por responder' : null)
                ->url(\App\Filament\Cliente\Resources\Casos\CasoResource::getUrl()),
        ];
    }
}

<?php

namespace App\Filament\Admin\Widgets;

use App\Models\Caso;
use App\Models\Dev;
use App\Models\Factura;
use App\Models\Usuario;
use App\Support\Facturas;
use Filament\Widgets\StatsOverviewWidget;
use Filament\Widgets\StatsOverviewWidget\Stat;
use Illuminate\Support\Facades\DB;

// Resumen del escritorio: por cobrar, vencido, ingresos del mes, clientes y casos que esperan algo.
class Resumen extends StatsOverviewWidget
{
    protected static ?int $sort = 1;
    protected ?string $pollingInterval = null;

    private static function porMoneda($filas): string
    {
        return collect($filas)->filter(fn ($x) => $x->t > 0)->map(fn ($x) => Facturas::formatear((int) $x->t, $x->moneda))->implode(' · ') ?: '$0';
    }

    protected function getStats(): array
    {
        $hoy = Facturas::hoy();
        $saldo = fn ($q) => $q->selectRaw('facturas.moneda, SUM(facturas.total - COALESCE((SELECT SUM(importe) FROM pagos WHERE pagos.factura_id = facturas.id), 0)) t')
            ->where('estado', 'pendiente')->groupBy('facturas.moneda')->get();
        $pendientes = Factura::where('estado', 'pendiente')->count();
        $vencidas = Factura::where('estado', 'pendiente')->where('fecha_vencimiento', '<', $hoy)->count();
        $ingresos = DB::table('pagos')->join('facturas', 'facturas.id', '=', 'pagos.factura_id')
            ->whereRaw('substr(pagos.fecha, 1, 7) = ?', [substr($hoy, 0, 7)])->selectRaw('facturas.moneda, SUM(pagos.importe) t')->groupBy('facturas.moneda')->get();
        $clientes = Usuario::where('activo', true)->where(fn ($q) => $q->where('rol', 'cliente')->orWhereHas('rolesExtra', fn ($r) => $r->where('rol', 'cliente')))->count();

        return [
            Stat::make('Por cobrar', self::porMoneda($saldo(Factura::query())))->description("$pendientes factura(s) pendiente(s)")->color('warning')
                ->url(\App\Filament\Admin\Resources\Facturas\FacturaResource::getUrl()),
            Stat::make('Vencido', self::porMoneda($saldo(Factura::where('fecha_vencimiento', '<', $hoy))))->description("$vencidas factura(s) vencida(s)")
                ->color($vencidas ? 'danger' : 'gray'),
            Stat::make('Ingresos del mes', self::porMoneda($ingresos))->color('success'),
            Stat::make('Clientes activos', (string) $clientes),
            Stat::make('Casos por atender', (string) Caso::whereIn('estado', ['recibido', 'en_revision'])->count())
                ->description('nuevos o con entrega por revisar')->url(\App\Filament\Admin\Resources\Casos\CasoResource::getUrl()),
            Stat::make('Postulaciones de devs', (string) Dev::where('estado', 'postulando')->count())->url(\App\Filament\Admin\Resources\Devs\DevResource::getUrl()),
        ];
    }
}

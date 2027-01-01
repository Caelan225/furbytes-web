<?php

namespace App\Filament\Admin\Resources\Casos\Pages;

use App\Filament\Admin\Resources\Casos\CasoResource;
use App\Filament\Campos;
use App\Models\Caso;
use App\Support\Casos;
use App\Support\Facturas;
use Filament\Actions\Action;
use Filament\Actions\EditAction;
use Filament\Forms\Components\DatePicker;
use Filament\Forms\Components\Placeholder;
use Filament\Forms\Components\Radio;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\Toggle;
use Filament\Notifications\Notification;
use Filament\Resources\Pages\ViewRecord;

class VerCaso extends ViewRecord
{
    protected static string $resource = CasoResource::class;

    public function getTitle(): string
    {
        return "Caso #{$this->record->id}: {$this->record->titulo}";
    }

    private function ok(string $t): void
    {
        $this->record->refresh();
        Notification::make()->success()->title($t)->send();
    }

    protected function getHeaderActions(): array
    {
        /** @var Caso $c */
        $c = $this->record;

        return [
            Action::make('cotizar')->label($c->estado === 'cotizado' ? 'Cambiar cotización' : 'Cotizar')->icon('heroicon-o-calculator')
                ->visible(fn () => in_array($this->record->estado, Casos::COTIZABLES, true))
                ->fillForm(fn () => ['moneda' => $this->record->moneda, 'precio' => $this->record->precio, 'cotizacion' => $this->record->cotizacion,
                    'entrega_estimada' => $this->record->entrega_estimada])
                ->schema([
                    Campos::moneda(), Campos::importe('precio', 'Precio')->required(),
                    DatePicker::make('entrega_estimada')->label('Entrega estimada')->native(false)->displayFormat('d-m-Y')->minDate(now()),
                    Textarea::make('cotizacion')->label('Detalle para el cliente')->required()->maxLength(3000)->rows(5),
                ])
                ->action(function (array $data) {
                    Casos::cotizar($this->record, auth()->user(), (int) $data['precio'], $data['moneda'], $data['cotizacion'], $data['entrega_estimada'] ?? null);
                    $this->ok('Cotización enviada al cliente');
                }),
            Action::make('asignar')->label($c->asignado_a ? 'Reasignar' : 'Asignar')->icon('heroicon-o-user-plus')->color('primary')
                ->visible(fn () => in_array($this->record->estado, Casos::ACTIVOS, true))
                ->fillForm(fn () => ['usuario_id' => $this->record->asignado_a, 'instrucciones' => $this->record->instrucciones_dev])
                ->schema(function () {
                    $cand = collect(Casos::candidatos($this->record->id));

                    return [
                        Radio::make('usuario_id')->label('¿Quién lo hace?')->required()
                            ->options($cand->mapWithKeys(fn ($x) => [$x['id'] => ($x['tipo'] === 'admin' ? "{$x['nombre']} (admin)" : "{$x['nombre']} · {$x['porcentaje']}%")])->all())
                            ->descriptions($cand->mapWithKeys(fn ($x) => [$x['id'] => ($x['motivo'] ? "No disponible: {$x['motivo']}" : "{$x['activos']} caso(s) activo(s)")])->all())
                            ->disableOptionWhen(fn ($value) => ! ($cand->firstWhere('id', (int) $value)['disponible'] ?? false)),
                        Campos::importe('pago_dev', 'Pago al dev (vacío = según su porcentaje)'),
                        Textarea::make('instrucciones')->label('Instrucciones para el dev')->maxLength(3000)->rows(4)
                            ->helperText('El dev no ve los datos del cliente: incluye aquí lo que necesite saber.'),
                    ];
                })
                ->action(function (array $data) {
                    Casos::asignar($this->record, auth()->user(), (int) $data['usuario_id'], $data['pago_dev'] ?? null, $data['instrucciones'] ?? '');
                    $this->ok('Caso asignado');
                }),
            Action::make('entregar')->label('Entregar al cliente')->icon('heroicon-o-gift')->color('success')
                ->visible(fn () => in_array($this->record->estado, Casos::ACTIVOS, true))
                ->schema([
                    Textarea::make('mensaje')->label('Mensaje para el cliente')->required()->maxLength(3000)->rows(5),
                    Toggle::make('factura')->label('Crear un borrador de factura con el precio del caso')->default(fn () => ! $this->record->factura_id && $this->record->precio !== null)
                        ->visible(fn () => ! $this->record->factura_id),
                    Placeholder::make('aviso')->hiddenLabel()->content('Si trabajó un dev, queda un pago pendiente para él.'),
                ])
                ->action(function (array $data) {
                    $fid = Casos::entregar($this->record, auth()->user(), $data['mensaje'], (bool) ($data['factura'] ?? false));
                    $this->ok('Caso entregado'.($fid && ! $this->record->getOriginal('factura_id') ? ' (borrador de factura creado)' : ''));
                }),
            EditAction::make()->label('Editar')->color('gray'),
        ];
    }
}

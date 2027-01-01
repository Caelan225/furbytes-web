<?php

namespace App\Filament\Admin\Resources\Pagos;

use App\Filament\Admin\Resources\Facturas\FacturaResource;
use App\Filament\Admin\Resources\Pagos\Pages\ManagePagos;
use App\Filament\Campos;
use App\Models\Actividad;
use App\Models\Pago;
use App\Support\Facturas;
use Filament\Actions\Action;
use Filament\Notifications\Notification;
use Filament\Resources\Resource;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Filters\SelectFilter;
use Filament\Tables\Table;

// Historial de pagos recibidos. Se registran desde cada factura; aquí se consultan y, si hace falta, se borran.
class PagoResource extends Resource
{
    protected static ?string $model = Pago::class;
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-banknotes';
    protected static string|\UnitEnum|null $navigationGroup = 'Facturación';
    protected static ?int $navigationSort = 30;
    protected static ?string $modelLabel = 'pago';
    protected static ?string $pluralModelLabel = 'Pagos';

    public static function canCreate(): bool
    {
        return false;
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('fecha', 'desc')->modifyQueryUsing(fn ($query) => $query->with('factura.cliente'))
            ->columns([
                TextColumn::make('fecha')->date('d-m-Y')->sortable(),
                TextColumn::make('factura.numero')->label('Factura')->formatStateUsing(fn ($state) => Facturas::numeroTexto($state))
                    ->url(fn (Pago $p) => FacturaResource::getUrl('edit', ['record' => $p->factura_id])),
                TextColumn::make('factura.cliente.nombre')->label('Cliente')->searchable(),
                TextColumn::make('metodo')->label('Método')->formatStateUsing(fn ($state) => ucfirst($state)),
                TextColumn::make('referencia')->placeholder('—')->searchable(),
                TextColumn::make('importe')->alignEnd()->formatStateUsing(fn ($state, Pago $p) => Facturas::formatear((int) $state, $p->factura->moneda)),
            ])
            ->filters([
                SelectFilter::make('cliente')->label('Cliente')->options(fn () => Campos::clientes())->searchable()
                    ->query(fn ($query, array $data) => filled($data['value'] ?? null) ? $query->whereHas('factura', fn ($f) => $f->where('cliente_id', $data['value'])) : $query),
            ])
            ->recordActions([
                Action::make('borrar')->label('Borrar')->icon('heroicon-o-trash')->color('danger')->requiresConfirmation()
                    ->modalDescription('Si la factura estaba pagada vuelve a quedar pendiente.')
                    ->action(function (Pago $record) {
                        Facturas::borrarPago($record);
                        Actividad::registrar(auth()->id(), 'pago_borrado', 'factura', $record->factura_id, Facturas::formatear($record->importe, $record->factura->moneda));
                        Notification::make()->success()->title('Pago borrado')->send();
                    }),
            ]);
    }

    public static function getPages(): array
    {
        return ['index' => ManagePagos::route('/')];
    }
}

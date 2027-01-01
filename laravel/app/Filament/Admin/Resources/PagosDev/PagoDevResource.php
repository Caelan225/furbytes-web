<?php

namespace App\Filament\Admin\Resources\PagosDev;

use App\Filament\Admin\Resources\PagosDev\Pages\ManagePagosDev;
use App\Models\Actividad;
use App\Models\PagoDev;
use App\Support\Avisos;
use App\Support\Facturas;
use Filament\Actions\Action;
use Filament\Forms\Components\DatePicker;
use Filament\Forms\Components\TextInput;
use Filament\Notifications\Notification;
use Filament\Resources\Resource;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Filters\SelectFilter;
use Filament\Tables\Table;

// Lo que se debe a cada dev por los casos entregados.
class PagoDevResource extends Resource
{
    protected static ?string $model = PagoDev::class;
    protected static ?string $slug = 'pagos-dev';
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-wallet';
    protected static string|\UnitEnum|null $navigationGroup = 'Casos';
    protected static ?int $navigationSort = 30;
    protected static ?string $modelLabel = 'pago a dev';
    protected static ?string $pluralModelLabel = 'Pagos a devs';
    protected static ?string $navigationLabel = 'Pagos a devs';

    public static function canCreate(): bool
    {
        return false;
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('id', 'desc')->modifyQueryUsing(fn ($query) => $query->with(['dev.dev', 'caso']))
            ->columns([
                TextColumn::make('dev.dev.alias')->label('Dev')->searchable(),
                TextColumn::make('caso.titulo')->label('Caso')->description(fn (PagoDev $p) => "#{$p->caso_id}")->limit(40),
                TextColumn::make('monto')->alignEnd()->formatStateUsing(fn ($state, PagoDev $p) => Facturas::formatear((int) $state, $p->moneda)),
                TextColumn::make('estado')->badge()->formatStateUsing(fn ($state) => $state === 'pagado' ? 'Pagado' : 'Pendiente')
                    ->color(fn ($state) => $state === 'pagado' ? 'success' : 'warning'),
                TextColumn::make('pagado_en')->label('Pagado el')->date('d-m-Y')->placeholder('—'),
                TextColumn::make('referencia')->placeholder('—'),
            ])
            ->filters([SelectFilter::make('estado')->options(['pendiente' => 'Pendiente', 'pagado' => 'Pagado'])->default('pendiente')])
            ->recordActions([
                Action::make('pagar')->label('Marcar pagado')->icon('heroicon-o-check')->color('success')
                    ->visible(fn (PagoDev $p) => $p->estado === 'pendiente')
                    ->schema([
                        DatePicker::make('pagado_en')->label('Fecha')->default(fn () => Facturas::hoy())->required()->native(false)->displayFormat('d-m-Y'),
                        TextInput::make('referencia')->maxLength(120),
                    ])
                    ->action(function (PagoDev $record, array $data) {
                        abort_unless($record->fresh()->estado === 'pendiente', 409);
                        $record->update(['estado' => 'pagado', 'pagado_en' => $data['pagado_en'], 'referencia' => $data['referencia'] ?? '']);
                        Actividad::registrar(auth()->id(), 'pago_dev', 'caso', $record->caso_id, Facturas::formatear($record->monto, $record->moneda));
                        Avisos::aUsuario($record->dev, 'Pago registrado', ['Registramos un pago de '.Facturas::formatear($record->monto, $record->moneda)." por el caso #{$record->caso_id}."],
                            '/portal/dev/ganancias', 'Ver mis ganancias');
                        Notification::make()->success()->title('Pago marcado')->send();
                    }),
            ]);
    }

    public static function getPages(): array
    {
        return ['index' => ManagePagosDev::route('/')];
    }
}

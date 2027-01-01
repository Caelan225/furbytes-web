<?php

namespace App\Filament\Admin\Resources\Facturas;

use App\Filament\Admin\Resources\Facturas\Pages;
use App\Filament\Campos;
use App\Models\Factura;
use App\Models\Servicio;
use App\Support\Facturas;
use Filament\Actions\Action;
use Filament\Actions\EditAction;
use Filament\Forms\Components\DatePicker;
use Filament\Forms\Components\Placeholder;
use Filament\Forms\Components\Repeater;
use Filament\Forms\Components\Select;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Forms\Components\Toggle;
use Filament\Notifications\Notification;
use Filament\Resources\Resource;
use Filament\Schemas\Components\Utilities\Get;
use Filament\Schemas\Schema;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Filters\SelectFilter;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class FacturaResource extends Resource
{
    protected static ?string $model = Factura::class;
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-document-text';
    protected static string|\UnitEnum|null $navigationGroup = 'Facturación';
    protected static ?int $navigationSort = 20;
    protected static ?string $modelLabel = 'factura';
    protected static ?string $pluralModelLabel = 'Facturas';

    const COLORES = ['borrador' => 'gray', 'pendiente' => 'warning', 'vencida' => 'danger', 'pagada' => 'success', 'anulada' => 'gray'];
    const ETIQUETAS = ['borrador' => 'Borrador', 'pendiente' => 'Pendiente', 'vencida' => 'Vencida', 'pagada' => 'Pagada', 'anulada' => 'Anulada'];

    public static function canEdit(Model $record): bool
    {
        return in_array($record->estado, ['borrador', 'pendiente'], true);
    }

    public static function canDelete(Model $record): bool
    {
        return $record->estado === 'borrador';
    }

    public static function form(Schema $schema): Schema
    {
        $borrador = fn (?Model $record) => $record === null || $record->estado === 'borrador';

        return $schema->columns(3)->components([
            Select::make('cliente_id')->label('Cliente')->options(fn () => Campos::clientes())->searchable()->required()->live()
                ->disabled(fn (?Model $record) => ! $borrador($record))->columnSpan(2),
            Campos::moneda()->disabled(fn (?Model $record) => ! $borrador($record)),
            DatePicker::make('fecha_emision')->label('Emisión')->default(fn () => Facturas::hoy())->required()->native(false)->displayFormat('d-m-Y')
                ->disabled(fn (?Model $record) => ! $borrador($record)),
            DatePicker::make('fecha_vencimiento')->label('Vencimiento')->default(fn () => now()->addDays(7)->format('Y-m-d'))->required()
                ->native(false)->displayFormat('d-m-Y')->afterOrEqual('fecha_emision')
                ->validationMessages(['after_or_equal' => 'El vencimiento no puede ser anterior a la emisión.']),
            Placeholder::make('total_calc')->label('Total')->content(fn (Get $get) => Facturas::formatear(self::totalFormulario($get), $get('moneda') ?? 'CLP')),
            Repeater::make('lineas')->label('Líneas')->columnSpanFull()->minItems(1)->maxItems(100)->reorderable()->required()
                ->disabled(fn (?Model $record) => ! $borrador($record))->live()->defaultItems(1)->columns(12)
                ->schema([
                    TextInput::make('descripcion')->label('Descripción')->required()->maxLength(300)->columnSpan(5),
                    TextInput::make('cantidad')->numeric()->minValue(0.01)->maxValue(100000)->default(1)->required()->columnSpan(2),
                    Campos::importe('precio_unitario', 'Precio unitario', '../../moneda')->required()->live(onBlur: true)->columnSpan(3)
                        ->dehydrateStateUsing(fn ($state) => $state),
                    Select::make('servicio_id')->label('Servicio')->columnSpan(2)
                        ->options(fn (Get $get) => Servicio::where('cliente_id', $get('../../cliente_id') ?? 0)->pluck('nombre', 'id')),
                ]),
            Textarea::make('notas')->maxLength(2000)->columnSpanFull(),
            Toggle::make('emitir')->label('Emitir al guardar (asigna número y avisa al cliente)')->visible($borrador)->dehydrated(false)->columnSpanFull(),
        ]);
    }

    // Total en centésimas a partir del estado del formulario (los precios vienen como texto "15000,50").
    public static function totalFormulario(Get $get): int
    {
        $lineas = collect($get('lineas') ?? [])->map(fn ($l) => ['cantidad' => (float) ($l['cantidad'] ?? 0), 'precio_unitario' => Campos::aCentesimas($l['precio_unitario'] ?? null) ?? 0])->all();

        return Facturas::calcularTotales($lineas, $get('moneda') ?? 'CLP')['total'];
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('id', 'desc')
            ->modifyQueryUsing(fn (Builder $query) => $query->with('cliente')->withSum('pagos as pagado_sum', 'importe'))
            ->columns([
                TextColumn::make('numero')->label('N.º')->formatStateUsing(fn ($state) => Facturas::numeroTexto($state))->placeholder('Borrador')->sortable(),
                TextColumn::make('cliente.nombre')->label('Cliente')->searchable()->description(fn (Factura $f) => $f->cliente?->empresa),
                TextColumn::make('fecha_emision')->label('Emisión')->date('d-m-Y')->sortable(),
                TextColumn::make('fecha_vencimiento')->label('Vence')->date('d-m-Y')->sortable(),
                Campos::columnaImporte('total', 'Total'),
                TextColumn::make('saldo')->label('Saldo')->alignEnd()
                    ->state(fn (Factura $f) => $f->estado === 'pendiente' ? max(0, $f->total - (int) $f->pagado_sum) : null)
                    ->formatStateUsing(fn ($state, Factura $f) => Facturas::formatear($state, $f->moneda))->placeholder('—'),
                TextColumn::make('estado_efectivo')->label('Estado')->badge()->state(fn (Factura $f) => $f->estadoEfectivo())
                    ->formatStateUsing(fn ($state) => self::ETIQUETAS[$state])->color(fn ($state) => self::COLORES[$state]),
            ])
            ->filters([
                SelectFilter::make('estado')->options(self::ETIQUETAS)->query(fn (Builder $query, array $data) => match ($data['value'] ?? null) {
                    null, '' => $query,
                    'vencida' => $query->where('estado', 'pendiente')->where('fecha_vencimiento', '<', Facturas::hoy()),
                    'pendiente' => $query->where('estado', 'pendiente')->where('fecha_vencimiento', '>=', Facturas::hoy()),
                    default => $query->where('estado', $data['value']),
                }),
                SelectFilter::make('cliente_id')->label('Cliente')->options(fn () => Campos::clientes())->searchable(),
            ])
            ->recordActions([
                Action::make('ver')->label('Ver')->icon('heroicon-o-eye')->url(fn (Factura $f) => route('factura.ver', $f))->openUrlInNewTab(),
                EditAction::make(),
                ...self::acciones(),
            ]);
    }

    /** Acciones del ciclo de vida, compartidas por la tabla y la página de edición. */
    public static function acciones(): array
    {
        return [
            Action::make('emitir')->label('Emitir')->icon('heroicon-o-paper-airplane')->color('primary')->requiresConfirmation()
                ->modalDescription('Se asigna el número correlativo y se avisa al cliente por correo.')
                ->visible(fn (Factura $f) => $f->estado === 'borrador')
                ->action(function (Factura $record) {
                    Facturas::emitir($record);
                    Facturas::avisarEmitida($record);
                    Notification::make()->success()->title('Factura emitida: '.Facturas::numeroTexto($record->fresh()->numero))->send();
                }),
            Action::make('pago')->label('Registrar pago')->icon('heroicon-o-banknotes')->color('success')
                ->visible(fn (Factura $f) => $f->estado === 'pendiente')
                ->schema(fn (Factura $record) => [
                    Campos::importe('importe', 'Importe')->required()->default(fn () => Facturas::saldo($record))
                        ->helperText('Saldo: '.Facturas::formatear(Facturas::saldo($record), $record->moneda)),
                    ...self::camposPago(),
                ])
                ->action(function (Factura $record, array $data) {
                    Facturas::registrarPago($record, (int) $data['importe'], $data['fecha'], $data['metodo'], $data['referencia'] ?? '', $data['nota'] ?? '');
                    Facturas::avisarPago($record, (int) $data['importe']);
                    Notification::make()->success()->title('Pago registrado')->send();
                }),
            Action::make('pagada')->label('Marcar pagada')->icon('heroicon-o-check-circle')->color('success')
                ->visible(fn (Factura $f) => $f->estado === 'pendiente')
                ->modalDescription('Registra un pago por el saldo pendiente.')
                ->schema(self::camposPago())
                ->action(function (Factura $record, array $data) {
                    $saldo = Facturas::marcarPagada($record, $data['fecha'], $data['metodo'], $data['referencia'] ?? '', $data['nota'] ?? '');
                    Facturas::avisarPago($record, $saldo);
                    Notification::make()->success()->title('Factura pagada')->send();
                }),
            Action::make('anular')->label('Anular')->icon('heroicon-o-no-symbol')->color('danger')->requiresConfirmation()
                ->visible(fn (Factura $f) => $f->estado === 'pendiente')
                ->action(function (Factura $record) {
                    Facturas::anular($record);
                    Notification::make()->success()->title('Factura anulada')->send();
                }),
            Action::make('borrar')->label('Borrar borrador')->icon('heroicon-o-trash')->color('danger')->requiresConfirmation()
                ->visible(fn (Factura $f) => $f->estado === 'borrador')
                ->action(function (Factura $record) {
                    abort_unless($record->fresh()->estado === 'borrador', 409);
                    $record->delete();
                    Notification::make()->success()->title('Borrador borrado')->send();
                })->successRedirectUrl(fn () => self::getUrl()),
        ];
    }

    public static function camposPago(): array
    {
        return [
            DatePicker::make('fecha')->default(fn () => Facturas::hoy())->required()->native(false)->displayFormat('d-m-Y')->maxDate(now()->addDay()),
            Select::make('metodo')->label('Método')->options(array_combine(Facturas::METODOS_PAGO, array_map('ucfirst', Facturas::METODOS_PAGO)))->default('transferencia')->required(),
            TextInput::make('referencia')->maxLength(120),
            Textarea::make('nota')->maxLength(500),
        ];
    }

    public static function getPages(): array
    {
        return [
            'index' => Pages\ListFacturas::route('/'),
            'create' => Pages\CreateFactura::route('/crear'),
            'edit' => Pages\EditFactura::route('/{record}/editar'),
        ];
    }
}

<?php

namespace App\Filament\Admin\Resources\Casos;

use App\Filament\Admin\Resources\Casos\Pages;
use App\Filament\Admin\Resources\Casos\RelationManagers;
use App\Filament\Campos;
use App\Models\Caso;
use App\Support\Casos;
use App\Support\Facturas;
use Filament\Actions\ViewAction;
use Filament\Forms\Components\DatePicker;
use Filament\Forms\Components\Select;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Infolists\Components\TextEntry;
use Filament\Resources\Resource;
use Filament\Schemas\Components\Section;
use Filament\Schemas\Schema;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Filters\SelectFilter;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;

class CasoResource extends Resource
{
    protected static ?string $model = Caso::class;
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-briefcase';
    protected static string|\UnitEnum|null $navigationGroup = 'Casos';
    protected static ?int $navigationSort = 10;
    protected static ?string $modelLabel = 'caso';
    protected static ?string $pluralModelLabel = 'Casos';
    protected static ?string $recordTitleAttribute = 'titulo';

    public static function getNavigationBadge(): ?string
    {
        $n = Caso::whereIn('estado', ['recibido', 'en_revision'])->count();

        return $n ? (string) $n : null;
    }

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(2)->components([
            TextInput::make('titulo')->label('Título')->required()->maxLength(150)->columnSpanFull(),
            Textarea::make('descripcion')->label('Descripción')->required()->maxLength(5000)->rows(6)->columnSpanFull(),
            TextInput::make('tipo')->maxLength(80),
            TextInput::make('presupuesto')->label('Presupuesto del cliente')->maxLength(80),
            DatePicker::make('plazo')->native(false)->displayFormat('d-m-Y'),
            Select::make('estado')->options(Casos::ESTADOS)->required(),
            Textarea::make('enlaces')->label('Enlaces (uno por línea)')->rows(3)->columnSpanFull(),
            Textarea::make('notas_admin')->label('Notas internas')->maxLength(3000)->columnSpanFull(),
        ]);
    }

    public static function infolist(Schema $schema): Schema
    {
        $dinero = fn (Caso $c, $v) => Facturas::formatear($v === null ? null : (int) $v, $c->moneda);

        return $schema->columns(3)->components([
            Section::make('Pedido del cliente')->columnSpan(2)->columns(2)->schema([
                TextEntry::make('cliente.nombre')->label('Cliente')->formatStateUsing(fn ($state, Caso $c) => $c->cliente->getFilamentName().($c->cliente->empresa ? " ({$c->cliente->empresa})" : '')),
                TextEntry::make('creado_en')->label('Recibido')->dateTime('d-m-Y H:i', config('furbytes.zona')),
                TextEntry::make('tipo')->placeholder('—'),
                TextEntry::make('presupuesto')->label('Presupuesto del cliente')->placeholder('—'),
                TextEntry::make('plazo')->date('d-m-Y')->placeholder('—'),
                TextEntry::make('enlaces')->placeholder('—')->formatStateUsing(fn ($state) => nl2br(e($state)))->html(),
                TextEntry::make('descripcion')->label('Descripción')->columnSpanFull()->prose()->formatStateUsing(fn ($state) => nl2br(e($state)))->html(),
            ]),
            Section::make('Estado')->columnSpan(1)->schema([
                TextEntry::make('estado')->badge()->formatStateUsing(fn ($state) => Casos::ESTADOS[$state])->color(fn ($state) => Casos::COLORES[$state]),
                TextEntry::make('precio')->formatStateUsing(fn ($state, Caso $c) => $dinero($c, $state))->placeholder('Sin cotizar'),
                TextEntry::make('entrega_estimada')->label('Entrega estimada')->date('d-m-Y')->placeholder('—'),
                TextEntry::make('asignado')->label('Asignado a')->state(fn (Caso $c) => $c->dev ? ($c->dev->esAdmin() ? $c->dev->getFilamentName().' (admin)' : ($c->dev->dev?->alias ?? $c->dev->nombre)) : null)->placeholder('Nadie'),
                TextEntry::make('pago_dev')->label('Pago al dev')->formatStateUsing(fn ($state, Caso $c) => $dinero($c, $state))->placeholder('—'),
                TextEntry::make('factura_id')->label('Factura')->formatStateUsing(fn ($state, Caso $c) => Facturas::numeroTexto($c->factura?->numero))
                    ->url(fn (Caso $c) => $c->factura_id ? \App\Filament\Admin\Resources\Facturas\FacturaResource::getUrl('edit', ['record' => $c->factura_id]) : null)->placeholder('—'),
            ]),
            Section::make('Cotización e instrucciones')->columnSpanFull()->columns(2)->collapsible()
                ->visible(fn (Caso $c) => $c->cotizacion !== '' || $c->instrucciones_dev !== '' || $c->mensaje_entrega !== '' || $c->notas_admin !== '')->schema([
                    TextEntry::make('cotizacion')->label('Detalle de la cotización')->placeholder('—')->formatStateUsing(fn ($state) => nl2br(e($state)))->html(),
                    TextEntry::make('instrucciones_dev')->label('Instrucciones para el dev')->placeholder('—')->formatStateUsing(fn ($state) => nl2br(e($state)))->html(),
                    TextEntry::make('mensaje_entrega')->label('Mensaje de entrega')->placeholder('—')->formatStateUsing(fn ($state) => nl2br(e($state)))->html(),
                    TextEntry::make('notas_admin')->label('Notas internas')->placeholder('—')->formatStateUsing(fn ($state) => nl2br(e($state)))->html(),
                ]),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('actualizado_en', 'desc')
            ->modifyQueryUsing(fn (Builder $query) => $query->with(['cliente', 'dev.dev']))
            ->columns([
                TextColumn::make('id')->label('#')->sortable(),
                TextColumn::make('titulo')->label('Título')->searchable()->limit(50)->description(fn (Caso $c) => $c->cliente?->getFilamentName()),
                TextColumn::make('estado')->badge()->formatStateUsing(fn ($state) => Casos::ESTADOS[$state])->color(fn ($state) => Casos::COLORES[$state]),
                TextColumn::make('asignado')->label('Asignado')->state(fn (Caso $c) => $c->dev ? ($c->dev->dev?->alias ?? $c->dev->nombre) : null)->placeholder('—'),
                Campos::columnaImporte('precio', 'Precio'),
                TextColumn::make('actualizado_en')->label('Actualizado')->since()->sortable(),
            ])
            ->filters([
                SelectFilter::make('estado')->options(Casos::ESTADOS)->multiple(),
                SelectFilter::make('cliente_id')->label('Cliente')->options(fn () => Campos::clientes())->searchable(),
            ])
            ->recordActions([ViewAction::make()]);
    }

    public static function getRelations(): array
    {
        return [RelationManagers\MensajesRelationManager::class, RelationManagers\EntregasRelationManager::class];
    }

    public static function getPages(): array
    {
        return [
            'index' => Pages\ListCasos::route('/'),
            'view' => Pages\VerCaso::route('/{record}'),
            'edit' => Pages\EditCaso::route('/{record}/editar'),
        ];
    }
}

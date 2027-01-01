<?php

namespace App\Filament\Admin\Resources\Servicios;

use App\Filament\Admin\Resources\Servicios\Pages\ManageServicios;
use App\Filament\Campos;
use App\Models\Servicio;
use App\Support\Facturas;
use Filament\Actions\DeleteAction;
use Filament\Actions\EditAction;
use Filament\Forms\Components\DatePicker;
use Filament\Forms\Components\Select;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Resources\Resource;
use Filament\Schemas\Schema;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Filters\SelectFilter;
use Filament\Tables\Table;

// Servicios contratados por cada cliente (hosting, mantención, desarrollo...).
class ServicioResource extends Resource
{
    protected static ?string $model = Servicio::class;
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-server-stack';
    protected static string|\UnitEnum|null $navigationGroup = 'Facturación';
    protected static ?int $navigationSort = 10;
    protected static ?string $modelLabel = 'servicio';
    protected static ?string $pluralModelLabel = 'Servicios';

    const ESTADOS = ['activo' => 'Activo', 'pausado' => 'Pausado', 'cancelado' => 'Cancelado'];

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(2)->components([
            Select::make('cliente_id')->label('Cliente')->options(fn () => Campos::clientes())->searchable()->required()->columnSpanFull(),
            TextInput::make('nombre')->required()->maxLength(160)->columnSpanFull(),
            Textarea::make('descripcion')->label('Descripción')->maxLength(2000)->columnSpanFull(),
            Campos::importe('precio', 'Precio')->required(),
            Campos::moneda(),
            Select::make('periodicidad')->options(Facturas::PERIODICIDADES)->default('mensual')->required(),
            Select::make('estado')->options(self::ESTADOS)->default('activo')->required(),
            DatePicker::make('fecha_inicio')->label('Inicio')->default(fn () => Facturas::hoy())->required()->native(false)->displayFormat('d-m-Y'),
            DatePicker::make('proxima_renovacion')->label('Próxima renovación')->native(false)->displayFormat('d-m-Y')->afterOrEqual('fecha_inicio'),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('id', 'desc')->modifyQueryUsing(fn ($query) => $query->with('cliente'))
            ->columns([
                TextColumn::make('nombre')->searchable()->description(fn (Servicio $s) => $s->cliente?->getFilamentName()),
                Campos::columnaImporte('precio', 'Precio'),
                TextColumn::make('periodicidad')->formatStateUsing(fn ($state) => Facturas::PERIODICIDADES[$state] ?? $state),
                TextColumn::make('estado')->badge()->formatStateUsing(fn ($state) => self::ESTADOS[$state])
                    ->color(fn ($state) => match ($state) { 'activo' => 'success', 'pausado' => 'warning', default => 'gray' }),
                TextColumn::make('proxima_renovacion')->label('Renueva')->date('d-m-Y')->sortable()->placeholder('—'),
            ])
            ->filters([
                SelectFilter::make('cliente_id')->label('Cliente')->options(fn () => Campos::clientes())->searchable(),
                SelectFilter::make('estado')->options(self::ESTADOS),
            ])
            ->recordActions([EditAction::make(), DeleteAction::make()]);
    }

    public static function getPages(): array
    {
        return ['index' => ManageServicios::route('/')];
    }
}

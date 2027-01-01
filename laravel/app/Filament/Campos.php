<?php

namespace App\Filament;

use App\Support\Facturas;
use Filament\Forms\Components\Select;
use Filament\Forms\Components\TextInput;
use Filament\Tables\Columns\TextColumn;

// Campos y columnas comunes de los paneles.
class Campos
{
    // Importe guardado en centésimas y editado en la unidad de la moneda ("15000" o "15000,50").
    public static function importe(string $nombre, string $etiqueta, string $campoMoneda = 'moneda'): TextInput
    {
        return TextInput::make($nombre)->label($etiqueta)
            ->rule('regex:/^\d{1,12}([.,]\d{1,2})?$/')
            ->validationMessages(['regex' => 'Formato no válido (ej.: 15000 o 15000,50, sin puntos de miles).'])
            ->helperText('Sin puntos de miles.')
            ->prefix(fn ($get) => match ($get($campoMoneda) ?? 'CLP') { 'USD' => 'US$', 'EUR' => '€', default => '$' })
            ->formatStateUsing(fn ($state) => $state === null ? null : rtrim(rtrim(number_format($state / 100, 2, ',', ''), '0'), ','))
            ->dehydrateStateUsing(fn ($state) => self::aCentesimas($state));
    }

    public static function aCentesimas(mixed $state): ?int
    {
        if ($state === null || $state === '') {
            return null;
        }

        return (int) round(((float) str_replace(',', '.', (string) $state)) * 100);
    }

    public static function moneda(string $nombre = 'moneda'): Select
    {
        return Select::make($nombre)->label('Moneda')->options(array_combine(array_keys(Facturas::MONEDAS), array_keys(Facturas::MONEDAS)))
            ->default('CLP')->required()->live();
    }

    public static function columnaImporte(string $nombre, string $etiqueta, string $campoMoneda = 'moneda'): TextColumn
    {
        return TextColumn::make($nombre)->label($etiqueta)->alignEnd()
            ->formatStateUsing(fn ($state, $record) => Facturas::formatear($state === null ? null : (int) $state, $record->{$campoMoneda} ?? 'CLP'));
    }

    public static function clientes(): array
    {
        return \App\Models\Usuario::where(fn ($q) => $q->where('rol', 'cliente')->orWhereHas('rolesExtra', fn ($r) => $r->where('rol', 'cliente')))
            ->orderBy('nombre')->get()->mapWithKeys(fn ($u) => [$u->id => $u->getFilamentName().($u->empresa ? " ({$u->empresa})" : '')])->all();
    }
}

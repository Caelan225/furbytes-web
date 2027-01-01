<?php

namespace App\Filament\Dev\Resources\Casos\RelationManagers;

use App\Models\CasoEntrega;
use Filament\Resources\RelationManagers\RelationManager;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;

class EntregasRelationManager extends RelationManager
{
    protected static string $relationship = 'entregas';
    protected static ?string $title = 'Tus entregas';

    public function table(Table $table): Table
    {
        return $table->defaultSort('id', 'desc')->paginated(false)->columns([
            TextColumn::make('creado_en')->label('Enviada')->dateTime('d-m-Y H:i', config('furbytes.zona')),
            TextColumn::make('nota')->wrap()->formatStateUsing(fn ($state) => nl2br(e($state)))->html(),
            TextColumn::make('enlace')->url(fn (CasoEntrega $record) => $record->enlace ?: null)->openUrlInNewTab()->limit(40)->placeholder('—'),
            TextColumn::make('estado')->badge()->formatStateUsing(fn ($state) => ['pendiente' => 'En revisión', 'aprobada' => 'Aprobada', 'cambios' => 'Cambios pedidos'][$state])
                ->color(fn ($state) => ['pendiente' => 'warning', 'aprobada' => 'success', 'cambios' => 'danger'][$state]),
            TextColumn::make('comentario')->label('Comentario de furbytes')->wrap()->placeholder('—'),
        ])->emptyStateHeading('Aún no has enviado entregas');
    }
}

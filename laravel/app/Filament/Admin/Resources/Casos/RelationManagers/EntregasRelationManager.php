<?php

namespace App\Filament\Admin\Resources\Casos\RelationManagers;

use App\Models\CasoEntrega;
use App\Support\Casos;
use Filament\Actions\Action;
use Filament\Forms\Components\Radio;
use Filament\Forms\Components\Textarea;
use Filament\Notifications\Notification;
use Filament\Resources\RelationManagers\RelationManager;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;

// Entregas del dev, para aprobarlas o pedir cambios.
class EntregasRelationManager extends RelationManager
{
    protected static string $relationship = 'entregas';
    protected static ?string $title = 'Entregas del dev';

    public function isReadOnly(): bool
    {
        return false;
    }

    public function table(Table $table): Table
    {
        return $table->defaultSort('id', 'desc')->paginated(false)
            ->columns([
                TextColumn::make('creado_en')->label('Enviada')->dateTime('d-m-Y H:i', config('furbytes.zona')),
                TextColumn::make('nota')->wrap()->formatStateUsing(fn ($state) => nl2br(e($state)))->html(),
                TextColumn::make('enlace')->url(fn (CasoEntrega $e) => $e->enlace ?: null)->openUrlInNewTab()->limit(40)->placeholder('—'),
                TextColumn::make('estado')->badge()->formatStateUsing(fn ($state) => ['pendiente' => 'Por revisar', 'aprobada' => 'Aprobada', 'cambios' => 'Cambios pedidos'][$state])
                    ->color(fn ($state) => ['pendiente' => 'warning', 'aprobada' => 'success', 'cambios' => 'danger'][$state]),
                TextColumn::make('comentario')->wrap()->placeholder('—'),
            ])
            ->emptyStateHeading('Sin entregas')
            ->recordActions([
                Action::make('revisar')->label('Revisar')->icon('heroicon-o-clipboard-document-check')
                    ->visible(fn (CasoEntrega $e) => $e->estado === 'pendiente')
                    ->schema([
                        Radio::make('resultado')->options(['aprobar' => 'Aprobar', 'cambios' => 'Pedir cambios'])->default('aprobar')->required()->inline(),
                        Textarea::make('comentario')->label('Comentario para el dev')->maxLength(3000)->rows(4),
                    ])
                    ->action(function (CasoEntrega $record, array $data) {
                        Casos::revisarEntrega($record, auth()->user(), $data['resultado'] === 'aprobar', trim($data['comentario'] ?? ''));
                        Notification::make()->success()->title('Entrega revisada')->send();
                        $this->dispatch('refresh');
                    }),
            ]);
    }
}

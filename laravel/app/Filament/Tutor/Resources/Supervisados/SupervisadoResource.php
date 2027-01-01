<?php

namespace App\Filament\Tutor\Resources\Supervisados;

use App\Filament\Tutor\Resources\Supervisados\Pages\ManageSupervisados;
use App\Models\Caso;
use App\Models\Dev;
use App\Models\PagoDev;
use App\Support\Casos;
use App\Support\Devs;
use App\Support\Facturas;
use Filament\Actions\Action;
use Filament\Notifications\Notification;
use Filament\Resources\Resource;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;

// El tutor autoriza (o deja de autorizar) que un menor reciba trabajos, y ve sus casos y pagos.
class SupervisadoResource extends Resource
{
    protected static ?string $model = Dev::class;
    protected static ?string $slug = 'supervisados';
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-user-group';
    protected static ?string $modelLabel = 'persona a cargo';
    protected static ?string $pluralModelLabel = 'Personas a tu cargo';

    public static function getEloquentQuery(): Builder
    {
        return parent::getEloquentQuery()->where('tutor_id', auth()->id())->with('usuario');
    }

    public static function canCreate(): bool
    {
        return false;
    }

    public static function table(Table $table): Table
    {
        return $table->columns([
            TextColumn::make('usuario.nombre')->label('Nombre')->description(fn (Dev $record) => $record->alias),
            TextColumn::make('edad')->state(fn (Dev $record) => Casos::edad($record->fecha_nacimiento)),
            TextColumn::make('estado')->badge()->formatStateUsing(fn ($state) => Casos::ESTADOS_DEV[$state]),
            TextColumn::make('consentimiento_en')->label('Tu autorización')->badge()
                ->formatStateUsing(fn ($state) => $state ? 'Autorizado' : 'Sin autorizar')->color(fn ($state) => $state ? 'success' : 'warning')->placeholder('Sin autorizar'),
            TextColumn::make('limites')->label('Límites')->state(fn (Dev $record) => "{$record->max_casos} caso(s) · {$record->horas_semana} h/semana"),
            TextColumn::make('activos')->label('Casos activos')->state(fn (Dev $record) => Casos::activosDe($record->usuario_id)),
        ])
            ->emptyStateHeading('No tienes personas a tu cargo')
            ->recordActions([
                Action::make('autorizar')->label('Autorizar')->icon('heroicon-o-check')->color('success')->requiresConfirmation()
                    ->modalDescription('Autorizas que reciba trabajos pagados a través de furbytes, con los límites indicados.')
                    ->visible(fn (Dev $record) => ! $record->consentimiento_en)
                    ->action(function (Dev $record) {
                        Devs::consentimiento(auth()->user(), $record, true);
                        Notification::make()->success()->title('Autorización registrada')->send();
                    }),
                Action::make('retirar')->label('Retirar autorización')->icon('heroicon-o-x-mark')->color('danger')->requiresConfirmation()
                    ->visible(fn (Dev $record) => (bool) $record->consentimiento_en)
                    ->action(function (Dev $record) {
                        Devs::consentimiento(auth()->user(), $record, false);
                        Notification::make()->success()->title('Autorización retirada')->send();
                    }),
                Action::make('detalle')->label('Casos y pagos')->icon('heroicon-o-eye')->color('gray')->modalSubmitAction(false)
                    ->modalContent(fn (Dev $record) => view('tutor.detalle', [
                        'casos' => Caso::where('asignado_a', $record->usuario_id)->orderByDesc('actualizado_en')->get(['id', 'titulo', 'estado', 'pago_dev', 'moneda', 'actualizado_en']),
                        'pagos' => PagoDev::with('caso:id,titulo')->where('dev_id', $record->usuario_id)->orderByDesc('id')->get(),
                    ])),
            ]);
    }

    public static function getPages(): array
    {
        return ['index' => ManageSupervisados::route('/')];
    }
}

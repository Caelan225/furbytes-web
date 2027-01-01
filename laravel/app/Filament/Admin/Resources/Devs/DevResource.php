<?php

namespace App\Filament\Admin\Resources\Devs;

use App\Filament\Admin\Resources\Devs\Pages\ManageDevs;
use App\Models\Actividad;
use App\Models\Dev;
use App\Support\Avisos;
use App\Support\Casos;
use App\Support\CorreoDev;
use App\Support\Cuentas;
use App\Support\Facturas;
use Filament\Actions\Action;
use Filament\Actions\EditAction;
use Filament\Forms\Components\Select;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Forms\Components\Toggle;
use Filament\Notifications\Notification;
use Filament\Resources\Resource;
use Filament\Schemas\Components\Section;
use Filament\Schemas\Schema;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

class DevResource extends Resource
{
    protected static ?string $model = Dev::class;
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-code-bracket';
    protected static string|\UnitEnum|null $navigationGroup = 'Casos';
    protected static ?int $navigationSort = 20;
    protected static ?string $modelLabel = 'dev';
    protected static ?string $pluralModelLabel = 'Devs';
    protected static ?string $recordTitleAttribute = 'alias';

    public static function canCreate(): bool
    {
        return false; // Los devs llegan por /postular o desde Cuentas.
    }

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(3)->components([
            Section::make('Postulación')->columnSpanFull()->columns(2)->collapsible()->collapsed()->schema([
                Textarea::make('habilidades')->disabled(), Textarea::make('bio')->label('Sobre mí')->disabled(),
                TextInput::make('portafolio')->disabled(), TextInput::make('github')->label('GitHub')->disabled(),
                TextInput::make('disponibilidad')->disabled(), TextInput::make('fecha_nacimiento')->label('Nacimiento')->disabled(),
            ]),
            TextInput::make('alias')->required()->regex(Casos::REGEX_ALIAS_DEV)->unique(ignoreRecord: true),
            Select::make('estado')->options(Casos::ESTADOS_DEV)->required(),
            Toggle::make('activo')->label('Cuenta activa')->inline(false),
            TextInput::make('max_casos')->label('Casos activos máximos')->integer()->minValue(0)->maxValue(50)->required(),
            TextInput::make('horas_semana')->label('Horas por semana')->integer()->minValue(0)->maxValue(80)->required(),
            TextInput::make('porcentaje')->label('% del precio para el dev')->integer()->minValue(0)->maxValue(100)->suffix('%')->required(),
            Textarea::make('notas_admin')->label('Notas internas')->maxLength(3000)->columnSpanFull(),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table->defaultSort('creado_en', 'desc')->modifyQueryUsing(fn ($query) => $query->with(['usuario', 'tutor']))
            ->columns([
                TextColumn::make('alias')->searchable()->description(fn (Dev $d) => $d->usuario?->email),
                TextColumn::make('edad')->state(fn (Dev $d) => Casos::edad($d->fecha_nacimiento))
                    ->description(fn (Dev $d) => Casos::edad($d->fecha_nacimiento) < 18 ? ($d->consentimiento_en ? 'autorizado por tutor' : 'sin autorización') : null),
                TextColumn::make('estado')->badge()->formatStateUsing(fn ($state) => Casos::ESTADOS_DEV[$state])
                    ->color(fn ($state) => ['postulando' => 'info', 'aprobado' => 'success', 'rechazado' => 'danger', 'suspendido' => 'gray'][$state]),
                TextColumn::make('activos')->label('Casos activos')->state(fn (Dev $d) => Casos::activosDe($d->usuario_id).' / '.$d->max_casos),
                TextColumn::make('porcentaje')->suffix('%'),
                TextColumn::make('correo')->label('Correo')->state(fn (Dev $d) => $d->correo_alias ? $d->correo_alias.'@'.Casos::DOMINIO : null)
                    ->description(fn (Dev $d) => Casos::ESTADOS_CORREO[$d->correo_estado])->placeholder('—'),
                TextColumn::make('pendiente')->label('Por pagar')->state(fn (Dev $d) => DB::table('pagos_dev')->where('dev_id', $d->usuario_id)->where('estado', 'pendiente')
                    ->selectRaw('moneda, SUM(monto) t')->groupBy('moneda')->get()->map(fn ($x) => Facturas::formatear((int) $x->t, $x->moneda))->implode(' · ') ?: null)->placeholder('—'),
            ])
            ->recordActions([
                EditAction::make()
                    ->mutateRecordDataUsing(fn (array $data, Dev $record) => $data + ['activo' => (bool) $record->usuario->activo])
                    ->using(function (Dev $record, array $data) {
                        $antes = $record->estado;
                        $activo = (bool) $data['activo'];
                        unset($data['activo']);
                        DB::transaction(function () use ($record, $data, $activo, $antes) {
                            $record->update($data);
                            $record->usuario->update(['activo' => $activo]);
                            if (! $activo) {
                                Cuentas::borrarSesiones($record->usuario);
                            }
                            Actividad::registrar(auth()->id(), 'dev_editado', 'dev', $record->usuario_id, $data['estado'] !== $antes ? "$antes → {$data['estado']}" : '');
                        });
                        if ($data['estado'] !== $antes && in_array($data['estado'], ['aprobado', 'rechazado'], true)) {
                            $ok = $data['estado'] === 'aprobado';
                            Avisos::aUsuario($record->usuario, $ok ? '¡Tu postulación fue aprobada!' : 'Sobre tu postulación',
                                [$ok ? 'Ya eres parte del equipo de devs de furbytes. Te avisaremos cuando te asignemos un caso.'
                                    : 'Gracias por postular. Por ahora no podemos sumarte al equipo; puedes volver a intentarlo más adelante.'],
                                '/portal/dev', 'Ir a mi portal');
                        }

                        return $record;
                    }),
                Action::make('correo')->label('Correo')->icon('heroicon-o-at-symbol')
                    ->fillForm(fn (Dev $d) => ['estado' => $d->correo_estado, 'alias' => $d->correo_alias ?? mb_strtolower($d->alias)])
                    ->schema([
                        Select::make('estado')->options(Casos::ESTADOS_CORREO)->required(),
                        TextInput::make('alias')->label('Dirección')->suffix('@'.Casos::DOMINIO)->maxLength(32),
                    ])
                    ->modalDescription('Por ahora el reenvío en Cloudflare se configura a mano; aquí se guarda el estado.')
                    ->action(function (Dev $record, array $data) {
                        CorreoDev::cambiar(auth()->user(), $record, $data['estado'], $data['alias'] ?? null);
                        Notification::make()->success()->title('Correo actualizado')->send();
                    }),
            ]);
    }

    public static function getPages(): array
    {
        return ['index' => ManageDevs::route('/')];
    }
}

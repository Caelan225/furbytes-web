<?php

namespace App\Filament\Admin\Resources\Cuentas;

use App\Filament\Admin\Resources\Cuentas\Pages\ManageCuentas;
use App\Models\Actividad;
use App\Models\Dev;
use App\Models\Usuario;
use App\Support\Casos;
use App\Support\Cuentas;
use App\Support\Principal;
use App\Support\VerComo;
use Filament\Actions\Action;
use Filament\Actions\ActionGroup;
use Filament\Actions\EditAction;
use Filament\Forms\Components\CheckboxList;
use Filament\Forms\Components\DatePicker;
use Filament\Forms\Components\Select;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Forms\Components\Toggle;
use Filament\Notifications\Notification;
use Filament\Resources\Resource;
use Filament\Schemas\Components\Section;
use Filament\Schemas\Components\Utilities\Get;
use Filament\Schemas\Schema;
use Filament\Tables\Columns\IconColumn;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use STS\FilamentImpersonate\Actions\Impersonate;

// Todas las cuentas del portal. Todos los admins las ven y pueden "ver como"; solo el principal las edita.
class CuentaResource extends Resource
{
    protected static ?string $model = Usuario::class;
    protected static ?string $slug = 'cuentas';
    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-users';
    protected static string|\UnitEnum|null $navigationGroup = 'Portal';
    protected static ?int $navigationSort = 10;
    protected static ?string $modelLabel = 'cuenta';
    protected static ?string $pluralModelLabel = 'Cuentas';
    protected static ?string $recordTitleAttribute = 'nombre';

    public static function canCreate(): bool
    {
        return Principal::es(auth()->user());
    }

    public static function canEdit(Model $record): bool
    {
        return Principal::es(auth()->user());
    }

    public static function canDelete(Model $record): bool
    {
        return false; // El borrado va por la acción "Borrar", con sus reglas.
    }

    public static function form(Schema $schema): Schema
    {
        $nuevo = fn (?Model $record) => $record === null;
        $sinFicha = fn (Get $get, ?Model $record) => ($get('rol') === 'dev' || in_array('dev', $get('roles_extra') ?? [], true))
            && ! ($record && Dev::find($record->getKey()));

        return $schema->columns(2)->components([
            TextInput::make('nombre')->required()->maxLength(120),
            TextInput::make('email')->label('Correo')->email()->required()->maxLength(254)->unique('usuarios', 'email', ignoreRecord: true)
                ->validationMessages(['unique' => 'Ya existe una cuenta con ese correo.']),
            Select::make('rol')->label('Rol principal')->options(Cuentas::ROLES)->required()->default('cliente')->live(),
            CheckboxList::make('roles_extra')->label(fn (Get $get) => $get('rol') === 'admin' ? 'Ficha de dev (un admin ya tiene todos los roles)' : 'Roles adicionales')
                ->options(fn (Get $get) => $get('rol') === 'admin' ? ['dev' => 'Tener alias y correo de dev'] : collect(Cuentas::ROLES_EXTRA)->except($get('rol'))->all())
                ->columns(3)->live()
                ->afterStateHydrated(fn ($component, ?Model $record) => $record && $component->state($record->rolesExtra->pluck('rol')->all())),
            Section::make('Ficha de dev')->description('Hace falta para darle el rol de dev.')->columns(3)->columnSpanFull()
                ->visible($sinFicha)->schema([
                    TextInput::make('alias')->required()->regex(Casos::REGEX_ALIAS_DEV)->unique('devs', 'alias'),
                    DatePicker::make('fecha_nacimiento')->label('Fecha de nacimiento')->required()->native(false)->maxDate(now()),
                    Select::make('estado_dev')->label('Estado')->options(Casos::ESTADOS_DEV)->default('aprobado')->required(),
                ]),
            TextInput::make('empresa')->maxLength(120),
            TextInput::make('rut')->label('RUT')->maxLength(20),
            TextInput::make('telefono')->label('Teléfono')->tel()->maxLength(40),
            TextInput::make('direccion')->label('Dirección')->maxLength(300),
            Textarea::make('notas_admin')->label('Notas internas')->maxLength(2000)->columnSpanFull(),
            Toggle::make('activo')->default(true),
            Toggle::make('verificado')->label('Correo confirmado')->hidden($nuevo),
            TextInput::make('password')->label('Contraseña (opcional)')->password()->revealable()->minLength(10)->maxLength(200)
                ->helperText('Con contraseña la cuenta queda lista. Sin ella se envía una invitación por correo.')->visible($nuevo)->dehydrated(fn ($state) => filled($state)),
            Toggle::make('enviar_correo')->label('Enviar la invitación por correo')->default(true)->visible($nuevo),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table
            ->modifyQueryUsing(fn (Builder $query) => $query->with(['rolesExtra', 'dev'])
                ->orderByRaw("CASE rol WHEN 'admin' THEN 0 WHEN 'cliente' THEN 1 WHEN 'dev' THEN 2 ELSE 3 END")->orderByDesc('activo')->orderBy('nombre'))
            ->columns([
                TextColumn::make('nombre')->searchable()->description(fn (Usuario $u) => $u->email)
                    ->suffix(fn (Usuario $u) => Principal::es($u) ? ' ★' : null),
                TextColumn::make('email')->searchable()->hidden(),
                TextColumn::make('empresa')->searchable()->toggleable(isToggledHiddenByDefault: true),
                TextColumn::make('rol')->badge()->formatStateUsing(fn ($state) => Cuentas::ROLES[$state] ?? $state)
                    ->color(fn ($state) => match ($state) { 'admin' => 'danger', 'dev' => 'primary', 'tutor' => 'warning', default => 'gray' }),
                TextColumn::make('extra')->label('Otros roles')->state(fn (Usuario $u) => $u->rolesExtra->pluck('rol')->map(fn ($r) => Cuentas::ROLES[$r])->all())->badge()->color('gray'),
                TextColumn::make('dev.alias')->label('Alias')->searchable()->toggleable(),
                IconColumn::make('activo')->boolean(),
                IconColumn::make('verificado')->label('Confirmado')->boolean()->toggleable(),
                IconColumn::make('clave')->label('Con clave')->state(fn (Usuario $u) => $u->clave_hash !== null)->boolean()->toggleable(isToggledHiddenByDefault: true),
                TextColumn::make('creado_en')->label('Alta')->date('d-m-Y')->sortable()->toggleable(),
            ])
            ->recordActions([
                self::verComo(false), self::verComo(true),
                EditAction::make()->using(fn (Usuario $record, array $data) => Cuentas::actualizar(auth()->user(), $record, $data)),
                ActionGroup::make([
                    Action::make('clave')->label('Fijar contraseña')->icon('heroicon-o-key')
                        ->schema([TextInput::make('password')->label('Contraseña nueva')->password()->revealable()->required()->minLength(10)->maxLength(200)])
                        ->modalDescription('Cierra todas sus sesiones.')
                        ->action(function (Usuario $record, array $data) {
                            Cuentas::fijarClave(auth()->user(), $record, $data['password']);
                            Notification::make()->success()->title('Contraseña cambiada')->send();
                        }),
                    Action::make('enlace')->label(fn (Usuario $u) => $u->clave_hash ? 'Enviar enlace para restablecer' : 'Reenviar invitación')->icon('heroicon-o-envelope')
                        ->requiresConfirmation()->visible(fn (Usuario $u) => $u->activo)
                        ->action(function (Usuario $record) {
                            Cuentas::exigirPrincipal();
                            Cuentas::enviarEnlace($record);
                            Actividad::registrar(auth()->id(), 'enlace_enviado', 'usuario', $record->id);
                            Notification::make()->success()->title("Enlace enviado a {$record->email}")->send();
                        }),
                    Action::make('sesiones')->label('Cerrar sus sesiones')->icon('heroicon-o-arrow-right-start-on-rectangle')->requiresConfirmation()
                        ->action(function (Usuario $record) {
                            Cuentas::cerrarSesiones(auth()->user(), $record);
                            Notification::make()->success()->title('Sesiones cerradas')->send();
                        }),
                    Action::make('principal')->label('Hacer administrador principal')->icon('heroicon-o-star')->color('warning')
                        ->visible(fn (Usuario $u) => $u->esAdmin() && $u->activo && ! Principal::es($u))->requiresConfirmation()
                        ->modalDescription('Dejarás de ser el principal: solo esa cuenta podrá gestionar cuentas.')
                        ->action(function (Usuario $record) {
                            Cuentas::traspasarPrincipal(auth()->user(), $record);
                            Notification::make()->success()->title("{$record->nombre} es ahora el administrador principal")->send();
                        }),
                    Action::make('borrar')->label('Borrar')->icon('heroicon-o-trash')->color('danger')->requiresConfirmation()
                        ->modalDescription('Es definitivo. Las cuentas con facturas no se borran: desactívalas.')
                        ->action(function (Usuario $record) {
                            Cuentas::borrar(auth()->user(), $record);
                            Notification::make()->success()->title('Cuenta borrada')->send();
                        }),
                ])->visible(fn () => Principal::es(auth()->user())),
            ]);
    }

    // Dos variantes de "Ver como": solo lectura (cualquier escritura se rechaza) o lectura y escritura (queda auditada).
    private static function verComo(bool $escritura): Impersonate
    {
        return Impersonate::make($escritura ? 'ver_como_escritura' : 'ver_como')
            ->label($escritura ? 'Entrar con escritura' : 'Ver como')
            ->tooltip($escritura ? 'Entrar a su panel pudiendo hacer cambios (quedan registrados)' : 'Ver su panel en solo lectura')
            ->icon($escritura ? 'heroicon-o-pencil-square' : 'heroicon-o-eye')
            ->color($escritura ? 'warning' : 'gray')->iconButton()
            ->requiresConfirmation($escritura)
            ->redirectTo(fn (Usuario $record) => '/portal/'.Cuentas::panelId($record))
            ->backTo('/portal/admin/cuentas')->spa(false)
            ->before(function (Usuario $record) use ($escritura) {
                session([VerComo::CLAVE => $escritura]);
                Actividad::registrar(auth()->id(), 'ver_como', 'usuario', $record->id, "{$record->email} (".($escritura ? 'lectura y escritura' : 'solo lectura').')');
            });
    }

    public static function getPages(): array
    {
        return ['index' => ManageCuentas::route('/')];
    }
}

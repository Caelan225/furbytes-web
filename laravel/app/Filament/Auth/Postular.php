<?php

namespace App\Filament\Auth;

use App\Models\Actividad;
use App\Models\Dev;
use App\Models\Usuario;
use App\Support\Avisos;
use App\Support\Casos;
use App\Support\Cuentas;
use App\Support\Facturas;
use App\Support\Modulos;
use Filament\Auth\Pages\Register;
use Filament\Forms\Components\Checkbox;
use Filament\Forms\Components\DatePicker;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Schemas\Components\Utilities\Get;
use Filament\Schemas\Schema;
use Illuminate\Database\Eloquent\Model;
use SensitiveParameter;

// Postulación de desarrolladores (/postular). Crea una cuenta dev en estado "postulando": entra al portal de
// devs pero no recibe casos hasta que un admin la aprueba. Un menor solo postula con el módulo "menores"
// activo y con un tutor, que recibe una invitación para crear su cuenta y dar su autorización.
class Postular extends Register
{
    private ?array $tutor = null;

    public function mount(): void
    {
        abort_unless(Modulos::activo('postulacion'), 404, 'Las postulaciones están cerradas por ahora.');
        parent::mount();
    }

    public function getHeading(): string
    {
        return 'Postula como dev';
    }

    public function getSubheading(): ?string
    {
        return 'Trabaja en proyectos reales de clientes de furbytes. Revisamos cada postulación a mano.';
    }

    private function edad(?string $nacimiento): ?int
    {
        return $nacimiento ? Casos::edad($nacimiento, Facturas::hoy()) : null;
    }

    public function form(Schema $schema): Schema
    {
        return $schema->components([
            $this->getNameFormComponent()->label('Nombre'),
            $this->getEmailFormComponent(),
            TextInput::make('alias')->label('Alias (lo que verán de ti)')->required()->regex(Casos::REGEX_ALIAS_DEV)
                ->validationMessages(['regex' => 'Alias: de 2 a 30 caracteres, solo letras, números, puntos, guiones o guion bajo.']),
            DatePicker::make('fecha_nacimiento')->label('Fecha de nacimiento')->required()->native(false)->displayFormat('d-m-Y')->maxDate(now())->live(),
            TextInput::make('tutor_email')->label('Correo de tu madre, padre o tutor')->email()->required()->different('email')
                ->visible(fn (Get $get) => ($e = $this->edad($get('fecha_nacimiento'))) !== null && $e < 18 && Modulos::activo('menores'))
                ->helperText('Le pediremos su autorización para que puedas recibir trabajos.'),
            Textarea::make('habilidades')->label('¿Qué sabes hacer?')->required()->maxLength(1000),
            Textarea::make('bio')->label('Sobre ti')->maxLength(2000),
            TextInput::make('portafolio')->url()->maxLength(300),
            TextInput::make('github')->label('GitHub')->url()->maxLength(300),
            TextInput::make('disponibilidad')->placeholder('Ej.: tardes y fines de semana')->maxLength(200),
            $this->getPasswordFormComponent()->minLength(10)->maxLength(200),
            $this->getPasswordConfirmationFormComponent(),
            Checkbox::make('acepta')->label('Acepto que furbytes revise mi postulación y me contacte por correo.')->accepted(),
        ]);
    }

    protected function handleRegistration(#[SensitiveParameter] array $data): Model
    {
        $email = mb_strtolower(trim($data['email']));
        $alias = trim($data['alias']);
        $años = $this->edad($data['fecha_nacimiento']);
        if ($años < 0 || $años > 100) {
            throw Casos::error('data.fecha_nacimiento', 'Fecha de nacimiento: revisa la fecha.');
        }
        $menor = $años < 18;
        if ($menor && ! Modulos::activo('menores')) {
            throw Casos::error('data.fecha_nacimiento', 'Por ahora solo aceptamos postulaciones de mayores de 18 años. ¡Pronto abriremos para menores!');
        }
        $minima = (int) config('furbytes.edad_minima');
        if ($años < $minima) {
            throw Casos::error('data.fecha_nacimiento', "Debes tener al menos $minima años para postular.");
        }
        $tutorEmail = $menor ? mb_strtolower(trim((string) ($data['tutor_email'] ?? ''))) : null;
        if ($menor && ($tutorEmail === '' || $tutorEmail === $email)) {
            throw Casos::error('data.tutor_email', 'Indica un correo de tutor distinto del tuyo.');
        }
        $existente = Usuario::where('email', $email)->first();
        if ($existente && ($existente->verificado || $existente->rol !== 'dev')) {
            throw Casos::error('data.email', 'Ya existe una cuenta con ese correo. Inicia sesión o usa otro correo.');
        }
        $otro = Dev::where('alias', $alias)->first();
        if ($otro && $otro->usuario_id !== $existente?->id) {
            throw Casos::error('data.alias', 'Ese alias ya está en uso. Elige otro.');
        }

        $tutor = null;
        $tutorNuevo = false;
        if ($tutorEmail) {
            $tutor = Usuario::where('email', $tutorEmail)->first();
            if ($tutor && $tutor->rol !== 'tutor') {
                throw Casos::error('data.tutor_email', 'El correo del tutor ya tiene otro tipo de cuenta. Usa otro correo.');
            }
            if (! $tutor) {
                $tutor = Usuario::create(['email' => $tutorEmail, 'rol' => 'tutor', 'nombre' => '', 'verificado' => 0, 'activo' => true]);
                $tutorNuevo = true;
            }
        }

        // Una postulación que nunca se confirmó se reemplaza.
        $u = $existente ?? new Usuario(['email' => $email, 'rol' => 'dev', 'verificado' => 0, 'activo' => true]);
        $u->nombre = trim($data['name']);
        $u->password = $data['password'];
        $u->save();
        Dev::where('usuario_id', $u->id)->delete();
        Dev::create(['usuario_id' => $u->id, 'alias' => $alias, 'habilidades' => trim($data['habilidades']), 'bio' => trim((string) ($data['bio'] ?? '')),
            'portafolio' => $data['portafolio'] ?? '', 'github' => $data['github'] ?? '', 'disponibilidad' => trim((string) ($data['disponibilidad'] ?? '')),
            'fecha_nacimiento' => $data['fecha_nacimiento'], 'tutor_id' => $tutor?->id, 'max_casos' => $menor ? 1 : 2]);
        Actividad::registrar($u->id, 'postulacion_dev', 'dev', $u->id, $alias.($menor ? ' (menor de edad)' : ''));
        $this->tutor = $tutor ? ['usuario' => $tutor, 'nuevo' => $tutorNuevo, 'nombre' => $u->nombre, 'edad' => $años] : null;
        $this->avisar($u, $años, trim($data['habilidades']));

        return $u;
    }

    private function avisar(Usuario $u, int $años, string $habilidades): void
    {
        // Se difiere al final de la petición: si la transacción falla, no sale ningún correo.
        $tutor = $this->tutor;
        app()->terminating(function () use ($u, $años, $habilidades, $tutor) {
            if ($tutor) {
                $url = $tutor['nuevo'] ? Cuentas::enlace($tutor['usuario']) : url('/portal/tutor');
                Avisos::enviar($tutor['usuario']->email, 'Autorización para que tu hijo/a trabaje con furbytes', [
                    "{$tutor['nombre']} ({$tutor['edad']} años) postuló como desarrollador/a en furbytes e indicó este correo como el de su madre, padre o tutor.",
                    'furbytes recibe proyectos de clientes y los asigna a desarrolladores. Los menores de edad nunca tratan directamente con clientes: toda la comunicación pasa por nosotros.',
                    'Para que pueda recibir trabajos necesitamos tu autorización. Desde tu cuenta podrás darla o retirarla cuando quieras y ver sus proyectos y pagos.',
                ], '', null, $tutor['nuevo'] ? 'Crear mi cuenta de tutor' : 'Entrar a mi cuenta',
                    'Si no conoces a esta persona, ignora este mensaje: sin tu autorización no se le asignará ningún trabajo.', $url);
            }
            Avisos::aAdmins('Nueva postulación de dev: '.$u->dev?->alias, ["{$u->nombre} ($años años".($años < 18 ? ', menor de edad' : '').') postuló como dev.',
                'Habilidades: '.mb_substr($habilidades, 0, 300)], '/portal/admin/devs', 'Revisar postulación');
        });
    }
}

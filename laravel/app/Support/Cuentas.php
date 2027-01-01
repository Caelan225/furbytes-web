<?php

namespace App\Support;

use App\Models\Actividad;
use App\Models\Dev;
use App\Models\Usuario;
use App\Http\Responses\RespuestaLogin;
use Filament\Facades\Filament;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;

// Control de cuentas para el administrador principal (port de rutas/admin-usuarios.js).
class Cuentas
{
    const ROLES = ['admin' => 'Administrador', 'cliente' => 'Cliente', 'dev' => 'Dev', 'tutor' => 'Tutor'];
    const ROLES_EXTRA = ['cliente' => 'Cliente', 'dev' => 'Dev', 'tutor' => 'Tutor'];

    private static function error(string $campo, string $m): \Illuminate\Validation\ValidationException
    {
        return Casos::error($campo, $m);
    }

    public static function exigirPrincipal(): void
    {
        abort_unless(Principal::es(auth()->user()), 403, 'Solo el administrador principal puede gestionar cuentas.');
    }

    private static function rolesExtra(array $d, string $rol): array
    {
        if ($rol === 'admin') {
            return [];
        }

        return collect($d['roles_extra'] ?? [])->intersect(array_keys(self::ROLES_EXTRA))->reject(fn ($r) => $r === $rol)->unique()->sort()->values()->all();
    }

    private static function pideDev(array $d, string $rol, array $extra): bool
    {
        return $rol === 'dev' || in_array('dev', $extra, true) || ($rol === 'admin' && in_array('dev', $d['roles_extra'] ?? [], true));
    }

    private static function asegurarFichaDev(Usuario $u, array $d): void
    {
        if (Dev::find($u->id)) {
            return;
        }
        $alias = trim((string) ($d['alias'] ?? ''));
        if (! preg_match(Casos::REGEX_ALIAS_DEV, $alias)) {
            throw self::error('alias', 'Alias: de 2 a 30 caracteres, solo letras, números, puntos, guiones o guion bajo.');
        }
        if (empty($d['fecha_nacimiento'])) {
            throw self::error('fecha_nacimiento', 'Falta la fecha de nacimiento del dev.');
        }
        if (Dev::where('alias', $alias)->exists()) {
            throw self::error('alias', 'Ese alias ya está en uso.');
        }
        Dev::create(['usuario_id' => $u->id, 'alias' => $alias, 'habilidades' => '', 'fecha_nacimiento' => $d['fecha_nacimiento'],
            'estado' => $d['estado_dev'] ?? 'aprobado']);
    }

    private static function guardarRolesExtra(Usuario $u, array $roles): void
    {
        $u->rolesExtra()->delete();
        foreach ($roles as $r) {
            $u->rolesExtra()->create(['rol' => $r]);
        }
        $u->unsetRelation('rolesExtra');
    }

    private static function otrosAdminsActivos(int $excepto): int
    {
        return Usuario::where('rol', 'admin')->where('activo', true)->where('id', '<>', $excepto)->count();
    }

    public static function datos(array $d): array
    {
        return [
            'email' => mb_strtolower(trim($d['email'])), 'nombre' => trim($d['nombre']),
            ...collect(['empresa', 'rut', 'telefono', 'direccion', 'notas_admin'])->mapWithKeys(fn ($k) => [$k => trim((string) ($d[$k] ?? ''))])->all(),
        ];
    }

    public static function crear(Usuario $admin, array $d): Usuario
    {
        self::exigirPrincipal();
        $rol = $d['rol'];
        $extra = self::rolesExtra($d, $rol);
        $activo = (bool) ($d['activo'] ?? true);
        $clave = $d['password'] ?? null;
        $u = DB::transaction(function () use ($admin, $d, $rol, $extra, $activo, $clave) {
            $u = new Usuario(self::datos($d) + ['rol' => $rol, 'activo' => $activo, 'verificado' => $clave ? 1 : 0]);
            if ($clave) {
                $u->password = $clave;
            }
            $u->save();
            if (self::pideDev($d, $rol, $extra)) {
                self::asegurarFichaDev($u, $d);
            }
            self::guardarRolesExtra($u, $extra);
            Actividad::registrar($admin->id, 'cuenta_creada', 'usuario', $u->id, "$rol: {$u->email}");

            return $u;
        });
        if (! $clave && $activo && ($d['enviar_correo'] ?? true)) {
            self::enviarEnlace($u);
        }

        return $u;
    }

    public static function actualizar(Usuario $admin, Usuario $u, array $d): Usuario
    {
        self::exigirPrincipal();
        $antes = ['rol' => $u->rol, 'activo' => (bool) $u->activo, 'extra' => $u->rolesExtra->pluck('rol')->sort()->values()->all(), 'email' => $u->email];
        $rol = $d['rol'] ?? $u->rol;
        $activo = (bool) ($d['activo'] ?? $u->activo);
        $extra = self::rolesExtra($d, $rol);
        $yo = $u->id === $admin->id;
        if ($yo && $rol !== 'admin') {
            throw self::error('rol', 'No puedes quitarte el rol de administrador.');
        }
        if ($yo && ! $activo) {
            throw self::error('activo', 'No puedes desactivar tu propia cuenta.');
        }
        DB::transaction(function () use ($admin, $u, $d, $rol, $activo, $extra, $antes) {
            if ($antes['rol'] === 'admin' && ($rol !== 'admin' || ! $activo) && self::otrosAdminsActivos($u->id) === 0) {
                throw self::error('rol', 'Debe quedar al menos un administrador activo.');
            }
            if (self::pideDev($d, $rol, $extra)) {
                self::asegurarFichaDev($u, $d);
            }
            self::guardarRolesExtra($u, $extra);
            $u->fill(self::datos($d) + ['rol' => $rol, 'activo' => $activo, 'verificado' => (int) (bool) ($d['verificado'] ?? $u->verificado)])->save();
            if ($u->email !== $antes['email']) {
                DB::table('password_reset_tokens')->where('email', $antes['email'])->delete();
            }
            // Cambiar el rol o desactivar la cuenta cierra sus sesiones: nadie queda con permisos viejos.
            if (! $activo || $rol !== $antes['rol']) {
                self::borrarSesiones($u);
            }
            $cambios = array_filter([
                $rol !== $antes['rol'] ? "rol {$antes['rol']} → $rol" : '',
                $extra !== $antes['extra'] ? 'roles adicionales: '.(implode(', ', $extra) ?: 'ninguno') : '',
                $activo !== $antes['activo'] ? ($activo ? 'activada' : 'desactivada') : '',
            ]);
            Actividad::registrar($admin->id, 'cuenta_editada', 'usuario', $u->id, implode(', ', $cambios));
        });

        return $u;
    }

    public static function fijarClave(Usuario $admin, Usuario $u, string $clave): void
    {
        self::exigirPrincipal();
        if ($u->id === $admin->id) {
            throw self::error('password', 'Para tu propia contraseña usa "Mi perfil".');
        }
        DB::transaction(function () use ($admin, $u, $clave) {
            $u->password = $clave;
            $u->verificado = 1;
            $u->save();
            DB::table('password_reset_tokens')->where('email', $u->email)->delete();
            self::borrarSesiones($u);
            Actividad::registrar($admin->id, 'clave_fijada', 'usuario', $u->id);
        });
    }

    // Invitación (cuenta sin contraseña) o enlace para restablecerla, al panel que le corresponde.
    public static function enlace(Usuario $u): string
    {
        $token = Password::broker()->createToken($u);

        return Filament::getPanel(self::panelId($u))->getResetPasswordUrl($token, $u);
    }

    public static function panelId(Usuario $u): string
    {
        return collect(['admin', 'cliente', 'dev', 'tutor'])->first(fn ($p) => $u->tieneRol($p)) ?? 'cliente';
    }

    public static function enviarEnlace(Usuario $u): string
    {
        if (! $u->activo) {
            throw self::error('email', 'La cuenta está desactivada.');
        }
        $url = self::enlace($u);
        $horas = (int) config('auth.passwords.users.expire') / 60;
        if ($u->clave_hash) {
            Avisos::enviar($u->email, 'Restablece tu contraseña · furbytes', ['Te enviamos un enlace para elegir una contraseña nueva.'], $u->nombre,
                null, 'Elegir una contraseña nueva', "El enlace es de un solo uso y caduca en $horas horas. Si no lo pediste, ignora este mensaje.", $url);
        } else {
            $admin = $u->esAdmin();
            Avisos::enviar($u->email, $admin ? 'Tu cuenta de administrador en furbytes' : 'Tu cuenta en furbytes',
                [$admin ? 'Te han dado acceso como administrador al panel de furbytes.' : 'Te hemos creado una cuenta en el portal de furbytes. Ahí puedes ver tus servicios, facturas, pagos y casos.',
                    'Para empezar, elige tu contraseña:'], $u->nombre, null, 'Elegir mi contraseña', "El enlace es de un solo uso y caduca en $horas horas.", $url);
        }

        return $url;
    }

    public static function borrarSesiones(Usuario $u, ?string $excepto = null): void
    {
        DB::table('sessions')->where('user_id', $u->id)->when($excepto, fn ($q) => $q->where('id', '<>', $excepto))->delete();
        // Invalida también el "recordarme".
        DB::table('usuarios')->where('id', $u->id)->update(['remember_token' => Str::random(60)]);
    }

    public static function sesionesActivas(Usuario $u): int
    {
        return DB::table('sessions')->where('user_id', $u->id)->where('last_activity', '>', now()->subMinutes((int) config('session.lifetime'))->timestamp)->count();
    }

    public static function cerrarSesiones(Usuario $admin, Usuario $u): void
    {
        self::exigirPrincipal();
        self::borrarSesiones($u, $u->id === $admin->id ? session()->getId() : null);
        Actividad::registrar($admin->id, 'sesiones_cerradas', 'usuario', $u->id);
    }

    public static function traspasarPrincipal(Usuario $admin, Usuario $u): void
    {
        self::exigirPrincipal();
        if (! $u->esAdmin() || ! $u->activo) {
            throw self::error('principal', 'El principal debe ser un administrador activo.');
        }
        Principal::fijar($u);
        Actividad::registrar($admin->id, 'principal_traspasado', 'usuario', $u->id, $u->email);
    }

    // Borrado definitivo, solo para cuentas sin facturas (para esas, desactívalas).
    public static function borrar(Usuario $admin, Usuario $u): void
    {
        self::exigirPrincipal();
        if ($u->id === $admin->id) {
            throw self::error('cuenta', 'No puedes borrar tu propia cuenta.');
        }
        if (Principal::es($u)) {
            throw self::error('cuenta', 'No se puede borrar al administrador principal.');
        }
        if ($u->facturas()->exists()) {
            throw self::error('cuenta', 'Esta cuenta tiene facturas: desactívala en vez de borrarla.');
        }
        DB::transaction(function () use ($admin, $u) {
            if ($u->esAdmin() && self::otrosAdminsActivos($u->id) === 0) {
                throw self::error('cuenta', 'Debe quedar al menos un administrador activo.');
            }
            self::borrarSesiones($u);
            $detalle = "{$u->rol}: {$u->email}";
            $u->delete();
            Actividad::registrar($admin->id, 'cuenta_borrada', 'usuario', null, $detalle);
        });
    }
}

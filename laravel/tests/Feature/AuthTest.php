<?php

use App\Filament\Auth\Entrar;
use App\Models\Usuario;
use App\Support\Cuentas;
use Filament\Auth\Pages\PasswordReset\ResetPassword;
use Filament\Facades\Filament;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Livewire\Livewire;

beforeEach(fn () => Filament::setCurrentPanel('cliente'));

// Hash scrypt con el formato de la app Node (N=16384, r=8, p=1), calculado aquí con libsodium.
function hashNode(string $clave): string
{
    $sal = random_bytes(16);
    $ffi = FFI::cdef('int crypto_pwhash_scryptsalsa208sha256_ll(const char *passwd, size_t passwdlen, const char *salt, size_t saltlen, uint64_t N, uint32_t r, uint32_t p, uint8_t *buf, size_t buflen);',
        PHP_OS_FAMILY === 'Windows' ? dirname(PHP_BINARY).'/libsodium.dll' : (getenv('LIBSODIUM_PATH') ?: 'libsodium.so.23'));
    $buf = $ffi->new('uint8_t[64]');
    $ffi->crypto_pwhash_scryptsalsa208sha256_ll($clave, strlen($clave), $sal, 16, 16384, 8, 1, $buf, 64);

    return 'scrypt$16384$8$1$'.base64_encode($sal).'$'.base64_encode(FFI::string($buf, 64));
}

it('entra con una contraseña scrypt heredada y la convierte a bcrypt', function () {
    $u = cuenta('cliente');
    DB::table('usuarios')->where('id', $u->id)->update(['clave_hash' => hashNode('clave-vieja-node')]);
    Livewire::test(Entrar::class)->fillForm(['email' => strtoupper($u->email), 'password' => 'mala'])->call('authenticate')->assertHasFormErrors(['email']);
    Livewire::test(Entrar::class)->fillForm(['email' => strtoupper($u->email), 'password' => 'clave-vieja-node'])->call('authenticate')->assertHasNoFormErrors();
    expect(auth()->id())->toBe($u->id)->and($u->fresh()->clave_hash)->toStartWith('$2y$');
})->skip(fn () => ! extension_loaded('ffi'), 'sin FFI');

it('contraseña incorrecta, usuario inexistente o desactivado: mismo error', function () {
    $u = cuenta('cliente');
    $i = cuenta('cliente', ['activo' => false]);
    foreach ([[$u->email, 'mala-clave'], ['nadie@prueba.test', 'clave-de-prueba-123'], [$i->email, 'clave-de-prueba-123']] as [$e, $p]) {
        Livewire::test(Entrar::class)->fillForm(['email' => $e, 'password' => $p])->call('authenticate')->assertHasFormErrors(['email']);
    }
    expect(auth()->check())->toBeFalse();
});

it('tras varios intentos fallidos limita el acceso', function () {
    $u = cuenta('cliente');
    foreach (range(1, 5) as $i) {
        Livewire::test(Entrar::class)->fillForm(['email' => $u->email, 'password' => 'mala'])->call('authenticate');
    }
    Livewire::test(Entrar::class)->fillForm(['email' => $u->email, 'password' => 'clave-de-prueba-123'])->call('authenticate');
    expect(auth()->check())->toBeFalse();
});

it('flujo de invitación: elegir contraseña confirma el correo, el enlace es de un solo uso y cierra otras sesiones', function () {
    Mail::fake();
    $u = Usuario::create(['email' => 'invitado@prueba.test', 'nombre' => 'Invitado', 'rol' => 'cliente', 'verificado' => 0, 'activo' => true]);
    DB::table('sessions')->insert(['id' => 'vieja', 'user_id' => $u->id, 'payload' => '', 'last_activity' => time()]);
    $token = Password::broker()->createToken($u);
    Livewire::test(ResetPassword::class, ['email' => $u->email, 'token' => $token])
        ->fillForm(['password' => 'mi-clave-nueva-1', 'passwordConfirmation' => 'mi-clave-nueva-1'])->call('resetPassword')->assertHasNoFormErrors();
    $u->refresh();
    expect(Hash::check('mi-clave-nueva-1', $u->clave_hash))->toBeTrue()->and((bool) $u->verificado)->toBeTrue()
        ->and(DB::table('sessions')->where('id', 'vieja')->exists())->toBeFalse();
    Livewire::test(ResetPassword::class, ['email' => $u->email, 'token' => $token])
        ->fillForm(['password' => 'otra-clave-nueva', 'passwordConfirmation' => 'otra-clave-nueva'])->call('resetPassword');
    expect(Hash::check('otra-clave-nueva', $u->fresh()->clave_hash))->toBeFalse();
});

it('enlace caducado: rechazado', function () {
    $u = cuenta('cliente');
    $token = Password::broker()->createToken($u);
    $this->travel((int) config('auth.passwords.users.expire') + 1)->minutes();
    Livewire::test(ResetPassword::class, ['email' => $u->email, 'token' => $token])
        ->fillForm(['password' => 'mi-clave-nueva-1', 'passwordConfirmation' => 'mi-clave-nueva-1'])->call('resetPassword');
    expect(Hash::check('mi-clave-nueva-1', $u->fresh()->clave_hash))->toBeFalse();
});

it('tras entrar, cada rol va a su panel', function () {
    foreach (['admin' => '/portal/admin', 'cliente' => '/portal/cliente', 'tutor' => '/portal/tutor'] as $rol => $destino) {
        $u = cuenta($rol);
        auth()->logout();
        Livewire::test(Entrar::class)->fillForm(['email' => $u->email, 'password' => 'clave-de-prueba-123'])->call('authenticate')->assertRedirect(url($destino));
    }
});

<?php

namespace App\Seguridad;

use FFI;
use Illuminate\Hashing\BcryptHasher;
use Normalizer;

// bcrypt para las contraseñas nuevas, y verificación de las heredadas de la app Node
// ("scrypt$N$r$p$sal$hash", normalizadas NFKC). PHP no trae scrypt con parámetros N/r/p, así que se usa
// crypto_pwhash_scryptsalsa208sha256_ll de libsodium por FFI. needsRehash() es verdadero para las scrypt:
// Laravel las convierte a bcrypt en el primer inicio de sesión correcto.
class HasherFurbytes extends BcryptHasher
{
    private static ?FFI $sodium = null;

    public function check(#[\SensitiveParameter] $value, $hashedValue, array $options = []): bool
    {
        if (is_string($hashedValue) && str_starts_with($hashedValue, 'scrypt$')) {
            return self::verificarScrypt((string) $value, $hashedValue);
        }
        if ($hashedValue === null || $hashedValue === '') {
            return false;
        }

        return parent::check($value, $hashedValue, $options);
    }

    public function needsRehash($hashedValue, array $options = []): bool
    {
        return str_starts_with((string) $hashedValue, 'scrypt$') || parent::needsRehash($hashedValue, $options);
    }

    public function info($hashedValue): array
    {
        if (str_starts_with((string) $hashedValue, 'scrypt$')) {
            return ['algo' => 'scrypt', 'algoName' => 'scrypt', 'options' => []];
        }

        return parent::info($hashedValue);
    }

    public static function verificarScrypt(string $clave, string $guardado): bool
    {
        $partes = explode('$', $guardado);
        if (count($partes) !== 6) {
            return false;
        }
        [, $n, $r, $p, $salB64, $hashB64] = $partes;
        $sal = base64_decode($salB64, true);
        $esperado = base64_decode($hashB64, true);
        if ($sal === false || $esperado === false || $esperado === '' || ! ctype_digit($n.$r.$p)) {
            return false;
        }
        // Límites de los parámetros que usaba la app Node (N=2^15, r=8, p=1), con margen.
        if ((int) $n > 1 << 20 || (int) $r > 32 || (int) $p > 16) {
            return false;
        }
        $clave = Normalizer::normalize($clave, Normalizer::FORM_KC);
        $largo = strlen($esperado);
        $ffi = self::sodium();
        $buf = $ffi->new("uint8_t[$largo]");
        $rc = $ffi->crypto_pwhash_scryptsalsa208sha256_ll(
            $clave, strlen($clave), $sal, strlen($sal), (int) $n, (int) $r, (int) $p, $buf, $largo);

        return $rc === 0 && hash_equals($esperado, FFI::string($buf, $largo));
    }

    private static function sodium(): FFI
    {
        if (self::$sodium) {
            return self::$sodium;
        }
        $cdef = 'int crypto_pwhash_scryptsalsa208sha256_ll(const char *passwd, size_t passwdlen, const char *salt, size_t saltlen, uint64_t N, uint32_t r, uint32_t p, uint8_t *buf, size_t buflen);';
        $candidatas = array_filter([config('furbytes.libsodium'), PHP_OS_FAMILY === 'Windows' ? dirname(PHP_BINARY).'/libsodium.dll' : null,
            'libsodium.so.26', 'libsodium.so.23', 'libsodium.so']);
        $error = null;
        foreach ($candidatas as $lib) {
            try {
                return self::$sodium = FFI::cdef($cdef, $lib);
            } catch (\Throwable $e) {
                $error = $e;
            }
        }
        throw new \RuntimeException('No se pudo cargar libsodium para verificar contraseñas heredadas.', 0, $error);
    }
}

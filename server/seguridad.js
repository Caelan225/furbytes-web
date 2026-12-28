// Contraseñas (scrypt), tokens aleatorios y cabeceras de seguridad HTTP.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);

// N=2^15, r=8 => ~32 MiB por cálculo. Los parámetros se guardan con el hash,
// así que se pueden subir más adelante sin romper las contraseñas existentes.
const PARAMS = { N: 32768, r: 8, p: 1 };
const MAXMEM = 128 * 1024 * 1024;
const LONGITUD = 64;

export async function hashClave(clave) {
  const sal = crypto.randomBytes(16);
  const hash = await scrypt(clave.normalize('NFKC'), sal, LONGITUD, { ...PARAMS, maxmem: MAXMEM });
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, sal.toString('base64'), hash.toString('base64')].join('$');
}

export async function verificarClave(clave, guardado) {
  if (typeof clave !== 'string' || typeof guardado !== 'string') return false;
  const partes = guardado.split('$');
  if (partes.length !== 6 || partes[0] !== 'scrypt') return false;
  const [, N, r, p, salB64, hashB64] = partes;
  const esperado = Buffer.from(hashB64, 'base64');
  if (esperado.length === 0) return false;
  const obtenido = await scrypt(clave.normalize('NFKC'), Buffer.from(salB64, 'base64'), esperado.length, {
    N: Number(N), r: Number(r), p: Number(p), maxmem: MAXMEM,
  });
  return obtenido.length === esperado.length && crypto.timingSafeEqual(obtenido, esperado);
}

export function tokenAleatorio(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256(texto) {
  return crypto.createHash('sha256').update(String(texto)).digest('hex');
}

// Comparación en tiempo constante de dos cadenas (también si tienen distinta longitud).
export function igualSeguro(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}

// IP del cliente. Con trust proxy, req.ip sale de X-Forwarded-For; si se define
// IP_HEADER (p. ej. cf-connecting-ip) se usa esa cabecera.
export function ipCliente(req, config) {
  if (config.ipHeader) {
    const valor = req.get(config.ipHeader);
    if (valor) return valor.split(',')[0].trim().slice(0, 64);
  }
  return req.ip || 'desconocida';
}

// Cabeceras de seguridad para todo el sitio (páginas estáticas incluidas).
// CSP sin 'unsafe-inline': ni scripts ni estilos en línea.
export function cabecerasSeguridad(config) {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
  const fijas = {
    'Content-Security-Policy': csp,
    'X-Frame-Options': 'SAMEORIGIN',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
  if (config.cookieSegura) fijas['Strict-Transport-Security'] = 'max-age=15552000';
  return (req, res, next) => {
    res.set(fijas);
    next();
  };
}

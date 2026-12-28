// Configuración leída de variables de entorno. Todo tiene un valor por defecto
// pensado para producción (Coolify, detrás de Traefik y Cloudflare).
import path from 'node:path';

function booleano(valor, porDefecto) {
  if (valor === undefined || valor === '') return porDefecto;
  return /^(1|true|si|sí|yes|on)$/i.test(String(valor).trim());
}

function numero(valor, porDefecto, { min = 0 } = {}) {
  if (valor === undefined || valor === '') return porDefecto;
  const n = Number(valor);
  return Number.isFinite(n) && n >= min ? n : porDefecto;
}

// TRUST_PROXY: "true" (por defecto), "false", un número de saltos o una lista de IP/subredes.
function trustProxy(valor) {
  if (valor === undefined || valor === '') return true;
  if (/^(true|false)$/i.test(valor)) return valor.toLowerCase() === 'true';
  if (/^\d+$/.test(valor)) return Number(valor);
  return valor;
}

function origen(url) {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    throw new Error(`PUBLIC_URL no es una URL válida: ${url}`);
  }
}

export function leerConfig(env = process.env) {
  const dataDir = env.DATA_DIR || '/data';
  // El TLS termina en Cloudflare y el tráfico interno (cloudflared -> Traefik -> contenedor) es HTTP,
  // así que no se usa req.secure: en producción la cookie es Secure siempre; fuera de
  // producción se puede desactivar con COOKIE_SECURE=false (solo para desarrollo local).
  const cookieSegura = env.NODE_ENV === 'production' ? true : booleano(env.COOKIE_SECURE, true);
  const cookieDominio = (env.COOKIE_DOMAIN || '').trim() || null;
  // Prefijos de cookie: "__Host-" exige Secure, Path=/ y SIN Domain; con COOKIE_DOMAIN
  // usamos "__Secure-". En desarrollo (sin Secure) no se puede usar ningún prefijo.
  let cookieNombre = 'furbytes_sesion';
  if (cookieSegura) cookieNombre = cookieDominio ? '__Secure-furbytes_sesion' : '__Host-furbytes_sesion';

  return {
    puerto: numero(env.PORT, 80),
    dataDir,
    rutaDb: env.DB_PATH || path.join(dataDir, 'portal.db'),
    cookieSegura,
    cookieDominio,
    cookieNombre,
    trustProxy: trustProxy(env.TRUST_PROXY),
    // Cabecera de la que leer la IP real (p. ej. "cf-connecting-ip" detrás de Cloudflare).
    ipHeader: (env.IP_HEADER || '').trim().toLowerCase() || null,
    // URL pública del sitio: enlaces de invitación y redirecciones. No se deduce de la petición
    // (X-Forwarded-Proto puede llegar como "http" aunque el visitante use HTTPS).
    publicUrl: origen(env.PUBLIC_URL || 'https://www.furbytes.xyz'),
    // Dominio cuyas URL se aceptan como destino "next" tras iniciar sesión (y sus subdominios).
    dominioNext: (env.NEXT_DOMAIN || 'furbytes.xyz').trim().toLowerCase().replace(/^\./, ''),
    sesionHoras: numero(env.SESSION_HOURS, 12, { min: 1 }),
    invitacionHoras: numero(env.INVITE_HOURS, 168, { min: 1 }),
    restablecerHoras: numero(env.RESET_HOURS, 24, { min: 1 }),
    zona: env.ZONA_HORARIA || 'America/Santiago',
    facturaInicial: numero(env.FACTURA_INICIAL, 1, { min: 1 }),
    limites: {
      loginIp: { max: numero(env.LOGIN_MAX_IP, 20, { min: 1 }), ventanaMin: 15 },
      loginEmail: { max: numero(env.LOGIN_MAX_EMAIL, 5, { min: 1 }), ventanaMin: 15 },
      enlaces: { max: 20, ventanaMin: 15 },
      claveActual: { max: 5, ventanaMin: 15 },
      registroIp: { max: numero(env.REGISTRO_MAX_IP, 5, { min: 1 }), ventanaMin: 60 },
    },
    emisor: {
      nombre: env.EMISOR_NOMBRE || 'furbytes',
      rut: env.EMISOR_RUT || '',
      correo: env.EMISOR_CORREO || 'xnicolasvegacl@proton.me',
      web: env.EMISOR_WEB || 'furbytes.xyz',
      direccion: env.EMISOR_DIRECCION || '',
      nota: env.NOTA_FACTURA ?? 'Documento de cobro. No constituye un documento tributario electrónico (SII).',
    },
    // Registro público de clientes (REGISTRO_ABIERTO=0 lo desactiva).
    registroAbierto: env.REGISTRO_ABIERTO !== '0',
    adminEmail: env.ADMIN_EMAIL || '',
    adminPassword: env.ADMIN_PASSWORD || '',
  };
}

// Sesiones en el servidor, cookie de sesión, protección CSRF y control de roles.
import { sha256, tokenAleatorio, igualSeguro, ipCliente } from './seguridad.js';
import { ErrorHttp } from './validar.js';

export function leerCookies(cabecera) {
  const cookies = {};
  if (!cabecera) return cookies;
  for (const parte of cabecera.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    const nombre = parte.slice(0, i).trim();
    if (!nombre || nombre in cookies) continue; // ante duplicados, vale la primera
    let valor = parte.slice(i + 1).trim();
    if (valor.startsWith('"') && valor.endsWith('"')) valor = valor.slice(1, -1);
    try {
      cookies[nombre] = decodeURIComponent(valor);
    } catch {
      cookies[nombre] = valor;
    }
  }
  return cookies;
}

// HttpOnly + SameSite=Lax siempre; Secure configurable (COOKIE_SECURE=false solo en desarrollo).
// Con COOKIE_DOMAIN (p. ej. ".furbytes.xyz") la cookie vale también en los subdominios,
// necesario para proteger panel.furbytes.xyz con forward-auth.
export function opcionesCookie(config) {
  const opciones = { httpOnly: true, secure: config.cookieSegura, sameSite: 'lax', path: '/' };
  if (config.cookieDominio) opciones.domain = config.cookieDominio;
  return opciones;
}

export function crearSesion(db, config, usuarioId, req) {
  const token = tokenAleatorio();
  const csrf = tokenAleatorio();
  const ahora = Date.now();
  db.prepare(`INSERT INTO sesiones (id, usuario_id, csrf, creada_en, expira_en, ip, agente) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(sha256(token), usuarioId, csrf, ahora, ahora + config.sesionHoras * 3_600_000,
      ipCliente(req, config), String(req.get('user-agent') || '').slice(0, 300));
  return { token, csrf };
}

export function borrarSesion(db, id) {
  db.prepare('DELETE FROM sesiones WHERE id = ?').run(id);
}

export function borrarSesionesDe(db, usuarioId, { excepto = null } = {}) {
  if (excepto) db.prepare('DELETE FROM sesiones WHERE usuario_id = ? AND id <> ?').run(usuarioId, excepto);
  else db.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(usuarioId);
}

// Lee la cookie y, si la sesión es válida, rellena req.sesion y req.usuario.
// Una sola consulta por clave primaria (también la usa el forward-auth, que debe ser barato).
// Roles efectivos de una cuenta: el principal más los adicionales. Un admin tiene además todos los demás.
export const TODOS_LOS_ROLES = ['admin', 'cliente', 'dev', 'tutor'];
export function rolesDe(db) {
  const extra = db.prepare('SELECT rol FROM usuario_roles WHERE usuario_id = ?');
  return (u) => (u.rol === 'admin' ? [...TODOS_LOS_ROLES] : [...new Set([u.rol, ...extra.all(u.id).map((r) => r.rol)])]);
}

export function middlewareSesion(db, config) {
  const consulta = db.prepare(`
    SELECT s.id, s.csrf, s.expira_en, s.como_usuario_id, s.como_escritura, u.id AS uid, u.email, u.rol, u.nombre, u.activo
    FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
    WHERE s.id = ?`);
  const consultaUsuario = db.prepare('SELECT id, email, rol, nombre, activo FROM usuarios WHERE id = ?');
  const roles = rolesDe(db);
  return (req, res, next) => {
    req.sesion = null;
    req.usuario = null;
    req.suplantador = null;
    const token = leerCookies(req.headers.cookie)[config.cookieNombre];
    if (token && token.length <= 100) {
      const id = sha256(token);
      const fila = consulta.get(id);
      if (fila && fila.expira_en > Date.now() && fila.activo === 1) {
        req.sesion = { id, csrf: fila.csrf };
        const yo = { id: fila.uid, email: fila.email, rol: fila.rol, nombre: fila.nombre };
        yo.roles = roles(yo);
        req.usuario = yo;
        // "Ver como": un admin navega como otra cuenta (que no sea admin), en solo lectura o con escritura.
        const otro = fila.como_usuario_id && fila.rol === 'admin' ? consultaUsuario.get(fila.como_usuario_id) : null;
        if (otro && otro.activo === 1 && otro.rol !== 'admin') {
          req.suplantador = { ...yo, escritura: fila.como_escritura === 1 };
          req.usuario = { id: otro.id, email: otro.email, rol: otro.rol, nombre: otro.nombre };
          req.usuario.roles = roles(req.usuario);
        }
      } else if (fila) {
        borrarSesion(db, id);
      }
    }
    next();
  };
}

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

function origenPermitido(origen, req, config) {
  if (config.publicUrl && origen === config.publicUrl) return true;
  try {
    const host = new URL(origen).host;
    // Host lo conserva Traefik; X-Forwarded-Host por si algún proxy lo reescribe.
    return host === req.get('host') || host === (req.get('x-forwarded-host') || '').split(',')[0].trim();
  } catch {
    return false;
  }
}

// CSRF en todas las peticiones que modifican datos:
//  1) Sec-Fetch-Site y Origin deben ser del mismo sitio;
//  2) el cuerpo debe ser JSON (un formulario de otro sitio no puede enviarlo sin preflight CORS);
//  3) con sesión, la cabecera X-CSRF-Token debe coincidir con el token de la sesión.
export function protegerCsrf(config) {
  return (req, res, next) => {
    if (METODOS_SEGUROS.has(req.method)) return next();
    const sitio = req.get('sec-fetch-site');
    if (sitio && sitio !== 'same-origin') throw new ErrorHttp(403, 'Petición rechazada: origen no permitido.');
    const origen = req.get('origin');
    if (origen && !origenPermitido(origen, req, config)) throw new ErrorHttp(403, 'Petición rechazada: origen no permitido.');
    if (!req.is('application/json')) throw new ErrorHttp(415, 'Se esperaba un cuerpo JSON.');
    if (req.sesion && !igualSeguro(req.get('x-csrf-token') || '', req.sesion.csrf)) {
      throw new ErrorHttp(403, 'Token CSRF no válido. Recarga la página e inténtalo de nuevo.');
    }
    next();
  };
}

export function requiereSesion(req, res, next) {
  if (!req.usuario) throw new ErrorHttp(401, 'Inicia sesión para continuar.');
  next();
}

export function requiereRol(rol) {
  return (req, res, next) => {
    if (!req.usuario) throw new ErrorHttp(401, 'Inicia sesión para continuar.');
    if (!(req.usuario.roles ?? [req.usuario.rol]).includes(rol)) throw new ErrorHttp(403, 'No tienes permiso para acceder a esto.');
    next();
  };
}

// Destino "next" tras iniciar sesión: solo URL absolutas del dominio configurado
// (furbytes.xyz y sus subdominios), para no crear una redirección abierta.
export function validarNext(valor, config) {
  if (typeof valor !== 'string' || !valor || valor.length > 2000) return null;
  let url;
  try {
    url = new URL(valor);
  } catch {
    return null;
  }
  const protocolos = config.cookieSegura ? ['https:'] : ['https:', 'http:'];
  if (!protocolos.includes(url.protocol) || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  const dominio = config.dominioNext;
  if (host !== dominio && !host.endsWith(`.${dominio}`)) return null;
  return url.href;
}

// GET /portal/api/forward-auth — lo llama el middleware forwardAuth de Traefik antes de cada
// petición al panel de Coolify. 200 si hay sesión de admin; si no, 302 al login con ?next=.
export function forwardAuth(config) {
  const login = `${config.publicUrl}/portal/`;
  return (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (req.usuario?.rol === 'admin') {
      res.set('X-Auth-User', req.usuario.email);
      return res.status(200).end();
    }
    // Detrás de Cloudflare Tunnel X-Forwarded-Proto puede valer "http" aunque el visitante use
    // HTTPS. Se usa el protocolo de PUBLIC_URL (https en producción), nunca X-Forwarded-Proto.
    const proto = new URL(config.publicUrl).protocol.replace(':', '');
    const host = (req.get('x-forwarded-host') || '').split(',')[0].trim();
    const uri = req.get('x-forwarded-uri') || '/';
    const original = host ? validarNext(`${proto}://${host}${uri.startsWith('/') ? uri : `/${uri}`}`, config) : null;
    res.redirect(302, original ? `${login}?next=${encodeURIComponent(original)}` : login);
  };
}

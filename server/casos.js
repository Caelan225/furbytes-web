// Portal de casos: estados, reglas de devs (edad, límites, correo @furbytes.xyz) y registro de actividad.
import { ErrorHttp } from './validar.js';
import { correoAviso } from './plantillas-correo.js';

export const ESTADOS_CASO = ['recibido', 'evaluacion', 'cotizado', 'aceptado', 'en_desarrollo', 'en_revision', 'entregado', 'cerrado', 'rechazado', 'cancelado'];
// Casos que ocupan al dev asignado (cuentan para su límite de casos activos).
export const ESTADOS_ACTIVOS = ['aceptado', 'en_desarrollo', 'en_revision'];
// Estados finales: ya no se mueven salvo que el admin los cambie a mano.
export const ESTADOS_FINALES = ['entregado', 'cerrado', 'rechazado', 'cancelado'];
export const ESTADOS_DEV = ['postulando', 'aprobado', 'rechazado', 'suspendido'];
export const ESTADOS_CORREO = ['sin_solicitar', 'solicitado', 'activo', 'desactivado'];

// Direcciones que nunca se asignan a un dev.
const RESERVADOS = new Set([
  'admin', 'administrador', 'abuse', 'postmaster', 'hostmaster', 'webmaster', 'root', 'info', 'hola', 'contacto',
  'soporte', 'support', 'ventas', 'facturas', 'facturacion', 'pagos', 'no-responder', 'noreply', 'no-reply',
  'security', 'seguridad', 'privacidad', 'legal', 'furbytes', 'equipo', 'team', 'dev', 'devs', 'mail', 'correo',
]);

export const DOMINIO_CORREO_DEV = 'furbytes.xyz';

export function aliasCorreo(v, campo = 'Correo @furbytes.xyz', { reservados = false } = {}) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9._-]{0,30}[a-z0-9])?$/.test(s) || /[._-]{2}/.test(s)) {
    throw new ErrorHttp(400, `${campo}: usa de 2 a 32 letras, números, puntos o guiones (sin acentos ni espacios).`);
  }
  if (s.length < 2) throw new ErrorHttp(400, `${campo}: mínimo 2 caracteres.`);
  if (!reservados && RESERVADOS.has(s)) throw new ErrorHttp(400, `${campo}: esa dirección está reservada.`);
  return s;
}

// Alias público del dev (lo único que ve un cliente, si es que ve algo).
export function aliasDev(v) {
  const s = String(v ?? '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{1,29}$/.test(s)) {
    throw new ErrorHttp(400, 'Alias: de 2 a 30 caracteres, solo letras, números, puntos, guiones o guion bajo.');
  }
  return s;
}

// Edad cumplida en años a partir de AAAA-MM-DD, respecto de "hoy" (AAAA-MM-DD).
export function edad(nacimiento, hoy) {
  const [a, m, d] = nacimiento.split('-').map(Number);
  const [ha, hm, hd] = hoy.split('-').map(Number);
  let e = ha - a;
  if (hm < m || (hm === m && hd < d)) e -= 1;
  return e;
}

export function registrar(db, usuarioId, accion, { entidad = '', id = null, detalle = '' } = {}) {
  db.prepare('INSERT INTO actividad (usuario_id, accion, entidad, entidad_id, detalle) VALUES (?, ?, ?, ?, ?)')
    .run(usuarioId ?? null, accion, entidad, id, String(detalle).slice(0, 500));
}

export function correosAdmins(db) {
  return db.prepare(`SELECT email FROM usuarios WHERE rol = 'admin' AND activo = 1`).all().map((u) => u.email);
}

// Casos activos de un usuario (para el límite de carga de cada dev).
export function casosActivos(db, usuarioId, exceptoCaso = 0) {
  return db.prepare(`SELECT COUNT(*) AS n FROM casos WHERE asignado_a = ? AND id <> ? AND estado IN (${ESTADOS_ACTIVOS.map(() => '?').join(',')})`)
    .get(usuarioId, exceptoCaso, ...ESTADOS_ACTIVOS).n;
}

export function mensajes(db, casoId, canal) {
  return db.prepare(`
    SELECT m.id, m.texto, m.creado_en, m.canal, u.rol AS autor_rol,
           CASE WHEN u.rol = 'admin' THEN 'furbytes' WHEN u.rol = 'dev' THEN COALESCE(d.alias, 'dev') ELSE u.nombre END AS autor
    FROM caso_mensajes m LEFT JOIN usuarios u ON u.id = m.autor_id LEFT JOIN devs d ON d.usuario_id = m.autor_id
    WHERE m.caso_id = ? AND m.canal = ? ORDER BY m.creado_en, m.id`).all(casoId, canal);
}

export function entregas(db, casoId) {
  return db.prepare(`
    SELECT e.id, e.nota, e.enlace, e.estado, e.comentario, e.creado_en, e.revisado_en, d.alias AS dev_alias
    FROM caso_entregas e LEFT JOIN devs d ON d.usuario_id = e.dev_id
    WHERE e.caso_id = ? ORDER BY e.creado_en DESC, e.id DESC`).all(casoId);
}

// Valida una URL http(s) opcional (enlaces de entrega, portafolio, etc.).
export function urlOpcional(v, campo) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (s.length > 500) throw new ErrorHttp(400, `${campo}: máximo 500 caracteres.`);
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
  } catch {
    throw new ErrorHttp(400, `${campo}: debe ser un enlace que empiece con https://`);
  }
  return s;
}

// Envía un aviso por correo si hay SMTP configurado. "para" puede ser un correo o una lista.
export function avisar({ correo, config }, para, { nombre = '', asunto, parrafos, ruta = null, boton = 'Abrir el portal', nota = null }) {
  if (!correo?.configurado) return false;
  const destinos = (Array.isArray(para) ? para : [para]).filter(Boolean);
  const url = ruta ? `${config.publicUrl}${ruta}` : null;
  for (const d of destinos) {
    correo.enviar({ para: d, ...correoAviso({ nombre, asunto, parrafos, boton: url ? { texto: boton, url } : null, nota }, config) });
  }
  return destinos.length > 0;
}

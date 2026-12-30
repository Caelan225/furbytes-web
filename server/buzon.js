// Webmail de las cuentas @furbytes.xyz (devs y admins).
// Recibir: Email Routing de Cloudflare → Worker "furbytes-correo" → POST /api/correo/entrante (correo crudo).
// Enviar: SMTP (Resend) con remitente alias@furbytes.xyz.
import express from 'express';
import crypto from 'node:crypto';
import PostalMime from './vendor/postal-mime/postal-mime.js';
import { ErrorHttp, texto, id as validarId, opcion } from './validar.js';
import { transaccion } from './db.js';
import { igualSeguro } from './seguridad.js';
import { DOMINIO_CORREO_DEV } from './casos.js';

export const NOMBRE_WORKER = 'furbytes-correo';
const MAX_ENTRANTE = 25 * 1024 * 1024;
const MAX_ADJUNTOS_SALIENTES = 10 * 1024 * 1024;
const MAX_ENVIOS_DIA = 100;
const CARPETAS = ['entrada', 'enviados', 'papelera'];

// ------------------------------------------------------------------ ajustes del correo
export function ajuste(db, clave) {
  return db.prepare('SELECT valor FROM ajustes WHERE clave = ?').get(clave)?.valor ?? null;
}
export function fijarAjuste(db, clave, valor) {
  db.prepare(`INSERT INTO ajustes (clave, valor) VALUES (?, ?)
    ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`).run(clave, String(valor));
}
export const workerInstalado = (db) => ajuste(db, 'correo.worker') === '1';
export function secretoEntrante(db) {
  let s = ajuste(db, 'correo.secreto');
  if (!s) {
    s = crypto.randomBytes(32).toString('base64url');
    fijarAjuste(db, 'correo.secreto', s);
  }
  return s;
}

// ------------------------------------------------------------------ buzones
// Dirección activa de una cuenta: la de su ficha de dev (si está activa) o la de admin.
export function buzonDe(db, usuarioId) {
  const d = db.prepare(`SELECT correo_alias AS alias FROM devs WHERE usuario_id = ? AND correo_estado = 'activo' AND correo_alias IS NOT NULL`).get(usuarioId);
  if (d) return d.alias;
  return db.prepare(`SELECT b.alias FROM buzones b JOIN usuarios u ON u.id = b.usuario_id WHERE b.usuario_id = ? AND u.rol = 'admin'`).get(usuarioId)?.alias ?? null;
}

export function duenoDe(db, alias) {
  const a = String(alias).toLowerCase();
  const d = db.prepare(`SELECT d.usuario_id AS id FROM devs d JOIN usuarios u ON u.id = d.usuario_id
    WHERE d.correo_alias = ? AND d.correo_estado = 'activo' AND u.activo = 1`).get(a);
  if (d) return d.id;
  return db.prepare(`SELECT b.usuario_id AS id FROM buzones b JOIN usuarios u ON u.id = b.usuario_id
    WHERE b.alias = ? AND u.rol = 'admin' AND u.activo = 1`).get(a)?.id ?? null;
}

// Una dirección no puede estar en dos cuentas (devs y admins comparten el espacio de nombres).
export function aliasLibre(db, alias, usuarioId) {
  const usado = db.prepare('SELECT 1 AS si FROM devs WHERE correo_alias = ? AND usuario_id <> ?').get(alias, usuarioId)
    || db.prepare('SELECT 1 AS si FROM buzones WHERE alias = ? AND usuario_id <> ?').get(alias, usuarioId);
  if (usado) throw new ErrorHttp(409, 'Esa dirección ya la tiene otra cuenta.');
}

const direccionCompleta = (alias) => `${alias}@${DOMINIO_CORREO_DEV}`;
const lista = (dirs) => (dirs || []).map((d) => d.address).filter(Boolean).join(', ');

// ------------------------------------------------------------------ recepción
export async function guardarEntrante(db, usuarioId, crudo) {
  const m = await PostalMime.parse(crudo);
  return transaccion(db, () => {
    const id = Number(db.prepare(`INSERT INTO correos (usuario_id, carpeta, origen, de, de_nombre, para, cc, responder_a, asunto, texto, html,
        message_id, en_respuesta_a, referencias, tamano, fecha)
      VALUES (?, 'entrada', 'entrada', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      usuarioId, m.from?.address || '', m.from?.name || '', lista(m.to), lista(m.cc), lista(m.replyTo),
      (m.subject || '').slice(0, 500), (m.text || '').slice(0, 1_000_000), m.html ? m.html.slice(0, 2_000_000) : null,
      m.messageId || null, m.inReplyTo || null, (m.references || '').slice(0, 4000), crudo.byteLength,
      fechaValida(m.date)).lastInsertRowid);
    const ins = db.prepare('INSERT INTO correo_adjuntos (correo_id, nombre, tipo, tamano, cid, datos) VALUES (?, ?, ?, ?, ?, ?)');
    for (const a of m.attachments || []) {
      const datos = Buffer.from(a.content);
      ins.run(id, (a.filename || 'adjunto').slice(0, 200), (a.mimeType || 'application/octet-stream').slice(0, 100), datos.length,
        a.contentId ? a.contentId.replace(/^<|>$/g, '') : null, datos);
    }
    return id;
  });
}

function fechaValida(v) {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : new Date().toISOString();
}

// POST /api/correo/entrante — lo llama el Worker con el correo crudo. Va fuera del CSRF (no hay sesión).
export function rutaEntrante({ db }) {
  return [express.raw({ type: () => true, limit: MAX_ENTRANTE }), async (req, res) => {
    const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const secreto = ajuste(db, 'correo.secreto');
    if (!secreto || !token || !igualSeguro(token, secreto)) throw new ErrorHttp(401, 'No autorizado.');
    const para = String(req.get('x-para') || '').toLowerCase();
    const [local, dominio] = para.split('@');
    if (dominio !== DOMINIO_CORREO_DEV) throw new ErrorHttp(404, 'Dirección desconocida.');
    const dueno = duenoDe(db, local);
    if (!dueno) throw new ErrorHttp(404, 'Dirección desconocida.');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ErrorHttp(400, 'Correo vacío.');
    const id = await guardarEntrante(db, dueno, req.body);
    res.status(201).json({ ok: true, id });
  }];
}

// ------------------------------------------------------------------ webmail (cualquier cuenta con buzón)
export function rutasCorreo({ db, correo }) {
  const r = express.Router();

  function exigirBuzon(req) {
    const alias = buzonDe(db, req.usuario.id);
    if (!alias) throw new ErrorHttp(409, 'Tu cuenta aún no tiene correo @furbytes.xyz activo.');
    return alias;
  }

  function obtener(req, id) {
    const c = db.prepare('SELECT * FROM correos WHERE id = ? AND usuario_id = ?').get(id, req.usuario.id);
    if (!c) throw new ErrorHttp(404, 'Correo no encontrado.');
    return c;
  }

  const adjuntosDe = (id) => db.prepare('SELECT id, nombre, tipo, tamano, cid FROM correo_adjuntos WHERE correo_id = ? ORDER BY id').all(id);

  r.get('/buzon', (req, res) => {
    const alias = buzonDe(db, req.usuario.id);
    if (!alias) return res.json({ direccion: null, correos: [], conteo: {} });
    const carpeta = opcion(req.query.carpeta ?? 'entrada', 'Carpeta', CARPETAS);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 100) : '';
    const params = [req.usuario.id, carpeta];
    let filtro = '';
    if (q) {
      filtro = `AND (lower(c.asunto) LIKE ? OR lower(c.de) LIKE ? OR lower(c.de_nombre) LIKE ? OR lower(c.para) LIKE ? OR lower(c.texto) LIKE ?)`;
      params.push(...Array(5).fill(`%${q}%`));
    }
    const correos = db.prepare(`
      SELECT c.id, c.origen, c.de, c.de_nombre, c.para, c.asunto, substr(c.texto, 1, 160) AS extracto, c.leido, c.fecha,
             (SELECT COUNT(*) FROM correo_adjuntos a WHERE a.correo_id = c.id AND a.cid IS NULL) AS adjuntos
      FROM correos c WHERE c.usuario_id = ? AND c.carpeta = ? ${filtro}
      ORDER BY c.fecha DESC, c.id DESC LIMIT 200`).all(...params)
      .map((c) => ({ ...c, leido: c.leido === 1, extracto: c.extracto.replace(/\s+/g, ' ').trim() }));
    const conteo = Object.fromEntries(db.prepare(`SELECT carpeta, COUNT(*) AS n, SUM(leido = 0) AS sin_leer FROM correos WHERE usuario_id = ? GROUP BY carpeta`)
      .all(req.usuario.id).map((x) => [x.carpeta, { total: x.n, sin_leer: x.sin_leer }]));
    res.json({ direccion: direccionCompleta(alias), correos, conteo });
  });

  r.get('/sin-leer', (req, res) => {
    const n = db.prepare(`SELECT COUNT(*) AS n FROM correos WHERE usuario_id = ? AND carpeta = 'entrada' AND leido = 0`).get(req.usuario.id).n;
    res.json({ sin_leer: n, direccion: buzonDe(db, req.usuario.id) ? direccionCompleta(buzonDe(db, req.usuario.id)) : null });
  });

  r.get('/mensajes/:id', (req, res) => {
    const c = obtener(req, validarId(req.params.id, 'Correo'));
    if (!c.leido && !req.suplantador) db.prepare('UPDATE correos SET leido = 1 WHERE id = ?').run(c.id);
    const { html, ...resto } = c;
    res.json({ correo: { ...resto, leido: true, tiene_html: Boolean(html), adjuntos: adjuntosDe(c.id).filter((a) => !a.cid || !html?.includes(`cid:${a.cid}`)) } });
  });

  // HTML del correo, para un iframe con sandbox: sin scripts, sin recursos remotos (no hay píxeles de rastreo).
  r.get('/mensajes/:id/html', (req, res) => {
    const c = obtener(req, validarId(req.params.id, 'Correo'));
    let html = c.html || '';
    for (const a of adjuntosDe(c.id).filter((x) => x.cid && x.tipo.startsWith('image/') && x.tamano < 2_000_000)) {
      const datos = db.prepare('SELECT datos FROM correo_adjuntos WHERE id = ?').get(a.id).datos;
      html = html.split(`cid:${a.cid}`).join(`data:${a.tipo};base64,${Buffer.from(datos).toString('base64')}`);
    }
    res.set({
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; frame-ancestors 'self'; sandbox allow-popups allow-popups-to-escape-sandbox",
      'X-Frame-Options': 'SAMEORIGIN',
    });
    res.send(`<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank"><style>body{font-family:system-ui,sans-serif;color:#111;background:#fff;margin:12px;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>${html}</body></html>`);
  });

  r.get('/mensajes/:id/adjuntos/:aid', (req, res) => {
    const c = obtener(req, validarId(req.params.id, 'Correo'));
    const a = db.prepare('SELECT nombre, tipo, datos FROM correo_adjuntos WHERE id = ? AND correo_id = ?').get(validarId(req.params.aid, 'Adjunto'), c.id);
    if (!a) throw new ErrorHttp(404, 'Adjunto no encontrado.');
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(a.nombre)}`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    res.send(Buffer.from(a.datos));
  });

  r.put('/mensajes/:id', (req, res) => {
    const c = obtener(req, validarId(req.params.id, 'Correo'));
    const b = req.body ?? {};
    const leido = b.leido === undefined ? c.leido : (b.leido ? 1 : 0);
    let carpeta = c.carpeta;
    if (b.carpeta !== undefined) {
      carpeta = opcion(b.carpeta, 'Carpeta', CARPETAS);
      if (carpeta !== 'papelera' && carpeta !== c.origen) carpeta = c.origen; // "restaurar" vuelve a su carpeta de origen
    }
    db.prepare('UPDATE correos SET leido = ?, carpeta = ? WHERE id = ?').run(leido, carpeta, c.id);
    res.json({ ok: true, carpeta, leido: leido === 1 });
  });

  // Borrar: a la papelera; desde la papelera, definitivo.
  r.delete('/mensajes/:id', (req, res) => {
    const c = obtener(req, validarId(req.params.id, 'Correo'));
    if (c.carpeta === 'papelera') db.prepare('DELETE FROM correos WHERE id = ?').run(c.id);
    else db.prepare(`UPDATE correos SET carpeta = 'papelera' WHERE id = ?`).run(c.id);
    res.json({ ok: true, definitivo: c.carpeta === 'papelera' });
  });

  r.post('/enviar', async (req, res) => {
    const alias = exigirBuzon(req);
    const b = req.body ?? {};
    const para = direcciones(b.para, 'Para', true);
    const cc = direcciones(b.cc, 'CC', false);
    if (para.length + cc.length > 20) throw new ErrorHttp(400, 'Máximo 20 destinatarios.');
    const asunto = texto(b.asunto, 'Asunto', { max: 300 }) || '(sin asunto)';
    const cuerpo = texto(b.texto, 'Mensaje', { max: 200_000, multilinea: true });
    const enviadosHoy = db.prepare(`SELECT COUNT(*) AS n FROM correos WHERE usuario_id = ? AND origen = 'enviados' AND fecha > ?`)
      .get(req.usuario.id, new Date(Date.now() - 86_400_000).toISOString()).n;
    if (enviadosHoy >= MAX_ENVIOS_DIA) throw new ErrorHttp(429, `Llegaste al máximo de ${MAX_ENVIOS_DIA} correos en 24 horas.`);

    const adjuntos = (Array.isArray(b.adjuntos) ? b.adjuntos : []).slice(0, 10).map((a) => ({
      nombre: texto(a?.nombre, 'Nombre del adjunto', { max: 200, requerido: true }),
      tipo: typeof a?.tipo === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(a.tipo) ? a.tipo : 'application/octet-stream',
      datos: Buffer.from(String(a?.datos || ''), 'base64'),
    }));
    if (adjuntos.reduce((s, a) => s + a.datos.length, 0) > MAX_ADJUNTOS_SALIENTES) throw new ErrorHttp(413, 'Los adjuntos superan 10 MB.');

    let inReplyTo = null;
    let references = '';
    if (b.responde_a) {
      const orig = obtener(req, validarId(b.responde_a, 'Correo original'));
      inReplyTo = orig.message_id;
      references = [orig.referencias, orig.message_id].filter(Boolean).join(' ').slice(-4000);
    }
    const nombre = db.prepare('SELECT nombre FROM usuarios WHERE id = ?').get(req.usuario.id)?.nombre;
    const dev = db.prepare('SELECT alias FROM devs WHERE usuario_id = ?').get(req.usuario.id);
    // Los devs firman con su alias (no se expone su nombre real); los admins, con su nombre.
    const firma = (req.usuario.rol === 'admin' ? nombre : dev?.alias) || alias;
    const de = `"${firma.replace(/["\\]/g, '')} · furbytes" <${direccionCompleta(alias)}>`;
    const messageId = `<${crypto.randomUUID()}@${DOMINIO_CORREO_DEV}>`;
    try {
      await correo.enviarComo({ de, para: para.join(', '), cc: cc.join(', '), asunto, texto: cuerpo, messageId, inReplyTo, references, adjuntos });
    } catch (e) {
      throw new ErrorHttp(e.estado || 502, e.estado ? e.message : `No se pudo enviar: ${e.message}`);
    }
    const id = transaccion(db, () => {
      const nuevo = Number(db.prepare(`INSERT INTO correos (usuario_id, carpeta, origen, de, de_nombre, para, cc, asunto, texto, message_id, en_respuesta_a, referencias, leido, tamano)
        VALUES (?, 'enviados', 'enviados', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`).run(
        req.usuario.id, direccionCompleta(alias), firma, para.join(', '), cc.join(', '), asunto, cuerpo, messageId, inReplyTo, references,
        cuerpo.length + adjuntos.reduce((s, a) => s + a.datos.length, 0)).lastInsertRowid);
      const ins = db.prepare('INSERT INTO correo_adjuntos (correo_id, nombre, tipo, tamano, datos) VALUES (?, ?, ?, ?, ?)');
      for (const a of adjuntos) ins.run(nuevo, a.nombre, a.tipo, a.datos.length, a.datos);
      return nuevo;
    });
    res.status(201).json({ ok: true, id });
  });

  return r;
}

function direcciones(v, campo, requerido) {
  const partes = (Array.isArray(v) ? v : String(v ?? '').split(/[,;\s]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  if (requerido && !partes.length) throw new ErrorHttp(400, `${campo}: escribe al menos un destinatario.`);
  for (const p of partes) {
    if (p.length > 254 || !/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(p)) throw new ErrorHttp(400, `${campo}: "${p.slice(0, 60)}" no es un correo válido.`);
  }
  return [...new Set(partes)];
}

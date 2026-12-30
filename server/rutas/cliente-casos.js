// Casos del cliente: enviar un caso, ver su estado, aceptar o rechazar la cotización y hablar con furbytes.
// El cliente nunca ve quién trabaja en su caso: todo pasa por furbytes (canal "cliente").
import express from 'express';
import { ErrorHttp, texto, fecha, id as validarId } from '../validar.js';
import { transaccion, AHORA_SQL } from '../db.js';
import { registrar, correosAdmins, avisar, mensajes, urlOpcional, ESTADOS_FINALES } from '../casos.js';
import { moduloActivo, exigirModulo } from '../modulos.js';

const CAMPOS_CLIENTE = `id, titulo, descripcion, tipo, presupuesto, plazo, enlaces, estado, precio, moneda, cotizacion,
  entrega_estimada, mensaje_entrega, factura_id, creado_en, actualizado_en`;

export function rutasClienteCasos({ db, config, correo }) {
  const r = express.Router();
  const ctx = { correo, config };

  function obtener(id, clienteId) {
    const c = db.prepare(`SELECT ${CAMPOS_CLIENTE} FROM casos WHERE id = ? AND cliente_id = ?`).get(id, clienteId);
    if (!c) throw new ErrorHttp(404, 'Caso no encontrado.');
    return c;
  }

  r.get('/casos', (req, res) => {
    res.json({
      casos: db.prepare(`SELECT ${CAMPOS_CLIENTE} FROM casos WHERE cliente_id = ? ORDER BY creado_en DESC, id DESC`).all(req.usuario.id),
      abierto: moduloActivo(db, config, 'casos'),
    });
  });

  r.post('/casos', (req, res) => {
    exigirModulo(db, config, 'casos', 'Por ahora no estamos recibiendo casos nuevos. Escríbenos por correo.');
    const b = req.body ?? {};
    const d = {
      titulo: texto(b.titulo, 'Título', { max: 150, requerido: true }),
      descripcion: texto(b.descripcion, 'Descripción', { max: 5000, requerido: true, multilinea: true }),
      tipo: texto(b.tipo, 'Tipo de proyecto', { max: 80 }),
      presupuesto: texto(b.presupuesto, 'Presupuesto', { max: 80 }),
      plazo: fecha(b.plazo, 'Plazo'),
      enlaces: urlsVarias(b.enlaces),
    };
    // Límite sencillo contra abusos: como mucho 5 casos sin evaluar por cliente.
    const abiertos = db.prepare(`SELECT COUNT(*) AS n FROM casos WHERE cliente_id = ? AND estado = 'recibido'`).get(req.usuario.id).n;
    if (abiertos >= 5) throw new ErrorHttp(429, 'Tienes varios casos esperando revisión. Espera a que los revisemos antes de enviar más.');
    const id = Number(db.prepare(`INSERT INTO casos (cliente_id, titulo, descripcion, tipo, presupuesto, plazo, enlaces) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(req.usuario.id, d.titulo, d.descripcion, d.tipo, d.presupuesto, d.plazo, d.enlaces).lastInsertRowid);
    registrar(db, req.usuario.id, 'caso_creado', { entidad: 'caso', id, detalle: d.titulo });
    avisar(ctx, correosAdmins(db), {
      asunto: `Nuevo caso #${id}`,
      parrafos: [`${req.usuario.nombre || req.usuario.email} envió un caso: "${d.titulo}".`, d.descripcion.slice(0, 400)],
      ruta: `/portal/admin/#caso/${id}`, boton: 'Ver el caso',
    });
    res.status(201).json({ caso: obtener(id, req.usuario.id) });
  });

  r.get('/casos/:id', (req, res) => {
    const c = obtener(validarId(req.params.id, 'Caso'), req.usuario.id);
    res.json({ caso: c, mensajes: mensajes(db, c.id, 'cliente') });
  });

  r.post('/casos/:id/mensajes', (req, res) => {
    const c = obtener(validarId(req.params.id, 'Caso'), req.usuario.id);
    const t = texto(req.body?.texto, 'Mensaje', { max: 3000, requerido: true, multilinea: true });
    db.prepare(`INSERT INTO caso_mensajes (caso_id, autor_id, canal, texto) VALUES (?, ?, 'cliente', ?)`).run(c.id, req.usuario.id, t);
    db.prepare(`UPDATE casos SET actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(c.id);
    avisar(ctx, correosAdmins(db), {
      asunto: `Mensaje del cliente en el caso #${c.id}`, parrafos: [`"${c.titulo}"`, t.slice(0, 600)],
      ruta: `/portal/admin/#caso/${c.id}`, boton: 'Responder',
    });
    res.status(201).json({ mensajes: mensajes(db, c.id, 'cliente') });
  });

  // Aceptar o rechazar la cotización.
  r.post('/casos/:id/cotizacion', (req, res) => {
    const id = validarId(req.params.id, 'Caso');
    const acepta = req.body?.acepta === true;
    const c = transaccion(db, () => {
      const caso = obtener(id, req.usuario.id);
      if (caso.estado !== 'cotizado') throw new ErrorHttp(409, 'Este caso no tiene una cotización pendiente.');
      db.prepare(`UPDATE casos SET estado = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(acepta ? 'aceptado' : 'cancelado', id);
      registrar(db, req.usuario.id, acepta ? 'cotizacion_aceptada' : 'cotizacion_rechazada', { entidad: 'caso', id });
      return caso;
    });
    avisar(ctx, correosAdmins(db), {
      asunto: acepta ? `Cotización aceptada: caso #${id}` : `Cotización rechazada: caso #${id}`,
      parrafos: [`"${c.titulo}"`, acepta ? 'Ya puedes asignarlo a un dev o tomarlo tú.' : 'El cliente no aceptó la cotización; el caso quedó cancelado.'],
      ruta: `/portal/admin/#caso/${id}`, boton: 'Ver el caso',
    });
    res.json({ caso: obtener(id, req.usuario.id) });
  });

  // El cliente puede retirar un caso mientras no esté aceptado.
  r.post('/casos/:id/cancelar', (req, res) => {
    const id = validarId(req.params.id, 'Caso');
    transaccion(db, () => {
      const caso = obtener(id, req.usuario.id);
      if (!['recibido', 'evaluacion', 'cotizado'].includes(caso.estado)) {
        throw new ErrorHttp(409, ESTADOS_FINALES.includes(caso.estado) ? 'Este caso ya está cerrado.' : 'El caso ya está en marcha: escríbenos para cancelarlo.');
      }
      db.prepare(`UPDATE casos SET estado = 'cancelado', actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(id);
      registrar(db, req.usuario.id, 'caso_cancelado_cliente', { entidad: 'caso', id });
    });
    res.json({ caso: obtener(id, req.usuario.id) });
  });

  return r;
}

// Enlaces de referencia: uno por línea, cada uno https://.
export function urlsVarias(v) {
  const lineas = String(v ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (lineas.length > 10) throw new ErrorHttp(400, 'Enlaces: máximo 10.');
  return lineas.map((l, i) => urlOpcional(l, `Enlace ${i + 1}`)).join('\n');
}

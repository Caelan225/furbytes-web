// Administración del portal de casos: casos (cotizar, asignar, revisar, entregar), devs, pagos a devs y actividad.
import express from 'express';
import { ErrorHttp, texto, fecha, opcion, booleano, importe, id as validarId, moneda as validarMoneda } from '../validar.js';
import { transaccion, AHORA_SQL } from '../db.js';
import { hoyISO } from '../facturas.js';
import { borrarSesionesDe } from '../sesiones.js';
import {
  ESTADOS_CASO, ESTADOS_DEV, ESTADOS_CORREO, registrar, avisar, mensajes, entregas, casosActivos, edad, aliasCorreo, aliasDev,
  DOMINIO_CORREO_DEV,
} from '../casos.js';
import { urlsVarias } from './cliente-casos.js';
import { moduloActivo, listaModulos, fijarModulo } from '../modulos.js';
import { aliasLibre, workerInstalado, NOMBRE_WORKER } from '../buzon.js';

const ENTERO = (v, campo, { min = 0, max = 1000 } = {}) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (!Number.isInteger(n) || n < min || n > max) throw new ErrorHttp(400, `${campo}: número entero entre ${min} y ${max}.`);
  return n;
};

function sumarDias(iso, dias) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export function rutasAdminCasos({ db, config, correo, cloudflare = { configurado: false } }) {
  const r = express.Router();
  const ctx = { correo, config };
  const hoy = () => hoyISO(config.zona);
  const noEncontrado = (que) => new ErrorHttp(404, `${que} no encontrado.`);

  // ------------------------------------------------------------------ casos
  const SELECT_CASO = `
    SELECT c.*, u.nombre AS cliente_nombre, u.email AS cliente_email, u.empresa AS cliente_empresa,
           a.nombre AS asignado_nombre, a.rol AS asignado_rol, d.alias AS asignado_alias
    FROM casos c JOIN usuarios u ON u.id = c.cliente_id
    LEFT JOIN usuarios a ON a.id = c.asignado_a LEFT JOIN devs d ON d.usuario_id = c.asignado_a`;

  function obtenerCaso(id) {
    const c = db.prepare(`${SELECT_CASO} WHERE c.id = ?`).get(id);
    if (!c) throw noEncontrado('Caso');
    return c;
  }

  // Quién puede recibir un caso: admins activos y devs aprobados (los menores, con autorización vigente).
  function candidatos(casoId) {
    const menoresOk = moduloActivo(db, config, 'menores');
    const h = hoy();
    const admins = db.prepare(`SELECT id, nombre, email FROM usuarios WHERE rol = 'admin' AND activo = 1 ORDER BY nombre`).all()
      .map((a) => ({ id: a.id, tipo: 'admin', nombre: a.nombre || a.email, activos: casosActivos(db, a.id, casoId), disponible: true }));
    const devs = db.prepare(`
      SELECT u.id, u.nombre, d.alias, d.habilidades, d.fecha_nacimiento, d.consentimiento_en, d.max_casos, d.porcentaje
      FROM devs d JOIN usuarios u ON u.id = d.usuario_id WHERE d.estado = 'aprobado' AND u.activo = 1 AND u.rol <> 'admin' ORDER BY d.alias`).all()
      .map((d) => {
        const menor = edad(d.fecha_nacimiento, h) < 18;
        const activos = casosActivos(db, d.id, casoId);
        let motivo = null;
        if (menor && !menoresOk) motivo = 'menor de edad (menores deshabilitados)';
        else if (menor && !d.consentimiento_en) motivo = 'falta la autorización del tutor';
        else if (activos >= d.max_casos) motivo = `límite de ${d.max_casos} caso(s) activo(s)`;
        return {
          id: d.id, tipo: 'dev', nombre: d.alias, nombre_real: d.nombre, habilidades: d.habilidades, menor, activos,
          max_casos: d.max_casos, porcentaje: d.porcentaje, disponible: !motivo, motivo,
        };
      });
    return [...admins, ...devs];
  }

  r.get('/casos', (req, res) => {
    const estado = req.query.estado ? opcion(String(req.query.estado), 'Estado', ESTADOS_CASO) : null;
    const filas = db.prepare(`${SELECT_CASO} ${estado ? 'WHERE c.estado = ?' : ''} ORDER BY c.actualizado_en DESC, c.id DESC`)
      .all(...(estado ? [estado] : []));
    const conteo = Object.fromEntries(db.prepare('SELECT estado, COUNT(*) AS n FROM casos GROUP BY estado').all().map((x) => [x.estado, x.n]));
    res.json({ casos: filas, conteo });
  });

  r.get('/casos/:id', (req, res) => {
    const c = obtenerCaso(validarId(req.params.id, 'Caso'));
    res.json({
      caso: c,
      mensajes_cliente: mensajes(db, c.id, 'cliente'),
      mensajes_dev: mensajes(db, c.id, 'dev'),
      entregas: entregas(db, c.id),
      candidatos: candidatos(c.id),
      pago_dev: db.prepare('SELECT id, monto, moneda, estado, pagado_en FROM pagos_dev WHERE caso_id = ?').all(c.id),
    });
  });

  r.put('/casos/:id', (req, res) => {
    const id = validarId(req.params.id, 'Caso');
    const antes = obtenerCaso(id);
    const b = req.body ?? {};
    const d = {
      titulo: texto(b.titulo, 'Título', { max: 150, requerido: true }),
      descripcion: texto(b.descripcion, 'Descripción', { max: 5000, requerido: true, multilinea: true }),
      tipo: texto(b.tipo, 'Tipo', { max: 80 }),
      presupuesto: texto(b.presupuesto, 'Presupuesto', { max: 80 }),
      plazo: fecha(b.plazo, 'Plazo'),
      enlaces: urlsVarias(b.enlaces),
      notas_admin: texto(b.notas_admin, 'Notas internas', { max: 3000, multilinea: true }),
      estado: opcion(b.estado ?? antes.estado, 'Estado', ESTADOS_CASO),
    };
    db.prepare(`UPDATE casos SET titulo = ?, descripcion = ?, tipo = ?, presupuesto = ?, plazo = ?, enlaces = ?, notas_admin = ?, estado = ?,
      actualizado_en = ${AHORA_SQL} WHERE id = ?`)
      .run(d.titulo, d.descripcion, d.tipo, d.presupuesto, d.plazo, d.enlaces, d.notas_admin, d.estado, id);
    registrar(db, req.usuario.id, 'caso_editado', { entidad: 'caso', id, detalle: d.estado !== antes.estado ? `${antes.estado} → ${d.estado}` : '' });
    if (d.estado !== antes.estado && ['rechazado', 'cerrado', 'cancelado'].includes(d.estado)) {
      avisar(ctx, antes.cliente_email, {
        nombre: antes.cliente_nombre, asunto: `Tu caso #${id} cambió de estado`,
        parrafos: [`"${d.titulo}" ahora está: ${d.estado}.`], ruta: `/portal/panel.html#caso/${id}`, boton: 'Ver mi caso',
      });
    }
    res.json({ caso: obtenerCaso(id) });
  });

  r.post('/casos/:id/cotizar', (req, res) => {
    const id = validarId(req.params.id, 'Caso');
    const b = req.body ?? {};
    const mon = validarMoneda(b.moneda);
    const d = {
      precio: importe(b.precio, 'Precio', mon, { positivo: true }),
      moneda: mon,
      cotizacion: texto(b.cotizacion, 'Detalle de la cotización', { max: 5000, requerido: true, multilinea: true }),
      entrega_estimada: fecha(b.entrega_estimada, 'Entrega estimada'),
    };
    const c = transaccion(db, () => {
      const cs = obtenerCaso(id);
      if (!['recibido', 'evaluacion', 'cotizado'].includes(cs.estado)) throw new ErrorHttp(409, 'Solo se cotiza un caso que aún no se aceptó.');
      db.prepare(`UPDATE casos SET precio = ?, moneda = ?, cotizacion = ?, entrega_estimada = ?, estado = 'cotizado', actualizado_en = ${AHORA_SQL}
        WHERE id = ?`).run(d.precio, d.moneda, d.cotizacion, d.entrega_estimada, id);
      registrar(db, req.usuario.id, 'caso_cotizado', { entidad: 'caso', id });
      return cs;
    });
    avisar(ctx, c.cliente_email, {
      nombre: c.cliente_nombre, asunto: `Cotización para tu caso #${id}`,
      parrafos: [`Ya revisamos "${c.titulo}" y tenemos una propuesta para ti.`, 'Entra al portal para verla y aceptarla o rechazarla.'],
      ruta: `/portal/panel.html#caso/${id}`, boton: 'Ver la cotización',
    });
    res.json({ caso: obtenerCaso(id) });
  });

  r.post('/casos/:id/asignar', (req, res) => {
    const id = validarId(req.params.id, 'Caso');
    const b = req.body ?? {};
    const usuarioId = validarId(b.usuario_id, 'Persona asignada');
    const instrucciones = texto(b.instrucciones_dev, 'Instrucciones', { max: 5000, multilinea: true });
    const { caso, destino } = transaccion(db, () => {
      const cs = obtenerCaso(id);
      if (!['aceptado', 'en_desarrollo', 'en_revision'].includes(cs.estado)) {
        throw new ErrorHttp(409, 'Solo se asigna un caso con la cotización aceptada (o ya en marcha).');
      }
      const cand = candidatos(id).find((x) => x.id === usuarioId);
      if (!cand) throw new ErrorHttp(400, 'Esa persona no puede recibir casos (debe ser un admin o un dev aprobado).');
      if (!cand.disponible) throw new ErrorHttp(409, `No se puede asignar a ${cand.nombre}: ${cand.motivo}.`);
      let pago = null;
      if (cand.tipo === 'dev') {
        if (b.pago_dev !== undefined && b.pago_dev !== null && String(b.pago_dev).trim() !== '') pago = importe(b.pago_dev, 'Pago al dev', cs.moneda);
        else if (cs.precio !== null) pago = Math.round((cs.precio * cand.porcentaje) / 100 / 100) * 100;
        if (pago !== null && cs.precio !== null && pago > cs.precio) throw new ErrorHttp(400, 'El pago al dev no puede superar el precio del caso.');
      }
      const nuevoEstado = cs.estado === 'aceptado' ? 'en_desarrollo' : cs.estado;
      db.prepare(`UPDATE casos SET asignado_a = ?, pago_dev = ?, instrucciones_dev = ?, estado = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`)
        .run(usuarioId, pago, instrucciones, nuevoEstado, id);
      registrar(db, req.usuario.id, 'caso_asignado', { entidad: 'caso', id, detalle: `${cand.tipo}: ${cand.nombre}` });
      return { caso: cs, destino: cand };
    });
    if (destino.tipo === 'dev' && destino.id !== caso.asignado_a) {
      const u = db.prepare('SELECT email, nombre FROM usuarios WHERE id = ?').get(destino.id);
      avisar(ctx, u.email, {
        nombre: u.nombre, asunto: `Nuevo caso asignado: #${id}`,
        parrafos: [`Te asignamos "${caso.titulo}". Revisa los detalles y las instrucciones en tu portal.`],
        ruta: `/portal/dev/#caso/${id}`, boton: 'Ver el caso',
      });
    }
    res.json({ caso: obtenerCaso(id) });
  });

  r.post('/casos/:id/mensajes', (req, res) => {
    const id = validarId(req.params.id, 'Caso');
    const canal = opcion(req.body?.canal, 'Canal', ['cliente', 'dev']);
    const t = texto(req.body?.texto, 'Mensaje', { max: 3000, requerido: true, multilinea: true });
    const c = obtenerCaso(id);
    if (canal === 'dev' && (!c.asignado_a || c.asignado_rol !== 'dev')) throw new ErrorHttp(409, 'El caso no tiene un dev asignado.');
    db.prepare('INSERT INTO caso_mensajes (caso_id, autor_id, canal, texto) VALUES (?, ?, ?, ?)').run(id, req.usuario.id, canal, t);
    db.prepare(`UPDATE casos SET actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(id);
    if (canal === 'cliente') {
      avisar(ctx, c.cliente_email, {
        nombre: c.cliente_nombre, asunto: `Mensaje sobre tu caso #${id}`, parrafos: [`"${c.titulo}"`, t.slice(0, 800)],
        ruta: `/portal/panel.html#caso/${id}`, boton: 'Ver y responder',
      });
    } else {
      const u = db.prepare('SELECT email, nombre FROM usuarios WHERE id = ?').get(c.asignado_a);
      avisar(ctx, u.email, {
        nombre: u.nombre, asunto: `Mensaje de furbytes en el caso #${id}`, parrafos: [`"${c.titulo}"`, t.slice(0, 800)],
        ruta: `/portal/dev/#caso/${id}`, boton: 'Ver y responder',
      });
    }
    res.status(201).json({ mensajes: mensajes(db, id, canal) });
  });

  r.post('/entregas/:id/revisar', (req, res) => {
    const id = validarId(req.params.id, 'Entrega');
    const aprobar = booleano(req.body?.aprobar, 'Aprobar');
    const comentario = texto(req.body?.comentario, 'Comentario', { max: 3000, requerido: !aprobar, multilinea: true });
    const { e, c } = transaccion(db, () => {
      const ent = db.prepare('SELECT * FROM caso_entregas WHERE id = ?').get(id);
      if (!ent) throw noEncontrado('Entrega');
      if (ent.estado !== 'pendiente') throw new ErrorHttp(409, 'Esta entrega ya se revisó.');
      const cs = obtenerCaso(ent.caso_id);
      db.prepare(`UPDATE caso_entregas SET estado = ?, comentario = ?, revisado_en = ${AHORA_SQL} WHERE id = ?`).run(aprobar ? 'aprobada' : 'cambios', comentario, id);
      if (!aprobar) db.prepare(`UPDATE casos SET estado = 'en_desarrollo', actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(cs.id);
      registrar(db, req.usuario.id, aprobar ? 'entrega_aprobada' : 'entrega_cambios', { entidad: 'caso', id: cs.id });
      return { e: ent, c: cs };
    });
    const u = e.dev_id ? db.prepare('SELECT email, nombre FROM usuarios WHERE id = ?').get(e.dev_id) : null;
    if (u) {
      avisar(ctx, u.email, {
        nombre: u.nombre, asunto: aprobar ? `Entrega aprobada: caso #${c.id}` : `Cambios pedidos en el caso #${c.id}`,
        parrafos: [aprobar ? `¡Buen trabajo! Aprobamos tu entrega de "${c.titulo}".` : `Revisamos tu entrega de "${c.titulo}" y hay cosas por ajustar.`,
          ...(comentario ? [comentario.slice(0, 800)] : [])],
        ruta: `/portal/dev/#caso/${c.id}`, boton: 'Ver el caso',
      });
    }
    res.json({ caso: obtenerCaso(c.id), entregas: entregas(db, c.id) });
  });

  // Entrega al cliente. Si trabajó un dev, queda un pago pendiente para él; opcionalmente se crea
  // un borrador de factura con el precio del caso.
  r.post('/casos/:id/entregar', (req, res) => {
    const id = validarId(req.params.id, 'Caso');
    const b = req.body ?? {};
    const mensaje = texto(b.mensaje, 'Mensaje para el cliente', { max: 5000, requerido: true, multilinea: true });
    const crearFactura = b.crear_factura === true;
    const resultado = transaccion(db, () => {
      const cs = obtenerCaso(id);
      if (!['aceptado', 'en_desarrollo', 'en_revision'].includes(cs.estado)) throw new ErrorHttp(409, 'Este caso no está en marcha.');
      if (cs.asignado_rol === 'dev') {
        const aprobada = db.prepare(`SELECT 1 AS si FROM caso_entregas WHERE caso_id = ? AND estado = 'aprobada'`).get(id);
        if (!aprobada) throw new ErrorHttp(409, 'Primero aprueba una entrega del dev.');
      }
      let facturaId = cs.factura_id;
      if (crearFactura && !facturaId) {
        if (cs.precio === null) throw new ErrorHttp(400, 'El caso no tiene precio: cotízalo antes de crear la factura.');
        const h = hoy();
        facturaId = Number(db.prepare(`INSERT INTO facturas (cliente_id, fecha_emision, fecha_vencimiento, moneda, estado, notas, total)
          VALUES (?, ?, ?, ?, 'borrador', ?, ?)`).run(cs.cliente_id, h, sumarDias(h, 7), cs.moneda, `Caso #${id}`, cs.precio).lastInsertRowid);
        db.prepare(`INSERT INTO factura_lineas (factura_id, orden, descripcion, cantidad, precio_unitario, importe, servicio_id)
          VALUES (?, 1, ?, 1, ?, ?, NULL)`).run(facturaId, cs.titulo.slice(0, 300), cs.precio, cs.precio);
      }
      if (cs.asignado_rol === 'dev' && cs.pago_dev && !db.prepare('SELECT 1 AS si FROM pagos_dev WHERE caso_id = ?').get(id)) {
        db.prepare('INSERT INTO pagos_dev (dev_id, caso_id, monto, moneda) VALUES (?, ?, ?, ?)').run(cs.asignado_a, id, cs.pago_dev, cs.moneda);
      }
      db.prepare(`UPDATE casos SET estado = 'entregado', mensaje_entrega = ?, factura_id = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(mensaje, facturaId, id);
      registrar(db, req.usuario.id, 'caso_entregado', { entidad: 'caso', id });
      return { cs, facturaId };
    });
    avisar(ctx, resultado.cs.cliente_email, {
      nombre: resultado.cs.cliente_nombre, asunto: `Tu caso #${id} está listo`,
      parrafos: [`Terminamos "${resultado.cs.titulo}".`, mensaje.slice(0, 1500)],
      ruta: `/portal/panel.html#caso/${id}`, boton: 'Ver la entrega',
    });
    res.json({ caso: obtenerCaso(id), factura_id: resultado.facturaId });
  });

  // ------------------------------------------------------------------ devs
  function obtenerDev(id) {
    const d = db.prepare(`
      SELECT u.id, u.email, u.nombre, u.telefono, u.activo, u.verificado, u.creado_en, d.*, t.email AS tutor_email, t.nombre AS tutor_nombre,
             (t.clave_hash IS NOT NULL) AS tutor_con_cuenta
      FROM devs d JOIN usuarios u ON u.id = d.usuario_id LEFT JOIN usuarios t ON t.id = d.tutor_id WHERE u.id = ?`).get(id);
    if (!d) throw noEncontrado('Dev');
    const años = edad(d.fecha_nacimiento, hoy());
    return {
      ...d, activo: d.activo === 1, edad: años, menor: años < 18, tutor_con_cuenta: d.tutor_con_cuenta === 1,
      correo_furbytes: d.correo_alias ? `${d.correo_alias}@${DOMINIO_CORREO_DEV}` : null, casos_activos: casosActivos(db, id),
    };
  }

  r.get('/devs', (req, res) => {
    const ids = db.prepare('SELECT usuario_id FROM devs ORDER BY creado_en DESC').all().map((x) => x.usuario_id);
    const devs = ids.map((id) => {
      const d = obtenerDev(id);
      const pendiente = db.prepare(`SELECT moneda, SUM(monto) AS total FROM pagos_dev WHERE dev_id = ? AND estado = 'pendiente' GROUP BY moneda`).all(id);
      return { ...d, pago_pendiente: pendiente };
    });
    res.json({ devs, menores_habilitados: moduloActivo(db, config, 'menores') });
  });

  r.get('/devs/:id', (req, res) => {
    const d = obtenerDev(validarId(req.params.id, 'Dev'));
    res.json({
      dev: d,
      casos: db.prepare('SELECT id, titulo, estado, pago_dev, moneda, actualizado_en FROM casos WHERE asignado_a = ? ORDER BY actualizado_en DESC').all(d.id),
      pagos: db.prepare(`SELECT p.*, c.titulo AS caso_titulo FROM pagos_dev p LEFT JOIN casos c ON c.id = p.caso_id WHERE p.dev_id = ? ORDER BY p.creado_en DESC`).all(d.id),
      dominio: DOMINIO_CORREO_DEV,
      cloudflare: cloudflare.configurado,
    });
  });

  // Estado real del reenvío en Cloudflare (aparte, para no frenar la ficha si Cloudflare tarda).
  r.get('/devs/:id/correo/cloudflare', async (req, res) => {
    const d = obtenerDev(validarId(req.params.id, 'Dev'));
    if (!cloudflare.configurado) return res.json({ configurado: false });
    if (!d.correo_alias) return res.json({ configurado: true, estado: null });
    try {
      res.json({ configurado: true, estado: await cloudflare.estado(d.correo_alias, d.email) });
    } catch (e) {
      res.json({ configurado: true, error: e.message });
    }
  });

  r.put('/devs/:id', (req, res) => {
    const id = validarId(req.params.id, 'Dev');
    const antes = obtenerDev(id);
    const b = req.body ?? {};
    const d = {
      alias: aliasDev(b.alias ?? antes.alias),
      estado: opcion(b.estado ?? antes.estado, 'Estado', ESTADOS_DEV),
      max_casos: ENTERO(b.max_casos ?? antes.max_casos, 'Casos activos máximos', { max: 50 }),
      horas_semana: ENTERO(b.horas_semana ?? antes.horas_semana, 'Horas por semana', { max: 80 }),
      porcentaje: ENTERO(b.porcentaje ?? antes.porcentaje, 'Porcentaje para el dev', { max: 100 }),
      notas_admin: texto(b.notas_admin ?? antes.notas_admin, 'Notas internas', { max: 3000, multilinea: true }),
      activo: booleano(b.activo ?? antes.activo, 'Cuenta activa'),
    };
    if (db.prepare('SELECT 1 AS si FROM devs WHERE alias = ? AND usuario_id <> ?').get(d.alias, id)) throw new ErrorHttp(409, 'Ese alias ya está en uso.');
    transaccion(db, () => {
      db.prepare(`UPDATE devs SET alias = ?, estado = ?, max_casos = ?, horas_semana = ?, porcentaje = ?, notas_admin = ?, actualizado_en = ${AHORA_SQL}
        WHERE usuario_id = ?`).run(d.alias, d.estado, d.max_casos, d.horas_semana, d.porcentaje, d.notas_admin, id);
      db.prepare(`UPDATE usuarios SET activo = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(d.activo ? 1 : 0, id);
      if (!d.activo) borrarSesionesDe(db, id);
      registrar(db, req.usuario.id, 'dev_editado', { entidad: 'dev', id, detalle: d.estado !== antes.estado ? `${antes.estado} → ${d.estado}` : '' });
    });
    if (d.estado !== antes.estado && ['aprobado', 'rechazado'].includes(d.estado)) {
      avisar(ctx, antes.email, {
        nombre: antes.nombre,
        asunto: d.estado === 'aprobado' ? '¡Tu postulación fue aprobada!' : 'Sobre tu postulación',
        parrafos: [d.estado === 'aprobado'
          ? 'Ya eres parte del equipo de devs de furbytes. Te avisaremos cuando te asignemos un caso.'
          : 'Gracias por postular. Por ahora no podemos sumarte al equipo; puedes volver a intentarlo más adelante.'],
        ruta: '/portal/dev/', boton: 'Ir a mi portal',
      });
    }
    res.json({ dev: obtenerDev(id) });
  });

  // Correo nombre@furbytes.xyz. Con CLOUDFLARE_API_TOKEN el reenvío se crea, apaga o borra en Cloudflare
  // antes de guardar el estado; sin token, el admin lo configura a mano.
  r.put('/devs/:id/correo', async (req, res) => {
    const id = validarId(req.params.id, 'Dev');
    const antes = obtenerDev(id);
    const estado = opcion(req.body?.estado, 'Estado del correo', ESTADOS_CORREO);
    const alias = estado === 'sin_solicitar' ? null : aliasCorreo(req.body?.alias ?? antes.correo_alias);
    if (alias) aliasLibre(db, alias, id);
    let destinoVerificado = null;
    if (cloudflare.configurado) {
      const aliasAnterior = antes.correo_alias;
      if (aliasAnterior && aliasAnterior !== alias) await cloudflare.quitar(aliasAnterior);
      if (estado === 'activo') destinoVerificado = (await cloudflare.activar(alias, antes.email, { worker: workerInstalado(db) ? NOMBRE_WORKER : null })).destino_verificado;
      else if (estado === 'desactivado' && alias) await cloudflare.desactivar(alias);
      else if (estado === 'sin_solicitar' && aliasAnterior) await cloudflare.quitar(aliasAnterior);
    }
    db.prepare(`UPDATE devs SET correo_alias = ?, correo_estado = ?, actualizado_en = ${AHORA_SQL} WHERE usuario_id = ?`).run(alias, estado, id);
    registrar(db, req.usuario.id, 'correo_dev', { entidad: 'dev', id, detalle: `${alias ?? '—'}: ${estado}` });
    if (estado === 'activo' && antes.correo_estado !== 'activo') {
      avisar(ctx, antes.email, {
        nombre: antes.nombre, asunto: 'Tu correo de furbytes está activo',
        parrafos: [
          workerInstalado(db)
            ? `Ya puedes usar ${alias}@${DOMINIO_CORREO_DEV} para tu trabajo con furbytes: entra a tu portal de dev → Correo para leer y enviar.`
            : `Ya puedes usar ${alias}@${DOMINIO_CORREO_DEV} para tu trabajo con furbytes: lo que llegue ahí se reenvía a este correo.`,
          ...(destinoVerificado === false ? ['Cloudflare te enviará (o ya te envió) un correo para confirmar esta dirección: ábrelo y confírmala para que el reenvío empiece a funcionar.'] : []),
        ],
        ruta: '/portal/dev/#perfil', boton: 'Ver mi perfil',
      });
    }
    res.json({ dev: obtenerDev(id), destino_verificado: destinoVerificado });
  });

  // ------------------------------------------------------------------ pagos a devs
  r.get('/pagos-dev', (req, res) => {
    const estado = req.query.estado ? opcion(String(req.query.estado), 'Estado', ['pendiente', 'pagado']) : null;
    res.json({ pagos: db.prepare(`
      SELECT p.*, d.alias AS dev_alias, u.nombre AS dev_nombre, c.titulo AS caso_titulo, t.email AS tutor_email
      FROM pagos_dev p JOIN usuarios u ON u.id = p.dev_id LEFT JOIN devs d ON d.usuario_id = p.dev_id
      LEFT JOIN usuarios t ON t.id = d.tutor_id LEFT JOIN casos c ON c.id = p.caso_id
      ${estado ? 'WHERE p.estado = ?' : ''} ORDER BY p.estado DESC, p.creado_en DESC`).all(...(estado ? [estado] : [])) });
  });

  r.post('/pagos-dev/:id/pagar', (req, res) => {
    const id = validarId(req.params.id, 'Pago');
    const referencia = texto(req.body?.referencia, 'Referencia', { max: 200 });
    const p = db.prepare('SELECT * FROM pagos_dev WHERE id = ?').get(id);
    if (!p) throw noEncontrado('Pago');
    if (p.estado === 'pagado') throw new ErrorHttp(409, 'Este pago ya está marcado como pagado.');
    db.prepare(`UPDATE pagos_dev SET estado = 'pagado', referencia = ?, pagado_en = ${AHORA_SQL} WHERE id = ?`).run(referencia, id);
    registrar(db, req.usuario.id, 'pago_dev', { entidad: 'pago_dev', id, detalle: `${p.monto} ${p.moneda}` });
    const u = db.prepare('SELECT email, nombre FROM usuarios WHERE id = ?').get(p.dev_id);
    avisar(ctx, u.email, {
      nombre: u.nombre, asunto: 'Te pagamos', parrafos: ['Registramos un pago por tu trabajo. Puedes ver el detalle en tus ganancias.'],
      ruta: '/portal/dev/#ganancias', boton: 'Ver mis ganancias',
    });
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ módulos
  r.get('/modulos', (req, res) => res.json({ modulos: listaModulos(db, config) }));

  r.put('/modulos/:clave', (req, res) => {
    const clave = String(req.params.clave);
    const activo = booleano(req.body?.activo, 'Activo');
    fijarModulo(db, clave, activo);
    registrar(db, req.usuario.id, activo ? 'modulo_activado' : 'modulo_desactivado', { entidad: 'modulo', detalle: clave });
    res.json({ modulos: listaModulos(db, config) });
  });

  // ------------------------------------------------------------------ actividad
  r.get('/actividad', (req, res) => {
    res.json({ actividad: db.prepare(`
      SELECT a.id, a.accion, a.entidad, a.entidad_id, a.detalle, a.creado_en, u.nombre AS usuario_nombre, u.email AS usuario_email, u.rol AS usuario_rol
      FROM actividad a LEFT JOIN usuarios u ON u.id = a.usuario_id ORDER BY a.creado_en DESC, a.id DESC LIMIT 300`).all() });
  });

  return r;
}

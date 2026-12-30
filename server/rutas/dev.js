// Portal de desarrolladores: perfil, correo @furbytes.xyz, casos asignados, entregas y ganancias.
// Un dev solo ve los casos que tiene asignados y nunca los datos de contacto del cliente.
import express from 'express';
import { ErrorHttp, texto, id as validarId } from '../validar.js';
import { transaccion, AHORA_SQL } from '../db.js';
import { hoyISO } from '../facturas.js';
import {
  registrar, correosAdmins, avisar, mensajes, entregas, urlOpcional, aliasCorreo, edad, casosActivos, DOMINIO_CORREO_DEV,
} from '../casos.js';
import { moduloActivo, exigirModulo } from '../modulos.js';

const CAMPOS_DEV_CASO = `c.id, c.titulo, c.descripcion, c.tipo, c.plazo, c.enlaces, c.estado, c.pago_dev, c.moneda,
  c.instrucciones_dev, c.entrega_estimada, c.creado_en, c.actualizado_en`;

export function rutasDev({ db, config, correo }) {
  const r = express.Router();
  const ctx = { correo, config };

  function perfil(id) {
    const p = db.prepare(`
      SELECT u.id, u.email, u.nombre, u.telefono, d.alias, d.habilidades, d.bio, d.portafolio, d.github, d.disponibilidad,
             d.fecha_nacimiento, d.estado, d.max_casos, d.horas_semana, d.porcentaje, d.correo_alias, d.correo_estado,
             d.consentimiento_en, d.tutor_id, t.email AS tutor_email
      FROM usuarios u JOIN devs d ON d.usuario_id = u.id LEFT JOIN usuarios t ON t.id = d.tutor_id
      WHERE u.id = ?`).get(id);
    if (!p) throw new ErrorHttp(404, 'Esta cuenta aún no tiene ficha de dev. Un administrador puede crearla desde Cuentas.');
    const años = edad(p.fecha_nacimiento, hoyISO(config.zona));
    return {
      ...p, edad: años, menor: años < 18,
      correo_furbytes: p.correo_alias ? `${p.correo_alias}@${DOMINIO_CORREO_DEV}` : null,
      casos_activos: casosActivos(db, id),
    };
  }

  function caso(id, devId) {
    const c = db.prepare(`SELECT ${CAMPOS_DEV_CASO} FROM casos c WHERE c.id = ? AND c.asignado_a = ?`).get(id, devId);
    if (!c) throw new ErrorHttp(404, 'Caso no encontrado.');
    return c;
  }

  // Solo un dev aprobado trabaja en casos (y un menor, solo con la autorización vigente de su tutor).
  function exigirHabilitado(req) {
    const p = perfil(req.usuario.id);
    if (p.estado !== 'aprobado') throw new ErrorHttp(403, 'Tu cuenta de dev aún no está aprobada.');
    return p;
  }

  r.get('/perfil', (req, res) => res.json({
    perfil: perfil(req.usuario.id), dominio: DOMINIO_CORREO_DEV, correos_abiertos: moduloActivo(db, config, 'correos_dev'),
  }));

  r.put('/perfil', (req, res) => {
    const b = req.body ?? {};
    const d = {
      nombre: texto(b.nombre, 'Nombre', { max: 120, requerido: true }),
      telefono: texto(b.telefono, 'Teléfono', { max: 40 }),
      habilidades: texto(b.habilidades, 'Habilidades', { max: 1000, requerido: true, multilinea: true }),
      bio: texto(b.bio, 'Sobre ti', { max: 2000, multilinea: true }),
      portafolio: urlOpcional(b.portafolio, 'Portafolio'),
      github: urlOpcional(b.github, 'GitHub'),
      disponibilidad: texto(b.disponibilidad, 'Disponibilidad', { max: 200 }),
    };
    transaccion(db, () => {
      db.prepare(`UPDATE usuarios SET nombre = ?, telefono = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(d.nombre, d.telefono, req.usuario.id);
      db.prepare(`UPDATE devs SET habilidades = ?, bio = ?, portafolio = ?, github = ?, disponibilidad = ?, actualizado_en = ${AHORA_SQL}
        WHERE usuario_id = ?`).run(d.habilidades, d.bio, d.portafolio, d.github, d.disponibilidad, req.usuario.id);
    });
    res.json({ perfil: perfil(req.usuario.id) });
  });

  // Pide un correo nombre@furbytes.xyz. Un admin lo activa a mano.
  r.post('/correo', (req, res) => {
    exigirModulo(db, config, 'correos_dev', 'Las solicitudes de correo @furbytes.xyz están cerradas por ahora.');
    const alias = aliasCorreo(req.body?.alias);
    transaccion(db, () => {
      const p = perfil(req.usuario.id);
      if (p.correo_estado === 'activo') throw new ErrorHttp(409, 'Ya tienes un correo activo. Para cambiarlo, escríbenos.');
      const otro = db.prepare('SELECT usuario_id FROM devs WHERE correo_alias = ? AND usuario_id <> ?').get(alias, req.usuario.id);
      if (otro) throw new ErrorHttp(409, 'Esa dirección ya está pedida por otra persona. Prueba con otra.');
      db.prepare(`UPDATE devs SET correo_alias = ?, correo_estado = 'solicitado', actualizado_en = ${AHORA_SQL} WHERE usuario_id = ?`).run(alias, req.usuario.id);
      registrar(db, req.usuario.id, 'correo_solicitado', { entidad: 'dev', id: req.usuario.id, detalle: `${alias}@${DOMINIO_CORREO_DEV}` });
    });
    avisar(ctx, correosAdmins(db), {
      asunto: `Solicitud de correo ${alias}@${DOMINIO_CORREO_DEV}`,
      parrafos: [`${req.usuario.nombre || req.usuario.email} pidió la dirección ${alias}@${DOMINIO_CORREO_DEV}. Actívala a mano cuando la configures.`],
      ruta: `/portal/admin/#dev/${req.usuario.id}`, boton: 'Revisar',
    });
    res.json({ perfil: perfil(req.usuario.id) });
  });

  r.get('/resumen', (req, res) => {
    const p = perfil(req.usuario.id);
    const casos = db.prepare(`SELECT ${CAMPOS_DEV_CASO} FROM casos c WHERE c.asignado_a = ? AND c.estado IN ('aceptado','en_desarrollo','en_revision')
      ORDER BY c.actualizado_en DESC`).all(req.usuario.id);
    const ganancias = db.prepare(`SELECT estado, moneda, SUM(monto) AS total FROM pagos_dev WHERE dev_id = ? GROUP BY estado, moneda`).all(req.usuario.id);
    res.json({ perfil: p, casos, ganancias });
  });

  r.get('/casos', (req, res) => {
    exigirHabilitado(req);
    res.json({ casos: db.prepare(`SELECT ${CAMPOS_DEV_CASO} FROM casos c WHERE c.asignado_a = ? ORDER BY c.actualizado_en DESC, c.id DESC`).all(req.usuario.id) });
  });

  r.get('/casos/:id', (req, res) => {
    exigirHabilitado(req);
    const c = caso(validarId(req.params.id, 'Caso'), req.usuario.id);
    res.json({ caso: c, mensajes: mensajes(db, c.id, 'dev'), entregas: entregas(db, c.id) });
  });

  r.post('/casos/:id/mensajes', (req, res) => {
    const p = exigirHabilitado(req);
    const c = caso(validarId(req.params.id, 'Caso'), req.usuario.id);
    const t = texto(req.body?.texto, 'Mensaje', { max: 3000, requerido: true, multilinea: true });
    db.prepare(`INSERT INTO caso_mensajes (caso_id, autor_id, canal, texto) VALUES (?, ?, 'dev', ?)`).run(c.id, req.usuario.id, t);
    avisar(ctx, correosAdmins(db), {
      asunto: `Mensaje de ${p.alias} en el caso #${c.id}`, parrafos: [`"${c.titulo}"`, t.slice(0, 600)],
      ruta: `/portal/admin/#caso/${c.id}`, boton: 'Responder',
    });
    res.status(201).json({ mensajes: mensajes(db, c.id, 'dev') });
  });

  // Entrega para revisión: furbytes la revisa antes de que llegue al cliente.
  r.post('/casos/:id/entregas', (req, res) => {
    const p = exigirHabilitado(req);
    const id = validarId(req.params.id, 'Caso');
    const b = req.body ?? {};
    const nota = texto(b.nota, 'Nota', { max: 3000, requerido: true, multilinea: true });
    const enlace = urlOpcional(b.enlace, 'Enlace');
    const c = transaccion(db, () => {
      const cs = caso(id, req.usuario.id);
      if (cs.estado !== 'en_desarrollo') throw new ErrorHttp(409, cs.estado === 'en_revision' ? 'Ya hay una entrega en revisión.' : 'Este caso no admite entregas ahora.');
      db.prepare('INSERT INTO caso_entregas (caso_id, dev_id, nota, enlace) VALUES (?, ?, ?, ?)').run(id, req.usuario.id, nota, enlace);
      db.prepare(`UPDATE casos SET estado = 'en_revision', actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(id);
      registrar(db, req.usuario.id, 'entrega_enviada', { entidad: 'caso', id });
      return cs;
    });
    avisar(ctx, correosAdmins(db), {
      asunto: `Entrega para revisar: caso #${id}`, parrafos: [`${p.alias} entregó "${c.titulo}".`, nota.slice(0, 600)],
      ruta: `/portal/admin/#caso/${id}`, boton: 'Revisar entrega',
    });
    res.status(201).json({ caso: caso(id, req.usuario.id), entregas: entregas(db, id) });
  });

  r.get('/ganancias', (req, res) => {
    res.json({ pagos: db.prepare(`
      SELECT p.id, p.monto, p.moneda, p.estado, p.referencia, p.pagado_en, p.creado_en, c.id AS caso_id, c.titulo AS caso_titulo
      FROM pagos_dev p LEFT JOIN casos c ON c.id = p.caso_id WHERE p.dev_id = ? ORDER BY p.creado_en DESC, p.id DESC`).all(req.usuario.id) });
  });

  return r;
}

// Portal del tutor: autoriza (o deja de autorizar) que un menor reciba trabajos y ve sus casos y pagos.
export function rutasTutor({ db, config, correo }) {
  const r = express.Router();

  function devsDe(tutorId) {
    const hoy = hoyISO(config.zona);
    return db.prepare(`
      SELECT u.id, u.nombre, u.email, d.alias, d.fecha_nacimiento, d.estado, d.consentimiento_en, d.max_casos, d.horas_semana
      FROM devs d JOIN usuarios u ON u.id = d.usuario_id WHERE d.tutor_id = ? ORDER BY u.nombre`).all(tutorId)
      .map((d) => ({
        ...d, edad: edad(d.fecha_nacimiento, hoy),
        casos: db.prepare(`SELECT id, titulo, estado, pago_dev, moneda, actualizado_en FROM casos WHERE asignado_a = ? ORDER BY actualizado_en DESC`).all(d.id),
        pagos: db.prepare(`SELECT p.id, p.monto, p.moneda, p.estado, p.pagado_en, p.creado_en, c.titulo AS caso_titulo
          FROM pagos_dev p LEFT JOIN casos c ON c.id = p.caso_id WHERE p.dev_id = ? ORDER BY p.creado_en DESC`).all(d.id),
      }));
  }

  r.get('/resumen', (req, res) => res.json({ nombre: req.usuario.nombre, devs: devsDe(req.usuario.id) }));

  r.post('/devs/:id/consentimiento', (req, res) => {
    const id = validarId(req.params.id, 'Dev');
    const acepta = req.body?.acepta === true;
    const d = db.prepare('SELECT d.usuario_id, d.alias FROM devs d WHERE d.usuario_id = ? AND d.tutor_id = ?').get(id, req.usuario.id);
    if (!d) throw new ErrorHttp(404, 'No encontramos a esa persona en tu cuenta.');
    db.prepare(`UPDATE devs SET consentimiento_en = ${acepta ? AHORA_SQL : 'NULL'}, actualizado_en = ${AHORA_SQL} WHERE usuario_id = ?`).run(id);
    registrar(db, req.usuario.id, acepta ? 'consentimiento_dado' : 'consentimiento_retirado', { entidad: 'dev', id, detalle: d.alias });
    const activos = casosActivos(db, id);
    avisar({ correo, config }, correosAdmins(db), {
      asunto: acepta ? `Autorización de tutor: ${d.alias}` : `Autorización retirada: ${d.alias}`,
      parrafos: [acepta
        ? `El tutor de ${d.alias} autorizó que reciba trabajos.`
        : `El tutor de ${d.alias} retiró su autorización.${activos ? ` Tiene ${activos} caso(s) activo(s): reasígnalos.` : ''}`],
      ruta: `/portal/admin/#dev/${id}`, boton: 'Ver dev',
    });
    res.json({ devs: devsDe(req.usuario.id) });
  });

  return r;
}

// Control total de cuentas para el administrador principal: todas las cuentas (admins, clientes, devs y
// tutores), alta directa con contraseña, cambio de rol, contraseñas, sesiones, bajas y traspaso del rol principal.
import express from 'express';
import { ErrorHttp, texto, email as validarEmail, id as validarId, opcion, booleano, claveNueva, fecha } from '../validar.js';
import { transaccion, AHORA_SQL } from '../db.js';
import { hashClave } from '../seguridad.js';
import { borrarSesionesDe } from '../sesiones.js';
import { crearEnlace } from '../repositorio.js';
import { correoInvitacion, correoRestablecer } from '../plantillas-correo.js';
import { adminPrincipalId, exigirPrincipal, fijarPrincipal } from '../principal.js';
import { registrar, aliasDev, ESTADOS_DEV } from '../casos.js';

const ROLES = ['admin', 'cliente', 'dev', 'tutor'];
const ROLES_EXTRA = ['cliente', 'dev', 'tutor'];
const INICIO = { cliente: '/portal/panel.html', dev: '/portal/dev/', tutor: '/portal/tutor/' };

export function rutasAdminUsuarios({ db, config, correo }) {
  const r = express.Router();
  const noEncontrada = () => new ErrorHttp(404, 'Cuenta no encontrada.');

  function enviarEnlace(usuarioId, enlace) {
    if (!correo.configurado) return false;
    const u = db.prepare('SELECT email, nombre, rol FROM usuarios WHERE id = ?').get(usuarioId);
    const plantilla = enlace.tipo === 'invitacion' ? correoInvitacion : correoRestablecer;
    correo.enviar({ para: u.email, ...plantilla({ nombre: u.nombre, url: enlace.url, horas: enlace.horas, admin: u.rol === 'admin' }, config) });
    return true;
  }

  // Todos los admins pueden saber quién es el principal (el panel muestra u oculta controles según esto).
  r.get('/principal', (req, res) => {
    const id = adminPrincipalId(db, config);
    const u = id ? db.prepare('SELECT id, nombre, email FROM usuarios WHERE id = ?').get(id) : null;
    res.json({ principal: u, soy_principal: id === req.usuario.id });
  });

  // "Ver como": entrar al panel de otra cuenta (no admin), en solo lectura o con lectura y escritura.
  r.post('/ver-como/:id', (req, res) => {
    const id = validarId(req.params.id, 'Cuenta');
    const u = db.prepare('SELECT id, email, rol, activo FROM usuarios WHERE id = ?').get(id);
    if (!u) throw noEncontrada();
    if (u.rol === 'admin') throw new ErrorHttp(409, 'No se puede entrar como otro administrador.');
    if (u.activo !== 1) throw new ErrorHttp(409, 'La cuenta está desactivada.');
    const escritura = req.body?.escritura === true;
    db.prepare('UPDATE sesiones SET como_usuario_id = ?, como_escritura = ? WHERE id = ?').run(id, escritura ? 1 : 0, req.sesion.id);
    registrar(db, req.usuario.id, 'ver_como', { entidad: 'usuario', id, detalle: `${u.email} (${escritura ? 'lectura y escritura' : 'solo lectura'})` });
    res.json({ destino: INICIO[u.rol] });
  });

  // El resto de /usuarios es solo para el principal.
  r.use('/usuarios', (req, res, next) => {
    exigirPrincipal(db, config, req);
    next();
  });

  function cuenta(id) {
    const u = db.prepare(`
      SELECT u.id, u.email, u.rol, u.nombre, u.empresa, u.rut, u.telefono, u.direccion, u.notas_admin, u.activo, u.verificado,
             (u.clave_hash IS NOT NULL) AS tiene_clave, u.creado_en, u.actualizado_en,
             (SELECT COUNT(*) FROM sesiones s WHERE s.usuario_id = u.id AND s.expira_en > ?) AS sesiones_activas,
             (SELECT MAX(s.creada_en) FROM sesiones s WHERE s.usuario_id = u.id) AS ultima_sesion
      FROM usuarios u WHERE u.id = ?`).get(Date.now(), id);
    if (!u) throw noEncontrada();
    const principalId = adminPrincipalId(db, config);
    const extra = {};
    const dev = db.prepare('SELECT alias, estado, fecha_nacimiento, tutor_id, correo_alias, correo_estado FROM devs WHERE usuario_id = ?').get(id);
    if (dev) extra.dev = dev;
    if (u.rol === 'cliente') {
      extra.resumen = db.prepare(`SELECT
        (SELECT COUNT(*) FROM servicios WHERE cliente_id = ?) AS servicios,
        (SELECT COUNT(*) FROM facturas WHERE cliente_id = ?) AS facturas,
        (SELECT COUNT(*) FROM casos WHERE cliente_id = ?) AS casos`).get(id, id, id);
    }
    if (u.rol === 'tutor') {
      extra.supervisados = db.prepare(`SELECT d.usuario_id AS id, d.alias FROM devs d WHERE d.tutor_id = ?`).all(id);
    }
    return {
      ...u, ...extra, roles_extra: rolesExtraDe(id), activo: u.activo === 1, verificado: u.verificado === 1, tiene_clave: u.tiene_clave === 1,
      ultima_sesion: u.ultima_sesion ? new Date(u.ultima_sesion).toISOString() : null,
      principal: u.id === principalId,
    };
  }

  function datos(b) {
    return {
      email: validarEmail(b.email),
      nombre: texto(b.nombre, 'Nombre', { max: 120, requerido: true }),
      empresa: texto(b.empresa, 'Empresa', { max: 120 }),
      rut: texto(b.rut, 'RUT', { max: 20 }),
      telefono: texto(b.telefono, 'Teléfono', { max: 40 }),
      direccion: texto(b.direccion, 'Dirección', { max: 300 }),
      notas_admin: texto(b.notas_admin, 'Notas internas', { max: 2000, multilinea: true }),
    };
  }

  const rolesExtraDe = (id) => db.prepare('SELECT rol FROM usuario_roles WHERE usuario_id = ? ORDER BY rol').all(id).map((x) => x.rol);

  // Roles adicionales pedidos (un admin ya los tiene todos, así que no se guardan).
  function leerRolesExtra(b, rolPrincipal, actuales = []) {
    if (rolPrincipal === 'admin') return [];
    const lista = b.roles_extra === undefined ? actuales : b.roles_extra;
    if (!Array.isArray(lista)) throw new ErrorHttp(400, 'Roles adicionales no válidos.');
    return [...new Set(lista.map((x) => opcion(x, 'Rol adicional', ROLES_EXTRA)))].filter((x) => x !== rolPrincipal).sort();
  }

  // Un admin no guarda roles adicionales, pero sí puede tener ficha de dev (alias y correo @furbytes.xyz).
  const pideDev = (b, rol, rolesExtra) => rol === 'dev' || rolesExtra.includes('dev') || (rol === 'admin' && Array.isArray(b.roles_extra) && b.roles_extra.includes('dev'));

  function guardarRolesExtra(id, roles) {
    db.prepare('DELETE FROM usuario_roles WHERE usuario_id = ?').run(id);
    const ins = db.prepare('INSERT INTO usuario_roles (usuario_id, rol) VALUES (?, ?)');
    for (const rol of roles) ins.run(id, rol);
  }

  function correoLibre(email, excepto = 0) {
    if (db.prepare('SELECT 1 AS si FROM usuarios WHERE email = ? AND id <> ?').get(email, excepto)) {
      throw new ErrorHttp(409, 'Ya existe una cuenta con ese correo.');
    }
  }

  // Para pasar una cuenta a dev hacen falta alias y fecha de nacimiento (si aún no tiene ficha de dev).
  function asegurarFichaDev(id, b) {
    if (db.prepare('SELECT 1 AS si FROM devs WHERE usuario_id = ?').get(id)) return;
    const alias = aliasDev(b.alias);
    const nacimiento = fecha(b.fecha_nacimiento, 'Fecha de nacimiento', { requerido: true });
    if (db.prepare('SELECT 1 AS si FROM devs WHERE alias = ?').get(alias)) throw new ErrorHttp(409, 'Ese alias ya está en uso.');
    const estado = opcion(b.estado_dev ?? 'aprobado', 'Estado del dev', ESTADOS_DEV);
    db.prepare(`INSERT INTO devs (usuario_id, alias, habilidades, fecha_nacimiento, estado) VALUES (?, ?, '', ?, ?)`).run(id, alias, nacimiento, estado);
  }

  r.get('/usuarios', (req, res) => {
    const rol = req.query.rol ? opcion(String(req.query.rol), 'Rol', ROLES) : null;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 100) : '';
    const filtros = [];
    const params = [Date.now()];
    if (rol) {
      filtros.push(`(u.rol = ? OR EXISTS (SELECT 1 FROM usuario_roles r WHERE r.usuario_id = u.id AND r.rol = ?)${rol === 'dev' ? ' OR d.usuario_id IS NOT NULL' : ''})`);
      params.push(rol, rol);
    }
    if (q) {
      filtros.push(`(lower(u.email) LIKE ? OR lower(u.nombre) LIKE ? OR lower(u.empresa) LIKE ? OR lower(COALESCE(d.alias, '')) LIKE ?)`);
      params.push(...Array(4).fill(`%${q}%`));
    }
    const filas = db.prepare(`
      SELECT u.id, u.email, u.rol, u.nombre, u.empresa, u.activo, u.verificado, (u.clave_hash IS NOT NULL) AS tiene_clave, u.creado_en,
             d.alias AS dev_alias, d.estado AS dev_estado,
             (SELECT GROUP_CONCAT(r.rol, ',') FROM usuario_roles r WHERE r.usuario_id = u.id) AS roles_extra,
             (SELECT COUNT(*) FROM sesiones s WHERE s.usuario_id = u.id AND s.expira_en > ?) AS sesiones_activas
      FROM usuarios u LEFT JOIN devs d ON d.usuario_id = u.id
      ${filtros.length ? `WHERE ${filtros.join(' AND ')}` : ''}
      ORDER BY CASE u.rol WHEN 'admin' THEN 0 WHEN 'cliente' THEN 1 WHEN 'dev' THEN 2 ELSE 3 END, u.activo DESC, u.nombre COLLATE NOCASE, u.email`)
      .all(...params);
    const principalId = adminPrincipalId(db, config);
    const conteo = Object.fromEntries(db.prepare('SELECT rol, COUNT(*) AS n FROM usuarios GROUP BY rol').all().map((x) => [x.rol, x.n]));
    res.json({
      usuarios: filas.map((u) => ({ ...u, roles_extra: u.roles_extra ? u.roles_extra.split(',') : [], activo: u.activo === 1, verificado: u.verificado === 1, tiene_clave: u.tiene_clave === 1, principal: u.id === principalId })),
      conteo,
    });
  });

  r.get('/usuarios/:id', (req, res) => res.json({ cuenta: cuenta(validarId(req.params.id, 'Cuenta')) }));

  // Alta completa desde el panel: con contraseña la cuenta queda lista para usarse (y confirmada);
  // sin contraseña se genera una invitación.
  r.post('/usuarios', async (req, res) => {
    const b = req.body ?? {};
    const rol = opcion(b.rol, 'Rol', ROLES);
    const d = datos(b);
    const activo = booleano(b.activo ?? true, 'Activo');
    const rolesExtra = leerRolesExtra(b, rol);
    const clave = b.password ? claveNueva(b.password) : null;
    const hash = clave ? await hashClave(clave) : null;
    correoLibre(d.email);
    const resultado = transaccion(db, () => {
      const id = Number(db.prepare(`INSERT INTO usuarios (email, rol, nombre, empresa, rut, telefono, direccion, notas_admin, clave_hash, activo, verificado)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(d.email, rol, d.nombre, d.empresa, d.rut, d.telefono, d.direccion, d.notas_admin, hash, activo ? 1 : 0, hash ? 1 : 0).lastInsertRowid);
      if (pideDev(b, rol, rolesExtra)) asegurarFichaDev(id, b);
      guardarRolesExtra(id, rolesExtra);
      registrar(db, req.usuario.id, 'cuenta_creada', { entidad: 'usuario', id, detalle: `${rol}: ${d.email}` });
      const enlace = !hash && activo ? crearEnlace(db, config, req, id, 'invitacion') : null;
      return { id, enlace };
    });
    const correoEnviado = resultado.enlace && b.enviar_correo !== false ? enviarEnlace(resultado.id, resultado.enlace) : false;
    res.status(201).json({ cuenta: cuenta(resultado.id), enlace: resultado.enlace, correo_enviado: correoEnviado });
  });

  r.put('/usuarios/:id', (req, res) => {
    const id = validarId(req.params.id, 'Cuenta');
    const antes = cuenta(id);
    const b = req.body ?? {};
    const d = datos(b);
    const rol = opcion(b.rol ?? antes.rol, 'Rol', ROLES);
    const activo = booleano(b.activo ?? antes.activo, 'Activo');
    const verificado = booleano(b.verificado ?? antes.verificado, 'Correo confirmado');
    const rolesExtra = leerRolesExtra(b, rol, antes.roles_extra);
    const yo = id === req.usuario.id;
    if (yo && rol !== 'admin') throw new ErrorHttp(409, 'No puedes quitarte el rol de administrador.');
    if (yo && !activo) throw new ErrorHttp(409, 'No puedes desactivar tu propia cuenta.');
    correoLibre(d.email, id);
    const cambiaCorreo = d.email.toLowerCase() !== antes.email.toLowerCase();
    transaccion(db, () => {
      if (antes.rol === 'admin' && (rol !== 'admin' || !activo)) {
        const otros = db.prepare(`SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1 AND id <> ?`).get(id).n;
        if (otros === 0) throw new ErrorHttp(409, 'Debe quedar al menos un administrador activo.');
      }
      if (pideDev(b, rol, rolesExtra)) asegurarFichaDev(id, b);
      guardarRolesExtra(id, rolesExtra);
      db.prepare(`UPDATE usuarios SET email = ?, rol = ?, nombre = ?, empresa = ?, rut = ?, telefono = ?, direccion = ?, notas_admin = ?,
        activo = ?, verificado = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`)
        .run(d.email, rol, d.nombre, d.empresa, d.rut, d.telefono, d.direccion, d.notas_admin, activo ? 1 : 0, verificado ? 1 : 0, id);
      if (cambiaCorreo) db.prepare('DELETE FROM enlaces WHERE usuario_id = ? AND usado_en IS NULL').run(id);
      // Cambiar el rol o desactivar la cuenta cierra sus sesiones: así no queda nadie con permisos viejos.
      if (!activo || rol !== antes.rol) borrarSesionesDe(db, id);
      const cambios = [rol !== antes.rol ? `rol ${antes.rol} → ${rol}` : '',
        rolesExtra.join() !== antes.roles_extra.join() ? `roles adicionales: ${rolesExtra.join(', ') || 'ninguno'}` : '', activo !== antes.activo ? (activo ? 'activada' : 'desactivada') : ''].filter(Boolean);
      registrar(db, req.usuario.id, 'cuenta_editada', { entidad: 'usuario', id, detalle: cambios.join(', ') });
    });
    res.json({ cuenta: cuenta(id), correo_cambiado: cambiaCorreo });
  });

  // Fija una contraseña nueva sin pasar por correo. Cierra todas sus sesiones.
  r.post('/usuarios/:id/clave', async (req, res) => {
    const id = validarId(req.params.id, 'Cuenta');
    if (id === req.usuario.id) throw new ErrorHttp(409, 'Para tu propia contraseña usa "Mi cuenta".');
    cuenta(id);
    const hash = await hashClave(claveNueva(req.body?.password));
    transaccion(db, () => {
      db.prepare(`UPDATE usuarios SET clave_hash = ?, verificado = 1, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(hash, id);
      db.prepare('DELETE FROM enlaces WHERE usuario_id = ? AND usado_en IS NULL').run(id);
      borrarSesionesDe(db, id);
      registrar(db, req.usuario.id, 'clave_fijada', { entidad: 'usuario', id });
    });
    res.json({ cuenta: cuenta(id) });
  });

  r.post('/usuarios/:id/enlace', (req, res) => {
    const id = validarId(req.params.id, 'Cuenta');
    const u = cuenta(id);
    if (!u.activo) throw new ErrorHttp(409, 'La cuenta está desactivada.');
    const enlace = crearEnlace(db, config, req, id, u.tiene_clave ? 'restablecer' : 'invitacion');
    res.status(201).json({ enlace, correo_enviado: req.body?.enviar_correo === false ? false : enviarEnlace(id, enlace) });
  });

  r.post('/usuarios/:id/cerrar-sesiones', (req, res) => {
    const id = validarId(req.params.id, 'Cuenta');
    cuenta(id);
    if (id === req.usuario.id) borrarSesionesDe(db, id, { excepto: req.sesion?.id ?? null });
    else borrarSesionesDe(db, id);
    registrar(db, req.usuario.id, 'sesiones_cerradas', { entidad: 'usuario', id });
    res.json({ cuenta: cuenta(id) });
  });

  r.put('/usuarios/:id/principal', (req, res) => {
    const id = validarId(req.params.id, 'Cuenta');
    const u = cuenta(id);
    if (u.rol !== 'admin' || !u.activo) throw new ErrorHttp(409, 'El principal debe ser un administrador activo.');
    fijarPrincipal(db, id);
    registrar(db, req.usuario.id, 'principal_traspasado', { entidad: 'usuario', id, detalle: u.email });
    res.json({ cuenta: cuenta(id) });
  });

  // Borrado definitivo. Solo para cuentas sin facturas ni pagos asociados (para esas, desactívalas).
  r.delete('/usuarios/:id', (req, res) => {
    const id = validarId(req.params.id, 'Cuenta');
    if (id === req.usuario.id) throw new ErrorHttp(409, 'No puedes borrar tu propia cuenta.');
    const u = cuenta(id);
    if (u.principal) throw new ErrorHttp(409, 'No se puede borrar al administrador principal.');
    const facturas = db.prepare('SELECT COUNT(*) AS n FROM facturas WHERE cliente_id = ?').get(id).n;
    if (facturas) throw new ErrorHttp(409, 'Esta cuenta tiene facturas: desactívala en vez de borrarla.');
    transaccion(db, () => {
      if (u.rol === 'admin') {
        const otros = db.prepare(`SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1 AND id <> ?`).get(id).n;
        if (otros === 0) throw new ErrorHttp(409, 'Debe quedar al menos un administrador activo.');
      }
      db.prepare('DELETE FROM usuarios WHERE id = ?').run(id);
      registrar(db, req.usuario.id, 'cuenta_borrada', { entidad: 'usuario', detalle: `${u.rol}: ${u.email}` });
    });
    res.json({ ok: true });
  });

  return r;
}

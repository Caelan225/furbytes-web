// API de administración (solo rol admin; el control se hace al montar el router en app.js).
import express from 'express';
import {
  hoyISO, sumarPorMoneda, calcularTotales, MONEDAS, PERIODICIDADES, ESTADOS_SERVICIO, ESTADOS_FACTURA, METODOS_PAGO,
} from '../facturas.js';
import {
  listarFacturas, obtenerFactura, facturaBase, listarPagos, listarServicios, registrarPago, borrarPago, crearEnlace,
} from '../repositorio.js';
import {
  ErrorHttp, texto, email as validarEmail, id as validarId, fecha, opcion, booleano, moneda as validarMoneda, importe, cantidad,
} from '../validar.js';
import { transaccion, AHORA_SQL } from '../db.js';
import { borrarSesionesDe } from '../sesiones.js';
import { avisarFacturaEmitida, avisarPago } from '../avisos.js';
import { correoInvitacion, correoRestablecer } from '../plantillas-correo.js';
import { exigirPrincipal, esPrincipal } from '../principal.js';

const IMPORTE_MAXIMO = 1e15; // centésimas; muy por debajo de Number.MAX_SAFE_INTEGER

export function rutasAdmin({ db, config, correo }) {
  const r = express.Router();
  const ctx = { db, config, correo };

  // Envía el enlace de invitación o restablecimiento al cliente. Devuelve si se intentó enviar.
  function enviarEnlace(usuarioId, enlace) {
    if (!correo.configurado) return false;
    const u = db.prepare('SELECT email, nombre, rol FROM usuarios WHERE id = ?').get(usuarioId);
    const plantilla = enlace.tipo === 'invitacion' ? correoInvitacion : correoRestablecer;
    correo.enviar({ para: u.email, ...plantilla({ nombre: u.nombre, url: enlace.url, horas: enlace.horas, admin: u.rol === 'admin' }, config) });
    return true;
  }
  const hoy = () => hoyISO(config.zona);
  const noEncontrado = (que) => new ErrorHttp(404, `${que} no encontrado.`);

  // ------------------------------------------------------------------ resumen
  r.get('/resumen', (req, res) => {
    const h = hoy();
    const facturas = listarFacturas(db, h);
    const pendientes = facturas.filter((f) => f.estado === 'pendiente' || f.estado === 'vencida');
    const vencidas = pendientes.filter((f) => f.estado === 'vencida');
    const ingresos = db.prepare(`
      SELECT f.moneda, SUM(p.importe) AS importe FROM pagos p JOIN facturas f ON f.id = p.factura_id
      WHERE substr(p.fecha, 1, 7) = ? GROUP BY f.moneda ORDER BY f.moneda`).all(h.slice(0, 7));
    const activos = db.prepare(`SELECT COUNT(*) AS n FROM usuarios WHERE (rol = 'cliente' OR EXISTS (SELECT 1 FROM usuario_roles ur WHERE ur.usuario_id = usuarios.id AND ur.rol = 'cliente')) AND activo = 1`).get().n;
    res.json({
      hoy: h,
      pendiente: sumarPorMoneda(pendientes, 'saldo'),
      facturas_pendientes: pendientes.length,
      vencido: sumarPorMoneda(vencidas, 'saldo'),
      facturas_vencidas: vencidas,
      ingresos_mes: ingresos.map((x) => ({ moneda: x.moneda, importe: x.importe })),
      clientes_activos: activos,
      proximas: pendientes.filter((f) => f.estado === 'pendiente')
        .sort((a, b) => a.fecha_vencimiento.localeCompare(b.fecha_vencimiento)).slice(0, 10),
    });
  });

  // ------------------------------------------------------------------ clientes
  const CAMPOS_CLIENTE = 'id, email, nombre, empresa, rut, telefono, direccion, notas_admin, activo, creado_en, (clave_hash IS NOT NULL) AS tiene_clave';

  function presentarCliente(c) {
    return { ...c, activo: c.activo === 1, tiene_clave: c.tiene_clave === 1 };
  }

  function obtenerCliente(id) {
    const c = db.prepare(`SELECT ${CAMPOS_CLIENTE} FROM usuarios WHERE id = ? AND (rol = 'cliente' OR EXISTS (SELECT 1 FROM usuario_roles ur WHERE ur.usuario_id = usuarios.id AND ur.rol = 'cliente'))`).get(id);
    if (!c) throw noEncontrado('Cliente');
    return presentarCliente(c);
  }

  function validarCliente(b) {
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

  function correoLibre(email, excepto = 0) {
    if (db.prepare('SELECT 1 AS si FROM usuarios WHERE email = ? AND id <> ?').get(email, excepto)) {
      throw new ErrorHttp(409, 'Ya existe una cuenta con ese correo.');
    }
  }

  r.get('/clientes', (req, res) => {
    const filas = db.prepare(`
      SELECT u.id, u.email, u.nombre, u.empresa, u.activo, (u.clave_hash IS NOT NULL) AS tiene_clave,
        (SELECT COUNT(*) FROM servicios s WHERE s.cliente_id = u.id AND s.estado = 'activo') AS servicios_activos,
        (SELECT COUNT(*) FROM facturas f WHERE f.cliente_id = u.id AND f.estado = 'pendiente') AS facturas_pendientes
      FROM usuarios u WHERE (u.rol = 'cliente' OR EXISTS (SELECT 1 FROM usuario_roles ur WHERE ur.usuario_id = u.id AND ur.rol = 'cliente'))
      ORDER BY u.activo DESC, u.nombre COLLATE NOCASE, u.email`).all();
    res.json({ clientes: filas.map(presentarCliente) });
  });

  r.post('/clientes', (req, res) => {
    const datos = validarCliente(req.body ?? {});
    correoLibre(datos.email);
    const resultado = transaccion(db, () => {
      const ins = db.prepare(`INSERT INTO usuarios (email, rol, nombre, empresa, rut, telefono, direccion, notas_admin)
        VALUES (?, 'cliente', ?, ?, ?, ?, ?, ?)`)
        .run(datos.email, datos.nombre, datos.empresa, datos.rut, datos.telefono, datos.direccion, datos.notas_admin);
      const id = Number(ins.lastInsertRowid);
      return { id, enlace: crearEnlace(db, config, req, id, 'invitacion') };
    });
    const correoEnviado = enviarEnlace(resultado.id, resultado.enlace);
    res.status(201).json({ cliente: obtenerCliente(resultado.id), enlace: resultado.enlace, correo_enviado: correoEnviado });
  });

  r.get('/clientes/:id', (req, res) => {
    const id = validarId(req.params.id, 'Cliente');
    const cliente = obtenerCliente(id);
    res.json({
      cliente,
      servicios: listarServicios(db, { clienteId: id }),
      facturas: listarFacturas(db, hoy(), { clienteId: id }),
      pagos: listarPagos(db, { clienteId: id }),
    });
  });

  r.put('/clientes/:id', (req, res) => {
    const id = validarId(req.params.id, 'Cliente');
    obtenerCliente(id);
    const b = req.body ?? {};
    const datos = validarCliente(b);
    const activo = booleano(b.activo ?? true, 'Activo');
    correoLibre(datos.email, id);
    db.prepare(`UPDATE usuarios SET email = ?, nombre = ?, empresa = ?, rut = ?, telefono = ?, direccion = ?, notas_admin = ?,
      activo = ?, actualizado_en = ${AHORA_SQL} WHERE id = ? AND (rol = 'cliente' OR EXISTS (SELECT 1 FROM usuario_roles ur WHERE ur.usuario_id = usuarios.id AND ur.rol = 'cliente'))`)
      .run(datos.email, datos.nombre, datos.empresa, datos.rut, datos.telefono, datos.direccion, datos.notas_admin, activo ? 1 : 0, id);
    if (!activo) borrarSesionesDe(db, id);
    res.json({ cliente: obtenerCliente(id) });
  });

  // Solo se borra un cliente sin facturas emitidas; si las tiene, hay que desactivarlo.
  r.delete('/clientes/:id', (req, res) => {
    const id = validarId(req.params.id, 'Cliente');
    obtenerCliente(id);
    transaccion(db, () => {
      if (db.prepare(`SELECT 1 AS si FROM facturas WHERE cliente_id = ? AND estado <> 'borrador' LIMIT 1`).get(id)) {
        throw new ErrorHttp(409, 'El cliente tiene facturas emitidas. Desactívalo en lugar de borrarlo.');
      }
      db.prepare(`DELETE FROM facturas WHERE cliente_id = ? AND estado = 'borrador'`).run(id);
      db.prepare(`DELETE FROM usuarios WHERE id = ? AND rol = 'cliente'`).run(id);
    });
    res.json({ ok: true });
  });

  // Enlace de invitación (primera contraseña) o de restablecimiento. No se envía por correo:
  // el admin lo copia y se lo hace llegar al cliente.
  r.post('/clientes/:id/enlace', (req, res) => {
    const id = validarId(req.params.id, 'Cliente');
    const cliente = obtenerCliente(id);
    if (!cliente.activo) throw new ErrorHttp(409, 'El cliente está desactivado.');
    const tipo = opcion(req.body?.tipo, 'Tipo de enlace', ['invitacion', 'restablecer']);
    const enlace = crearEnlace(db, config, req, id, tipo);
    res.status(201).json({ enlace, correo_enviado: enviarEnlace(id, enlace) });
  });

  // ------------------------------------------------------------------ cuentas de administrador
  // Los admins se crean sin contraseña y reciben un enlace de invitación para elegirla.
  const CAMPOS_ADMIN = `id, email, nombre, empresa, rut, telefono, direccion, notas_admin, activo, creado_en, actualizado_en,
    (clave_hash IS NOT NULL) AS tiene_clave`;
  const presentarAdmin = (a, yoId) => ({
    ...a, activo: a.activo === 1, tiene_clave: a.tiene_clave === 1, soy_yo: a.id === yoId, principal: esPrincipal(db, config, a.id),
  });

  function obtenerAdmin(id) {
    const a = db.prepare(`SELECT ${CAMPOS_ADMIN} FROM usuarios WHERE id = ? AND rol = 'admin'`).get(id);
    if (!a) throw noEncontrado('Administrador');
    return a;
  }

  r.get('/cuentas', (req, res) => {
    const filas = db.prepare(`SELECT ${CAMPOS_ADMIN} FROM usuarios WHERE rol = 'admin' ORDER BY creado_en, id`).all();
    res.json({ cuentas: filas.map((a) => presentarAdmin(a, req.usuario.id)) });
  });

  r.post('/cuentas', (req, res) => {
    exigirPrincipal(db, config, req);
    const b = req.body ?? {};
    const email = validarEmail(b.email);
    const nombre = texto(b.nombre, 'Nombre', { max: 120, requerido: true });
    correoLibre(email);
    const resultado = transaccion(db, () => {
      const id = Number(db.prepare(`INSERT INTO usuarios (email, rol, nombre) VALUES (?, 'admin', ?)`).run(email, nombre).lastInsertRowid);
      return { id, enlace: crearEnlace(db, config, req, id, 'invitacion') };
    });
    const correoEnviado = enviarEnlace(resultado.id, resultado.enlace);
    res.status(201).json({ cuenta: presentarAdmin(obtenerAdmin(resultado.id), req.usuario.id), enlace: resultado.enlace, correo_enviado: correoEnviado });
  });

  // Editar todos los datos de un admin (incluida la cuenta propia) y activarlo o desactivarlo.
  // Nadie puede desactivarse a sí mismo ni dejar el panel sin admins activos.
  r.put('/cuentas/:id', (req, res) => {
    const id = validarId(req.params.id, 'Administrador');
    if (id !== req.usuario.id) exigirPrincipal(db, config, req);
    const antes = obtenerAdmin(id);
    const b = req.body ?? {};
    const d = validarCliente(b);
    const activo = booleano(b.activo ?? true, 'Activo');
    correoLibre(d.email, id);
    const cambiaCorreo = d.email.toLowerCase() !== antes.email.toLowerCase();
    transaccion(db, () => {
      if (!activo) {
        if (id === req.usuario.id) throw new ErrorHttp(409, 'No puedes desactivar tu propia cuenta.');
        const otros = db.prepare(`SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1 AND id <> ?`).get(id).n;
        if (otros === 0) throw new ErrorHttp(409, 'Debe quedar al menos un administrador activo.');
      }
      db.prepare(`UPDATE usuarios SET email = ?, nombre = ?, empresa = ?, rut = ?, telefono = ?, direccion = ?, notas_admin = ?,
        activo = ?, actualizado_en = ${AHORA_SQL} WHERE id = ? AND rol = 'admin'`)
        .run(d.email, d.nombre, d.empresa, d.rut, d.telefono, d.direccion, d.notas_admin, activo ? 1 : 0, id);
      // Los enlaces pendientes se mandaron al correo anterior: dejan de valer.
      if (cambiaCorreo) db.prepare('DELETE FROM enlaces WHERE usuario_id = ? AND usado_en IS NULL').run(id);
      if (!activo) borrarSesionesDe(db, id);
    });
    res.json({ cuenta: presentarAdmin(obtenerAdmin(id), req.usuario.id), correo_cambiado: cambiaCorreo });
  });

  r.post('/cuentas/:id/enlace', (req, res) => {
    const id = validarId(req.params.id, 'Administrador');
    if (id !== req.usuario.id) exigirPrincipal(db, config, req);
    const a = obtenerAdmin(id);
    if (a.activo !== 1) throw new ErrorHttp(409, 'La cuenta está desactivada.');
    const tipo = a.tiene_clave === 1 ? 'restablecer' : 'invitacion';
    const enlace = crearEnlace(db, config, req, id, tipo);
    res.status(201).json({ enlace, correo_enviado: enviarEnlace(id, enlace) });
  });

  // ------------------------------------------------------------------ catálogo de servicios
  // Plantillas reutilizables. Borrarlas o cambiarlas no toca los servicios ya creados en clientes.
  const presentarCatalogo = (c) => ({ ...c, activo: c.activo === 1 });

  function validarCatalogo(b) {
    const mon = validarMoneda(b.moneda);
    const precioTexto = typeof b.precio === 'number' ? String(b.precio) : (b.precio ?? '');
    return {
      grupo: texto(b.grupo, 'Grupo', { max: 80 }),
      nombre: texto(b.nombre, 'Nombre', { max: 150, requerido: true }),
      descripcion: texto(b.descripcion, 'Descripción', { max: 2000, multilinea: true }),
      periodicidad: opcion(b.periodicidad, 'Periodicidad', PERIODICIDADES),
      precio: String(precioTexto).trim() === '' ? null : importe(precioTexto, 'Precio sugerido', mon),
      moneda: mon,
      activo: booleano(b.activo ?? true, 'Activo'),
    };
  }

  function obtenerItemCatalogo(id) {
    const c = db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id);
    if (!c) throw noEncontrado('Servicio del catálogo');
    return c;
  }

  r.get('/catalogo', (req, res) => {
    const soloActivos = req.query.activos === '1';
    const filas = db.prepare(`SELECT * FROM catalogo ${soloActivos ? 'WHERE activo = 1' : ''}
      ORDER BY (SELECT MIN(c2.orden) FROM catalogo c2 WHERE c2.grupo = catalogo.grupo), grupo, orden, nombre COLLATE NOCASE`).all();
    res.json({ catalogo: filas.map(presentarCatalogo) });
  });

  r.post('/catalogo', (req, res) => {
    const c = validarCatalogo(req.body ?? {});
    const orden = db.prepare('SELECT COALESCE(MAX(orden), 0) + 10 AS n FROM catalogo').get().n;
    const ins = db.prepare(`INSERT INTO catalogo (grupo, nombre, descripcion, periodicidad, precio, moneda, activo, orden)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(c.grupo, c.nombre, c.descripcion, c.periodicidad, c.precio, c.moneda, c.activo ? 1 : 0, orden);
    res.status(201).json({ item: presentarCatalogo(obtenerItemCatalogo(Number(ins.lastInsertRowid))) });
  });

  r.put('/catalogo/:id', (req, res) => {
    const id = validarId(req.params.id, 'Servicio del catálogo');
    obtenerItemCatalogo(id);
    const c = validarCatalogo(req.body ?? {});
    db.prepare(`UPDATE catalogo SET grupo = ?, nombre = ?, descripcion = ?, periodicidad = ?, precio = ?, moneda = ?, activo = ?,
      actualizado_en = ${AHORA_SQL} WHERE id = ?`)
      .run(c.grupo, c.nombre, c.descripcion, c.periodicidad, c.precio, c.moneda, c.activo ? 1 : 0, id);
    res.json({ item: presentarCatalogo(obtenerItemCatalogo(id)) });
  });

  r.delete('/catalogo/:id', (req, res) => {
    const id = validarId(req.params.id, 'Servicio del catálogo');
    const r2 = db.prepare('DELETE FROM catalogo WHERE id = ?').run(id);
    if (Number(r2.changes) === 0) throw noEncontrado('Servicio del catálogo');
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ servicios
  function validarServicio(b) {
    const mon = validarMoneda(b.moneda);
    return {
      nombre: texto(b.nombre, 'Nombre', { max: 150, requerido: true }),
      descripcion: texto(b.descripcion, 'Descripción', { max: 2000, multilinea: true }),
      precio: importe(b.precio, 'Precio', mon),
      moneda: mon,
      periodicidad: opcion(b.periodicidad, 'Periodicidad', PERIODICIDADES),
      estado: opcion(b.estado ?? 'activo', 'Estado', ESTADOS_SERVICIO),
      fecha_inicio: fecha(b.fecha_inicio, 'Fecha de inicio', { requerido: true }),
      proxima_renovacion: fecha(b.proxima_renovacion, 'Próxima renovación'),
    };
  }

  r.get('/servicios', (req, res) => {
    const clienteId = req.query.cliente_id ? validarId(req.query.cliente_id, 'Cliente') : null;
    res.json({ servicios: listarServicios(db, { clienteId }) });
  });

  r.post('/servicios', (req, res) => {
    const b = req.body ?? {};
    const clienteId = validarId(b.cliente_id, 'Cliente');
    obtenerCliente(clienteId);
    const s = validarServicio(b);
    const ins = db.prepare(`INSERT INTO servicios (cliente_id, nombre, descripcion, precio, moneda, periodicidad, estado, fecha_inicio, proxima_renovacion)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(clienteId, s.nombre, s.descripcion, s.precio, s.moneda, s.periodicidad, s.estado, s.fecha_inicio, s.proxima_renovacion);
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  r.put('/servicios/:id', (req, res) => {
    const id = validarId(req.params.id, 'Servicio');
    if (!db.prepare('SELECT 1 AS si FROM servicios WHERE id = ?').get(id)) throw noEncontrado('Servicio');
    const s = validarServicio(req.body ?? {});
    db.prepare(`UPDATE servicios SET nombre = ?, descripcion = ?, precio = ?, moneda = ?, periodicidad = ?, estado = ?,
      fecha_inicio = ?, proxima_renovacion = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`)
      .run(s.nombre, s.descripcion, s.precio, s.moneda, s.periodicidad, s.estado, s.fecha_inicio, s.proxima_renovacion, id);
    res.json({ ok: true });
  });

  r.delete('/servicios/:id', (req, res) => {
    const id = validarId(req.params.id, 'Servicio');
    const r2 = db.prepare('DELETE FROM servicios WHERE id = ?').run(id);
    if (Number(r2.changes) === 0) throw noEncontrado('Servicio');
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ facturas
  function validarFactura(b) {
    const mon = validarMoneda(b.moneda);
    const fecha_emision = fecha(b.fecha_emision, 'Fecha de emisión') ?? hoy();
    const fecha_vencimiento = fecha(b.fecha_vencimiento, 'Vencimiento', { requerido: true });
    if (fecha_vencimiento < fecha_emision) throw new ErrorHttp(400, 'El vencimiento no puede ser anterior a la emisión.');
    if (!Array.isArray(b.lineas) || b.lineas.length === 0) throw new ErrorHttp(400, 'Añade al menos una línea.');
    if (b.lineas.length > 100) throw new ErrorHttp(400, 'Máximo 100 líneas por factura.');
    const lineas = b.lineas.map((l, i) => {
      const x = l && typeof l === 'object' ? l : {};
      return {
        descripcion: texto(x.descripcion, `Línea ${i + 1}: descripción`, { max: 300, requerido: true }),
        cantidad: cantidad(x.cantidad ?? '1', `Línea ${i + 1}: cantidad`),
        precio_unitario: importe(x.precio_unitario, `Línea ${i + 1}: precio`, mon),
        servicio_id: x.servicio_id ? validarId(x.servicio_id, `Línea ${i + 1}: servicio`) : null,
      };
    });
    const calculo = calcularTotales(lineas, mon);
    if (calculo.total > IMPORTE_MAXIMO) throw new ErrorHttp(400, 'El total de la factura es demasiado grande.');
    return {
      moneda: mon, fecha_emision, fecha_vencimiento,
      notas: texto(b.notas, 'Notas', { max: 2000, multilinea: true }),
      lineas: calculo.lineas, total: calculo.total,
    };
  }

  // Los servicios enlazados a líneas deben ser del mismo cliente.
  function comprobarServicios(lineas, clienteId) {
    const consulta = db.prepare('SELECT 1 AS si FROM servicios WHERE id = ? AND cliente_id = ?');
    for (const l of lineas) {
      if (l.servicio_id && !consulta.get(l.servicio_id, clienteId)) {
        throw new ErrorHttp(400, 'Una línea hace referencia a un servicio que no es de este cliente.');
      }
    }
  }

  function guardarLineas(facturaId, lineas) {
    db.prepare('DELETE FROM factura_lineas WHERE factura_id = ?').run(facturaId);
    const ins = db.prepare(`INSERT INTO factura_lineas (factura_id, orden, descripcion, cantidad, precio_unitario, importe, servicio_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    lineas.forEach((l, i) => ins.run(facturaId, i + 1, l.descripcion, l.cantidad, l.precio_unitario, l.importe, l.servicio_id));
  }

  // Numeración correlativa: se asigna al emitir (los borradores no consumen número).
  function emitir(facturaId) {
    transaccion(db, () => {
      const f = db.prepare('SELECT estado, total FROM facturas WHERE id = ?').get(facturaId);
      if (!f) throw noEncontrado('Factura');
      if (f.estado !== 'borrador') throw new ErrorHttp(409, 'Solo se puede emitir un borrador.');
      if (f.total <= 0) throw new ErrorHttp(400, 'No se puede emitir una factura con total 0.');
      const max = db.prepare('SELECT MAX(numero) AS m FROM facturas').get().m;
      const numero = max == null ? config.facturaInicial : Math.max(Number(max) + 1, config.facturaInicial);
      db.prepare(`UPDATE facturas SET estado = 'pendiente', numero = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(numero, facturaId);
      // Si ya vence dentro del plazo del recordatorio, no se manda otro aviso además del de emisión.
      db.prepare(`UPDATE facturas SET aviso_previo_en = ? WHERE id = ? AND fecha_vencimiento <= date(?, ?)`)
        .run(hoy(), facturaId, hoy(), `+${config.recordatorioDias} days`);
    });
  }

  function detalle(id) {
    const factura = obtenerFactura(db, hoy(), id);
    if (!factura) throw noEncontrado('Factura');
    return factura;
  }

  r.get('/facturas', (req, res) => {
    const clienteId = req.query.cliente_id ? validarId(req.query.cliente_id, 'Cliente') : null;
    const estado = req.query.estado ? opcion(req.query.estado, 'Estado', [...ESTADOS_FACTURA, 'vencida']) : null;
    res.json({ facturas: listarFacturas(db, hoy(), { clienteId, estado }) });
  });

  r.get('/facturas/:id', (req, res) => {
    res.json({ factura: detalle(validarId(req.params.id, 'Factura')), emisor: config.emisor });
  });

  r.post('/facturas', (req, res) => {
    const b = req.body ?? {};
    const clienteId = validarId(b.cliente_id, 'Cliente');
    obtenerCliente(clienteId);
    const datos = validarFactura(b);
    comprobarServicios(datos.lineas, clienteId);
    const id = transaccion(db, () => {
      const ins = db.prepare(`INSERT INTO facturas (cliente_id, fecha_emision, fecha_vencimiento, moneda, estado, notas, total)
        VALUES (?, ?, ?, ?, 'borrador', ?, ?)`)
        .run(clienteId, datos.fecha_emision, datos.fecha_vencimiento, datos.moneda, datos.notas, datos.total);
      const nuevo = Number(ins.lastInsertRowid);
      guardarLineas(nuevo, datos.lineas);
      if (b.emitir === true) emitir(nuevo);
      return nuevo;
    });
    if (b.emitir === true) avisarFacturaEmitida(ctx, id);
    res.status(201).json({ factura: detalle(id) });
  });

  // Borrador: se puede cambiar todo. Pendiente: solo vencimiento y notas. Pagada/anulada: nada.
  r.put('/facturas/:id', (req, res) => {
    const id = validarId(req.params.id, 'Factura');
    const f = db.prepare('SELECT id, estado, cliente_id, fecha_emision FROM facturas WHERE id = ?').get(id);
    if (!f) throw noEncontrado('Factura');
    const b = req.body ?? {};
    if (f.estado === 'borrador') {
      const clienteId = b.cliente_id ? validarId(b.cliente_id, 'Cliente') : f.cliente_id;
      obtenerCliente(clienteId);
      const datos = validarFactura(b);
      comprobarServicios(datos.lineas, clienteId);
      transaccion(db, () => {
        db.prepare(`UPDATE facturas SET cliente_id = ?, fecha_emision = ?, fecha_vencimiento = ?, moneda = ?, notas = ?, total = ?,
          actualizado_en = ${AHORA_SQL} WHERE id = ?`)
          .run(clienteId, datos.fecha_emision, datos.fecha_vencimiento, datos.moneda, datos.notas, datos.total, id);
        guardarLineas(id, datos.lineas);
        if (b.emitir === true) emitir(id);
      });
    } else if (f.estado === 'pendiente') {
      const vencimiento = fecha(b.fecha_vencimiento, 'Vencimiento', { requerido: true });
      if (vencimiento < f.fecha_emision) throw new ErrorHttp(400, 'El vencimiento no puede ser anterior a la emisión.');
      const notas = texto(b.notas, 'Notas', { max: 2000, multilinea: true });
      // Si cambia el vencimiento, los recordatorios vuelven a enviarse según la nueva fecha.
      db.prepare(`UPDATE facturas SET fecha_vencimiento = ?, notas = ?,
        aviso_previo_en = CASE WHEN fecha_vencimiento <> ? THEN NULL ELSE aviso_previo_en END,
        aviso_vencida_en = CASE WHEN fecha_vencimiento <> ? THEN NULL ELSE aviso_vencida_en END,
        actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(vencimiento, notas, vencimiento, vencimiento, id);
    } else {
      throw new ErrorHttp(409, 'Una factura pagada o anulada no se puede modificar.');
    }
    if (f.estado === 'borrador' && b.emitir === true) avisarFacturaEmitida(ctx, id);
    res.json({ factura: detalle(id) });
  });

  r.post('/facturas/:id/emitir', (req, res) => {
    const id = validarId(req.params.id, 'Factura');
    emitir(id);
    avisarFacturaEmitida(ctx, id);
    res.json({ factura: detalle(id) });
  });

  r.post('/facturas/:id/anular', (req, res) => {
    const id = validarId(req.params.id, 'Factura');
    transaccion(db, () => {
      const f = facturaBase(db, id);
      if (!f) throw noEncontrado('Factura');
      if (f.estado !== 'pendiente') throw new ErrorHttp(409, 'Solo se pueden anular facturas pendientes o vencidas (los borradores se borran).');
      if (f.pagado > 0) throw new ErrorHttp(409, 'La factura tiene pagos registrados. Bórralos antes de anularla.');
      db.prepare(`UPDATE facturas SET estado = 'anulada', actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(id);
    });
    res.json({ factura: detalle(id) });
  });

  // Marca como pagada registrando un pago por el saldo pendiente (así el historial cuadra).
  r.post('/facturas/:id/pagada', (req, res) => {
    const id = validarId(req.params.id, 'Factura');
    const f = facturaBase(db, id);
    if (!f) throw noEncontrado('Factura');
    if (f.estado !== 'pendiente') throw new ErrorHttp(409, 'La factura no está pendiente.');
    const datos = validarPago({ ...(req.body ?? {}), importe: 'saldo' }, f);
    const saldo = f.total - f.pagado;
    transaccion(db, () => {
      if (saldo > 0) registrarPago(db, { facturaId: id, ...datos, importe: saldo });
      else db.prepare(`UPDATE facturas SET estado = 'pagada', pagada_en = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(datos.fecha, id);
    });
    if (saldo > 0) avisarPago(ctx, id, saldo);
    res.json({ factura: detalle(id) });
  });

  r.delete('/facturas/:id', (req, res) => {
    const id = validarId(req.params.id, 'Factura');
    const f = db.prepare('SELECT estado FROM facturas WHERE id = ?').get(id);
    if (!f) throw noEncontrado('Factura');
    if (f.estado !== 'borrador') throw new ErrorHttp(409, 'Solo se pueden borrar borradores. Las facturas emitidas se anulan.');
    db.prepare('DELETE FROM facturas WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ pagos
  // importe === 'saldo' se usa internamente para "marcar como pagada" (no se valida el importe).
  function validarPago(b, factura) {
    return {
      importe: b.importe === 'saldo' ? 0 : importe(b.importe, 'Importe', factura.moneda, { positivo: true }),
      fecha: fecha(b.fecha, 'Fecha') ?? hoy(),
      metodo: opcion(b.metodo ?? 'transferencia', 'Método', METODOS_PAGO),
      referencia: texto(b.referencia, 'Referencia', { max: 120 }),
      nota: texto(b.nota, 'Nota', { max: 500, multilinea: true }),
    };
  }

  r.get('/pagos', (req, res) => {
    const clienteId = req.query.cliente_id ? validarId(req.query.cliente_id, 'Cliente') : null;
    res.json({ pagos: listarPagos(db, { clienteId }) });
  });

  r.post('/pagos', (req, res) => {
    const b = req.body ?? {};
    const facturaId = validarId(b.factura_id, 'Factura');
    const f = facturaBase(db, facturaId);
    if (!f) throw noEncontrado('Factura');
    const datos = validarPago(b, f);
    const id = registrarPago(db, { facturaId, ...datos });
    avisarPago(ctx, facturaId, datos.importe);
    res.status(201).json({ id, factura: detalle(facturaId) });
  });

  r.delete('/pagos/:id', (req, res) => {
    borrarPago(db, validarId(req.params.id, 'Pago'));
    res.json({ ok: true });
  });

  // Listas para los formularios del panel.
  r.get('/opciones', (req, res) => {
    res.json({ monedas: Object.keys(MONEDAS), periodicidades: PERIODICIDADES, estados_servicio: ESTADOS_SERVICIO, metodos_pago: METODOS_PAGO });
  });

  return r;
}

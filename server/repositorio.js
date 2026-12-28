// Consultas compartidas por las rutas de cliente y de administración.
// Todas parametrizadas; los filtros por cliente se aplican siempre en SQL.
import { transaccion, AHORA_SQL } from './db.js';
import { presentarFactura, formatearNumero } from './facturas.js';
import { ErrorHttp } from './validar.js';
import { sha256, tokenAleatorio } from './seguridad.js';

const PAGADO = '(SELECT COALESCE(SUM(p.importe), 0) FROM pagos p WHERE p.factura_id = f.id)';
const SELECT_FACTURA = `
  SELECT f.id, f.numero, f.cliente_id, f.fecha_emision, f.fecha_vencimiento, f.moneda, f.estado,
         f.notas, f.total, f.pagada_en, f.creado_en, ${PAGADO} AS pagado,
         u.nombre AS cliente_nombre, u.empresa AS cliente_empresa, u.email AS cliente_email
  FROM facturas f JOIN usuarios u ON u.id = f.cliente_id`;

export function usuarioPublico(u) {
  return { id: u.id, email: u.email, rol: u.rol, nombre: u.nombre };
}

export function listarFacturas(db, hoy, { clienteId = null, sinBorradores = false, estado = null } = {}) {
  const condiciones = [];
  const params = [];
  if (clienteId !== null) { condiciones.push('f.cliente_id = ?'); params.push(clienteId); }
  if (sinBorradores) condiciones.push(`f.estado <> 'borrador'`);
  const where = condiciones.length ? ` WHERE ${condiciones.join(' AND ')}` : '';
  const filas = db.prepare(`${SELECT_FACTURA}${where} ORDER BY (f.numero IS NULL) DESC, f.numero DESC, f.id DESC`)
    .all(...params).map((f) => presentarFactura(f, hoy));
  return estado ? filas.filter((f) => f.estado === estado) : filas;
}

// Fila base (sin líneas). Con clienteId solo devuelve facturas de ese cliente.
export function facturaBase(db, id, { clienteId = null, sinBorradores = false } = {}) {
  const condiciones = ['f.id = ?'];
  const params = [id];
  if (clienteId !== null) { condiciones.push('f.cliente_id = ?'); params.push(clienteId); }
  if (sinBorradores) condiciones.push(`f.estado <> 'borrador'`);
  return db.prepare(`${SELECT_FACTURA} WHERE ${condiciones.join(' AND ')}`).get(...params) ?? null;
}

export function obtenerFactura(db, hoy, id, opciones = {}) {
  const f = facturaBase(db, id, opciones);
  if (!f) return null;
  const lineas = db.prepare(`SELECT id, orden, descripcion, cantidad, precio_unitario, importe, servicio_id
    FROM factura_lineas WHERE factura_id = ? ORDER BY orden, id`).all(id);
  const pagos = db.prepare(`SELECT id, importe, fecha, metodo, referencia, nota
    FROM pagos WHERE factura_id = ? ORDER BY fecha, id`).all(id);
  const cliente = db.prepare(`SELECT nombre, empresa, rut, email, telefono, direccion FROM usuarios WHERE id = ?`).get(f.cliente_id);
  return { ...presentarFactura(f, hoy), lineas, pagos, cliente };
}

export function listarPagos(db, { clienteId = null } = {}) {
  const where = clienteId !== null ? ' WHERE f.cliente_id = ?' : '';
  const params = clienteId !== null ? [clienteId] : [];
  return db.prepare(`
    SELECT p.id, p.factura_id, p.importe, p.fecha, p.metodo, p.referencia, p.nota,
           f.numero, f.moneda, f.cliente_id, u.nombre AS cliente_nombre, u.empresa AS cliente_empresa
    FROM pagos p JOIN facturas f ON f.id = p.factura_id JOIN usuarios u ON u.id = f.cliente_id
    ${where} ORDER BY p.fecha DESC, p.id DESC`).all(...params)
    .map((p) => ({ ...p, numero_texto: formatearNumero(p.numero) }));
}

export function listarServicios(db, { clienteId = null, estado = null } = {}) {
  const condiciones = [];
  const params = [];
  if (clienteId !== null) { condiciones.push('s.cliente_id = ?'); params.push(clienteId); }
  if (estado) { condiciones.push('s.estado = ?'); params.push(estado); }
  const where = condiciones.length ? ` WHERE ${condiciones.join(' AND ')}` : '';
  return db.prepare(`
    SELECT s.id, s.cliente_id, s.nombre, s.descripcion, s.precio, s.moneda, s.periodicidad, s.estado,
           s.fecha_inicio, s.proxima_renovacion, u.nombre AS cliente_nombre, u.empresa AS cliente_empresa
    FROM servicios s JOIN usuarios u ON u.id = s.cliente_id
    ${where}
    ORDER BY CASE s.estado WHEN 'activo' THEN 0 WHEN 'pausado' THEN 1 ELSE 2 END, s.nombre COLLATE NOCASE`).all(...params);
}

// Registra un pago y, si cubre el total, marca la factura como pagada.
// Punto único para registrar cobros: lo usa el panel de admin y es el que debe usar
// una futura pasarela de pago (ver server/pasarela.js).
export function registrarPago(db, { facturaId, importe, fecha, metodo, referencia = '', nota = '' }) {
  return transaccion(db, () => {
    const f = facturaBase(db, facturaId);
    if (!f) throw new ErrorHttp(404, 'Factura no encontrada.');
    if (f.estado !== 'pendiente') throw new ErrorHttp(409, 'Solo se pueden registrar pagos en facturas pendientes o vencidas.');
    const saldo = f.total - f.pagado;
    if (importe > saldo) throw new ErrorHttp(400, 'El importe supera el saldo pendiente de la factura.');
    const r = db.prepare(`INSERT INTO pagos (factura_id, importe, fecha, metodo, referencia, nota) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(facturaId, importe, fecha, metodo, referencia, nota);
    if (f.pagado + importe >= f.total) {
      db.prepare(`UPDATE facturas SET estado = 'pagada', pagada_en = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(fecha, facturaId);
    }
    return Number(r.lastInsertRowid);
  });
}

export function borrarPago(db, pagoId) {
  transaccion(db, () => {
    const pago = db.prepare('SELECT id, factura_id FROM pagos WHERE id = ?').get(pagoId);
    if (!pago) throw new ErrorHttp(404, 'Pago no encontrado.');
    db.prepare('DELETE FROM pagos WHERE id = ?').run(pagoId);
    const f = facturaBase(db, pago.factura_id);
    if (f.estado === 'pagada' && f.pagado < f.total) {
      db.prepare(`UPDATE facturas SET estado = 'pendiente', pagada_en = NULL, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(f.id);
    }
  });
}

// Genera un enlace de un solo uso (invitación o restablecimiento) e invalida los anteriores.
// En la base de datos solo se guarda el hash del token. El token va en el fragmento (#) de la URL,
// así no llega a los registros del servidor ni a la cabecera Referer.
export function crearEnlace(db, config, req, usuarioId, tipo) {
  const token = tokenAleatorio();
  const horas = { invitacion: config.invitacionHoras, restablecer: config.restablecerHoras, verificacion: config.verificacionHoras }[tipo];
  const ahora = Date.now();
  const expira = ahora + horas * 3_600_000;
  transaccion(db, () => {
    db.prepare('UPDATE enlaces SET usado_en = ? WHERE usuario_id = ? AND usado_en IS NULL').run(ahora, usuarioId);
    db.prepare('INSERT INTO enlaces (usuario_id, tipo, token_hash, expira_en, creado_en) VALUES (?, ?, ?, ?, ?)')
      .run(usuarioId, tipo, sha256(token), expira, ahora);
  });
  const pagina = tipo === 'verificacion' ? 'verificar.html' : 'clave.html';
  return { tipo, horas, url: `${config.publicUrl}/portal/${pagina}#${tipo}=${token}`, expira_en: new Date(expira).toISOString() };
}

// Busca un enlace vigente por su token. Devuelve null si no existe, se usó o caducó.
export function enlaceVigente(db, token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  return db.prepare(`
    SELECT e.id, e.tipo, e.usuario_id, u.email, u.activo
    FROM enlaces e JOIN usuarios u ON u.id = e.usuario_id
    WHERE e.token_hash = ? AND e.usado_en IS NULL AND e.expira_en > ?`).get(sha256(token), Date.now()) ?? null;
}

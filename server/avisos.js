// Avisos de facturas por correo al cliente: emitida, pago registrado y recordatorios de vencimiento.
import { facturaBase } from './repositorio.js';
import { hoyISO } from './facturas.js';
import { correoFacturaEmitida, correoPago, correoRecordatorio } from './plantillas-correo.js';

const urlFactura = (config, id) => `${config.publicUrl}/portal/factura.html?id=${id}`;

function clienteDe(db, clienteId) {
  const c = db.prepare('SELECT email, nombre, activo FROM usuarios WHERE id = ?').get(clienteId);
  return c && c.activo === 1 ? c : null;
}

export function avisarFacturaEmitida({ db, config, correo }, facturaId) {
  if (!correo.configurado) return;
  const f = facturaBase(db, facturaId);
  if (!f || f.estado === 'borrador') return;
  const c = clienteDe(db, f.cliente_id);
  if (!c) return;
  correo.enviar({ para: c.email, ...correoFacturaEmitida({ nombre: c.nombre, factura: f, url: urlFactura(config, f.id) }, config) });
}

export function avisarPago({ db, config, correo }, facturaId, importe) {
  if (!correo.configurado || !(importe > 0)) return;
  const f = facturaBase(db, facturaId);
  if (!f) return;
  const c = clienteDe(db, f.cliente_id);
  if (!c) return;
  const saldo = Math.max(0, f.total - f.pagado);
  correo.enviar({ para: c.email, ...correoPago({ nombre: c.nombre, factura: f, importe, saldo, url: urlFactura(config, f.id) }, config) });
}

function sumarDias(iso, dias) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

// Envía, una sola vez por factura, un recordatorio antes de vencer (config.recordatorioDias) y
// otro cuando ya venció. Si se cambia el vencimiento, los avisos se reinician (ver rutas/admin.js).
export function revisarVencimientos({ db, config, correo }, hoy = hoyISO(config.zona)) {
  if (!correo.configurado) return 0;
  let enviados = 0;
  const pendientes = db.prepare(`SELECT id, fecha_vencimiento, aviso_previo_en, aviso_vencida_en FROM facturas WHERE estado = 'pendiente'`).all();
  const marcar = (columna, id) => db.prepare(`UPDATE facturas SET ${columna} = ? WHERE id = ?`).run(hoy, id);
  for (const p of pendientes) {
    const vencida = p.fecha_vencimiento < hoy;
    const previo = !vencida && config.recordatorioDias > 0 && !p.aviso_previo_en && p.fecha_vencimiento <= sumarDias(hoy, config.recordatorioDias);
    if (!(vencida && !p.aviso_vencida_en) && !previo) continue;
    const f = facturaBase(db, p.id);
    const saldo = Math.max(0, f.total - f.pagado);
    const c = clienteDe(db, f.cliente_id);
    // Se marca aunque no se envíe (cliente desactivado o sin saldo) para no reintentarlo cada hora.
    marcar(vencida ? 'aviso_vencida_en' : 'aviso_previo_en', p.id);
    if (!c || saldo <= 0) continue;
    correo.enviar({ para: c.email, ...correoRecordatorio({ nombre: c.nombre, factura: f, saldo, vencida, url: urlFactura(config, f.id) }, config) });
    enviados++;
  }
  return enviados;
}

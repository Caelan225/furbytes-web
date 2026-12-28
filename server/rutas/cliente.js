// API del área de clientes. Todas las consultas se filtran por req.usuario.id en el servidor:
// un cliente nunca puede leer datos de otro aunque cambie los identificadores de la URL.
import express from 'express';
import { hoyISO, sumarPorMoneda } from '../facturas.js';
import { listarFacturas, obtenerFactura, listarPagos, listarServicios } from '../repositorio.js';
import { ErrorHttp, texto, id as validarId } from '../validar.js';
import { AHORA_SQL } from '../db.js';

export function rutasCliente({ db, config }) {
  const r = express.Router();
  const hoy = () => hoyISO(config.zona);

  r.get('/resumen', (req, res) => {
    const h = hoy();
    const uid = req.usuario.id;
    const facturas = listarFacturas(db, h, { clienteId: uid, sinBorradores: true });
    const pendientes = facturas.filter((f) => f.estado === 'pendiente' || f.estado === 'vencida');
    const proxima = [...pendientes].sort((a, b) => a.fecha_vencimiento.localeCompare(b.fecha_vencimiento))[0] ?? null;
    res.json({
      hoy: h,
      nombre: req.usuario.nombre,
      saldo: sumarPorMoneda(pendientes, 'saldo'),
      proxima,
      pendientes,
      servicios_activos: listarServicios(db, { clienteId: uid, estado: 'activo' }),
    });
  });

  r.get('/servicios', (req, res) => {
    res.json({ servicios: listarServicios(db, { clienteId: req.usuario.id }) });
  });

  r.get('/facturas', (req, res) => {
    res.json({ facturas: listarFacturas(db, hoy(), { clienteId: req.usuario.id, sinBorradores: true }) });
  });

  r.get('/facturas/:id', (req, res) => {
    const factura = obtenerFactura(db, hoy(), validarId(req.params.id, 'Factura'), { clienteId: req.usuario.id, sinBorradores: true });
    if (!factura) throw new ErrorHttp(404, 'Factura no encontrada.');
    res.json({ factura, emisor: config.emisor });
  });

  // Punto de integración futuro: POST /facturas/:id/pagar -> ver server/pasarela.js

  r.get('/pagos', (req, res) => {
    res.json({ pagos: listarPagos(db, { clienteId: req.usuario.id }) });
  });

  const PERFIL = 'SELECT id, email, nombre, empresa, rut, telefono, direccion FROM usuarios WHERE id = ?';

  r.get('/perfil', (req, res) => {
    res.json({ perfil: db.prepare(PERFIL).get(req.usuario.id) });
  });

  // El cliente puede editar sus datos de contacto; el correo y el rol solo los cambia el admin.
  r.put('/perfil', (req, res) => {
    const b = req.body ?? {};
    const datos = {
      nombre: texto(b.nombre, 'Nombre', { max: 120, requerido: true }),
      empresa: texto(b.empresa, 'Empresa', { max: 120 }),
      rut: texto(b.rut, 'RUT', { max: 20 }),
      telefono: texto(b.telefono, 'Teléfono', { max: 40 }),
      direccion: texto(b.direccion, 'Dirección', { max: 300 }),
    };
    db.prepare(`UPDATE usuarios SET nombre = ?, empresa = ?, rut = ?, telefono = ?, direccion = ?, actualizado_en = ${AHORA_SQL}
      WHERE id = ? AND rol = 'cliente'`)
      .run(datos.nombre, datos.empresa, datos.rut, datos.telefono, datos.direccion, req.usuario.id);
    res.json({ perfil: db.prepare(PERFIL).get(req.usuario.id) });
  });

  return r;
}

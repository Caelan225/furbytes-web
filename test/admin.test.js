// Permisos y operaciones del panel de administración.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, crearFactura } from './ayudantes.js';
import { asegurarAdminInicial, crearOActualizarAdmin } from '../server/usuarios.js';
import { abrirDb } from '../server/db.js';
import { verificarClave } from '../server/seguridad.js';

describe('permisos de admin', () => {
  let t;
  let admin;
  let cliente;
  before(async () => {
    t = await montar();
    await t.crearUsuario({ email: 'admin@ejemplo.com', rol: 'admin' });
    await t.crearUsuario({ email: 'cli@ejemplo.com' });
    admin = t.nuevoCliente();
    await admin.login('admin@ejemplo.com');
    cliente = t.nuevoCliente();
    await cliente.login('cli@ejemplo.com');
  });
  after(() => t.cerrar());

  test('sin sesión: 401 en la API de admin y de cliente', async () => {
    const anon = t.nuevoCliente();
    assert.equal((await anon.get('/api/admin/resumen')).estado, 401);
    assert.equal((await anon.get('/api/cliente/resumen')).estado, 401);
  });

  test('cliente: 403 en la API de admin; el admin hereda la API de cliente', async () => {
    assert.equal((await cliente.get('/api/admin/resumen')).estado, 403);
    assert.equal((await admin.get('/api/cliente/resumen')).estado, 200);
    assert.equal((await admin.get('/api/admin/resumen')).estado, 200);
  });

  test('las páginas /portal/admin/ solo se sirven a admins', async () => {
    const anon = await t.nuevoCliente().get('/portal/admin/');
    assert.equal(anon.estado, 302);
    assert.equal(anon.res.headers.get('location'), '/portal/');
    assert.equal((await cliente.get('/portal/admin/')).estado, 302);
    const r = await admin.get('/portal/admin/');
    assert.equal(r.estado, 200);
    assert.match(r.datos, /Administración/);
  });

  test('un cliente desactivado pierde sus sesiones', async () => {
    const id = await t.crearUsuario({ email: 'baja@ejemplo.com', nombre: 'Baja' });
    const c = t.nuevoCliente();
    await c.login('baja@ejemplo.com');
    const r = await admin.put(`/api/admin/clientes/${id}`, { email: 'baja@ejemplo.com', nombre: 'Baja', activo: false });
    assert.equal(r.estado, 200);
    assert.equal((await c.get('/api/sesion')).datos.usuario, null);
    assert.equal((await t.nuevoCliente().login('baja@ejemplo.com')).estado, 401);
  });
});

describe('facturas, numeración y pagos', () => {
  let t;
  let admin;
  let idCliente;
  before(async () => {
    t = await montar({ FACTURA_INICIAL: '100' });
    await t.crearUsuario({ email: 'admin@ejemplo.com', rol: 'admin' });
    idCliente = await t.crearUsuario({ email: 'cli@ejemplo.com' });
    admin = t.nuevoCliente();
    await admin.login('admin@ejemplo.com');
  });
  after(() => t.cerrar());

  test('numeración correlativa: los borradores no consumen número', async () => {
    const a = await crearFactura(admin, idCliente);
    const borrador = await crearFactura(admin, idCliente, { emitir: false });
    const b = await crearFactura(admin, idCliente);
    assert.equal(a.numero, 100);
    assert.equal(borrador.numero, null);
    assert.equal(borrador.numero_texto, 'Borrador');
    assert.equal(b.numero, 101);
    assert.equal(b.numero_texto, 'F-000101');
    const emitida = await admin.post(`/api/admin/facturas/${borrador.id}/emitir`);
    assert.equal(emitida.datos.factura.numero, 102);
    assert.equal((await admin.post(`/api/admin/facturas/${borrador.id}/emitir`)).estado, 409, 'no se emite dos veces');
  });

  test('totales calculados en el servidor a partir de las líneas', async () => {
    const r = await admin.post('/api/admin/facturas', {
      cliente_id: idCliente, fecha_vencimiento: '2099-01-01', moneda: 'USD',
      lineas: [
        { descripcion: 'Horas', cantidad: '1,5', precio_unitario: '40,10' },
        { descripcion: 'Dominio', cantidad: '1', precio_unitario: '12' },
      ],
      total: 1, // ignorado
    });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.factura.lineas[0].importe, 6015); // 1,5 × 40,10 = 60,15
    assert.equal(r.datos.factura.total, 6015 + 1200);
  });

  test('validación: CLP sin decimales, vencimiento posterior a la emisión, al menos una línea', async () => {
    const base = { cliente_id: idCliente, fecha_emision: '2026-05-10', fecha_vencimiento: '2026-05-20' };
    assert.equal((await admin.post('/api/admin/facturas', { ...base, lineas: [{ descripcion: 'x', precio_unitario: '10,5' }] })).estado, 400);
    assert.equal((await admin.post('/api/admin/facturas', { ...base, lineas: [{ descripcion: 'x', precio_unitario: '15.000' }] })).estado, 400);
    assert.equal((await admin.post('/api/admin/facturas', { ...base, fecha_vencimiento: '2026-05-01', lineas: [{ descripcion: 'x', precio_unitario: '10' }] })).estado, 400);
    assert.equal((await admin.post('/api/admin/facturas', { ...base, lineas: [] })).estado, 400);
    assert.equal((await admin.post('/api/admin/facturas', { ...base, fecha_vencimiento: '2026-02-30', lineas: [{ descripcion: 'x', precio_unitario: '10' }] })).estado, 400);
  });

  test('pagos parciales, pago que salda y exceso rechazado', async () => {
    const f = await crearFactura(admin, idCliente, { precio: '30000' });
    const p1 = await admin.post('/api/admin/pagos', { factura_id: f.id, importe: '10000', fecha: '2026-03-01', metodo: 'transferencia' });
    assert.equal(p1.estado, 201);
    assert.equal(p1.datos.factura.estado, 'pendiente');
    assert.equal(p1.datos.factura.saldo, 2000000);
    assert.equal((await admin.post('/api/admin/pagos', { factura_id: f.id, importe: '25000' })).estado, 400, 'más que el saldo');
    const p2 = await admin.post('/api/admin/pagos', { factura_id: f.id, importe: '20000', fecha: '2026-03-05', metodo: 'efectivo' });
    assert.equal(p2.datos.factura.estado, 'pagada');
    assert.equal(p2.datos.factura.pagada_en, '2026-03-05');
    assert.equal((await admin.post('/api/admin/pagos', { factura_id: f.id, importe: '1' })).estado, 409, 'ya está pagada');

    // Borrar un pago devuelve la factura a pendiente.
    assert.equal((await admin.delete(`/api/admin/pagos/${p2.datos.id}`)).estado, 200);
    const d = await admin.get(`/api/admin/facturas/${f.id}`);
    assert.equal(d.datos.factura.estado, 'pendiente');
    assert.equal(d.datos.factura.saldo, 2000000);
  });

  test('marcar como pagada registra un pago por el saldo', async () => {
    const f = await crearFactura(admin, idCliente, { precio: '5000' });
    const r = await admin.post(`/api/admin/facturas/${f.id}/pagada`, { metodo: 'webpay', referencia: 'OP-1' });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.factura.estado, 'pagada');
    assert.equal(r.datos.factura.pagos.length, 1);
    assert.equal(r.datos.factura.pagos[0].importe, 500000);
  });

  test('una factura emitida no cambia de importes; se anula solo sin pagos', async () => {
    const f = await crearFactura(admin, idCliente);
    const cambio = await admin.put(`/api/admin/facturas/${f.id}`, { fecha_vencimiento: '2099-06-01', notas: 'Nueva nota', lineas: [{ descripcion: 'y', precio_unitario: '1' }] });
    assert.equal(cambio.estado, 200);
    assert.equal(cambio.datos.factura.total, f.total, 'las líneas no cambian');
    assert.equal(cambio.datos.factura.notas, 'Nueva nota');
    assert.equal((await admin.delete(`/api/admin/facturas/${f.id}`)).estado, 409, 'no se borra una emitida');
    await admin.post('/api/admin/pagos', { factura_id: f.id, importe: '100' });
    assert.equal((await admin.post(`/api/admin/facturas/${f.id}/anular`)).estado, 409);
    const otra = await crearFactura(admin, idCliente);
    const anulada = await admin.post(`/api/admin/facturas/${otra.id}/anular`);
    assert.equal(anulada.datos.factura.estado, 'anulada');
    assert.equal(anulada.datos.factura.saldo, 0);
  });

  test('una línea no puede apuntar a un servicio de otro cliente', async () => {
    const otro = await t.crearUsuario({ email: 'otro@ejemplo.com' });
    const s = await admin.post('/api/admin/servicios', { cliente_id: otro, nombre: 'Ajeno', precio: '1000', periodicidad: 'unico', fecha_inicio: '2026-01-01' });
    const r = await admin.post('/api/admin/facturas', {
      cliente_id: idCliente, fecha_vencimiento: '2099-01-01', lineas: [{ descripcion: 'x', precio_unitario: '1', servicio_id: s.datos.id }],
    });
    assert.equal(r.estado, 400);
  });

  test('resumen: pendiente, vencidas, ingresos del mes y clientes activos', async () => {
    const r = await admin.get('/api/admin/resumen');
    assert.equal(r.estado, 200);
    assert.ok(r.datos.clientes_activos >= 1);
    assert.ok(Array.isArray(r.datos.pendiente));
    assert.ok(Array.isArray(r.datos.ingresos_mes));
  });

  test('un cliente con facturas emitidas no se borra (se desactiva)', async () => {
    assert.equal((await admin.delete(`/api/admin/clientes/${idCliente}`)).estado, 409);
    const nuevo = await admin.post('/api/admin/clientes', { email: 'temporal@ejemplo.com', nombre: 'Temporal' });
    assert.equal((await admin.delete(`/api/admin/clientes/${nuevo.datos.cliente.id}`)).estado, 200);
  });

  test('correo duplicado al crear cliente: 409', async () => {
    assert.equal((await admin.post('/api/admin/clientes', { email: 'CLI@ejemplo.com', nombre: 'Duplicado' })).estado, 409);
  });
});

describe('primer administrador', () => {
  test('ADMIN_EMAIL/ADMIN_PASSWORD solo se aplican si no hay ningún admin', async () => {
    const db = abrirDb(':memory:');
    const creado = await asegurarAdminInicial(db, { adminEmail: 'jefe@ejemplo.com', adminPassword: 'clave-inicial-segura' });
    assert.equal(creado, true);
    const otra = await asegurarAdminInicial(db, { adminEmail: 'otro@ejemplo.com', adminPassword: 'clave-inicial-segura' });
    assert.equal(otra, false);
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin'`).get().n, 1);
    db.close();
  });

  test('crear-admin actualiza la contraseña de un admin existente y no convierte clientes en admin', async () => {
    const db = abrirDb(':memory:');
    await crearOActualizarAdmin(db, 'jefe@ejemplo.com', 'primera-clave-larga');
    const r = await crearOActualizarAdmin(db, 'jefe@ejemplo.com', 'segunda-clave-larga');
    assert.equal(r.creado, false);
    const fila = db.prepare('SELECT clave_hash FROM usuarios WHERE email = ?').get('jefe@ejemplo.com');
    assert.equal(await verificarClave('segunda-clave-larga', fila.clave_hash), true);
    db.prepare(`INSERT INTO usuarios (email, rol) VALUES ('cliente@ejemplo.com', 'cliente')`).run();
    await assert.rejects(() => crearOActualizarAdmin(db, 'cliente@ejemplo.com', 'una-clave-larga-x'));
    await assert.rejects(() => crearOActualizarAdmin(db, 'nuevo@ejemplo.com', 'corta'));
    db.close();
  });
});

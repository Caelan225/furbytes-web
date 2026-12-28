// Aislamiento entre clientes: cada cliente solo ve sus propios datos.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, crearFactura } from './ayudantes.js';

describe('aislamiento entre clientes', () => {
  let t;
  let ana;
  let beto;
  let idAna;
  let idBeto;
  let facturaAna;
  let facturaBeto;
  let borradorAna;

  before(async () => {
    t = await montar();
    await t.crearUsuario({ email: 'admin@ejemplo.com', rol: 'admin' });
    idAna = await t.crearUsuario({ email: 'ana@ejemplo.com', nombre: 'Ana' });
    idBeto = await t.crearUsuario({ email: 'beto@ejemplo.com', nombre: 'Beto' });
    const admin = t.nuevoCliente();
    await admin.login('admin@ejemplo.com');
    facturaAna = await crearFactura(admin, idAna, { precio: '15000' });
    facturaBeto = await crearFactura(admin, idBeto, { precio: '99000' });
    borradorAna = await crearFactura(admin, idAna, { emitir: false });
    await admin.post('/api/admin/servicios', { cliente_id: idBeto, nombre: 'Hosting Beto', precio: '5000', periodicidad: 'mensual', fecha_inicio: '2026-01-01' });
    await admin.post('/api/admin/pagos', { factura_id: facturaBeto.id, importe: '1000', metodo: 'transferencia' });
    ana = t.nuevoCliente();
    await ana.login('ana@ejemplo.com');
    beto = t.nuevoCliente();
    await beto.login('beto@ejemplo.com');
  });
  after(() => t.cerrar());

  test('el detalle de una factura ajena devuelve 404', async () => {
    assert.equal((await ana.get(`/api/cliente/facturas/${facturaBeto.id}`)).estado, 404);
    assert.equal((await beto.get(`/api/cliente/facturas/${facturaAna.id}`)).estado, 404);
    assert.equal((await ana.get(`/api/cliente/facturas/${facturaAna.id}`)).estado, 200);
  });

  test('los borradores no son visibles para el cliente', async () => {
    assert.equal((await ana.get(`/api/cliente/facturas/${borradorAna.id}`)).estado, 404);
    const lista = await ana.get('/api/cliente/facturas');
    assert.deepEqual(lista.datos.facturas.map((f) => f.id), [facturaAna.id]);
  });

  test('servicios, pagos y resumen solo incluyen lo propio', async () => {
    assert.equal((await ana.get('/api/cliente/servicios')).datos.servicios.length, 0);
    assert.equal((await beto.get('/api/cliente/servicios')).datos.servicios.length, 1);
    assert.equal((await ana.get('/api/cliente/pagos')).datos.pagos.length, 0);
    assert.equal((await beto.get('/api/cliente/pagos')).datos.pagos.length, 1);
    const resumen = await ana.get('/api/cliente/resumen');
    assert.deepEqual(resumen.datos.saldo, [{ moneda: 'CLP', importe: 1500000 }]);
    assert.equal(resumen.datos.proxima.id, facturaAna.id);
  });

  test('el perfil solo modifica al propio usuario y no permite cambiar correo ni rol', async () => {
    const r = await ana.put('/api/cliente/perfil', { nombre: 'Ana María', email: 'otro@ejemplo.com', rol: 'admin', id: idBeto });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.perfil.nombre, 'Ana María');
    assert.equal(r.datos.perfil.email, 'ana@ejemplo.com');
    const filaAna = t.db.prepare('SELECT rol, email FROM usuarios WHERE id = ?').get(idAna);
    assert.equal(filaAna.rol, 'cliente');
    assert.equal(filaAna.email, 'ana@ejemplo.com');
    assert.equal(t.db.prepare('SELECT nombre FROM usuarios WHERE id = ?').get(idBeto).nombre, 'Beto');
  });

  test('un cliente no puede usar la API de admin', async () => {
    for (const ruta of ['/api/admin/resumen', '/api/admin/clientes', `/api/admin/facturas/${facturaBeto.id}`, '/api/admin/pagos']) {
      assert.equal((await ana.get(ruta)).estado, 403, ruta);
    }
    assert.equal((await ana.post('/api/admin/pagos', { factura_id: facturaAna.id, importe: '15000' })).estado, 403);
  });

  test('identificadores no válidos: 400, no error interno', async () => {
    assert.equal((await ana.get('/api/cliente/facturas/1%20OR%201=1')).estado, 400);
    assert.equal((await ana.get('/api/cliente/facturas/-1')).estado, 400);
  });
});

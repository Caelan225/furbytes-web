// Catálogo de servicios: plantillas que el admin crea, edita y borra.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './ayudantes.js';

describe('catálogo de servicios', () => {
  let t, admin;
  before(async () => {
    t = await montar();
    await t.crearUsuario({ email: 'dueno@ejemplo.com', rol: 'admin', nombre: 'Dueño' });
    await t.crearUsuario({ email: 'cliente@ejemplo.com' });
    admin = t.nuevoCliente();
    await admin.login('dueno@ejemplo.com');
  });
  after(() => t.cerrar());

  test('viene con los servicios genéricos de base, sin precios', async () => {
    const r = await admin.get('/api/admin/catalogo');
    assert.equal(r.estado, 200);
    assert.equal(r.datos.catalogo.length, 16);
    assert.ok(r.datos.catalogo.some((c) => c.nombre === 'Sitio web profesional' && c.grupo === 'Lanzamiento'));
    assert.ok(r.datos.catalogo.every((c) => c.precio === null && c.activo === true));
  });

  test('un cliente no puede verlo ni tocarlo', async () => {
    const c = t.nuevoCliente();
    await c.login('cliente@ejemplo.com');
    assert.equal((await c.get('/api/admin/catalogo')).estado, 403);
    assert.equal((await c.post('/api/admin/catalogo', { nombre: 'X', periodicidad: 'unico' })).estado, 403);
  });

  let id;
  test('crear con precio sugerido opcional', async () => {
    const r = await admin.post('/api/admin/catalogo', {
      grupo: 'Extras', nombre: 'Tienda en línea', descripcion: 'Catálogo y carrito.', periodicidad: 'unico', precio: '450000', moneda: 'CLP',
    });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.item.precio, 45000000);
    id = r.datos.item.id;
    const sinPrecio = await admin.post('/api/admin/catalogo', { nombre: 'Soporte extra', periodicidad: 'mensual', precio: '' });
    assert.equal(sinPrecio.estado, 201);
    assert.equal(sinPrecio.datos.item.precio, null);
    assert.equal(sinPrecio.datos.item.grupo, '');
  });

  test('valida nombre, periodicidad y precio', async () => {
    assert.equal((await admin.post('/api/admin/catalogo', { nombre: '', periodicidad: 'unico' })).estado, 400);
    assert.equal((await admin.post('/api/admin/catalogo', { nombre: 'X', periodicidad: 'semanal' })).estado, 400);
    assert.equal((await admin.post('/api/admin/catalogo', { nombre: 'X', periodicidad: 'unico', precio: '15.000' })).estado, 400);
  });

  test('editar y ocultar; los ocultos no salen con activos=1', async () => {
    const r = await admin.put(`/api/admin/catalogo/${id}`, {
      grupo: 'Extras', nombre: 'Tienda online', descripcion: '', periodicidad: 'anual', precio: '', moneda: 'USD', activo: false,
    });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.item.nombre, 'Tienda online');
    assert.equal(r.datos.item.precio, null);
    assert.equal(r.datos.item.activo, false);
    const activos = (await admin.get('/api/admin/catalogo?activos=1')).datos.catalogo;
    assert.ok(!activos.some((c) => c.id === id));
    assert.ok((await admin.get('/api/admin/catalogo')).datos.catalogo.some((c) => c.id === id));
  });

  test('borrar; borrar dos veces da 404', async () => {
    assert.equal((await admin.delete(`/api/admin/catalogo/${id}`)).estado, 200);
    assert.equal((await admin.delete(`/api/admin/catalogo/${id}`)).estado, 404);
    assert.equal((await admin.put(`/api/admin/catalogo/${id}`, { nombre: 'X', periodicidad: 'unico' })).estado, 404);
  });
});

// Gestión de cuentas de administrador desde el panel.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './ayudantes.js';
import { crearCorreo, transporteMemoria } from '../server/correo.js';
import { leerConfig } from '../server/config.js';

const tokenDe = (url) => /#(?:invitacion|restablecer)=([A-Za-z0-9_-]+)/.exec(url)[1];

describe('cuentas de administrador', () => {
  let t, tx, correo, admin, adminId;
  before(async () => {
    tx = transporteMemoria();
    correo = crearCorreo(leerConfig({ PUBLIC_URL: 'https://www.furbytes.xyz' }), { transporte: tx });
    t = await montar({}, { correo });
    adminId = await t.crearUsuario({ email: 'dueno@ejemplo.com', rol: 'admin', nombre: 'Dueño' });
    await t.crearUsuario({ email: 'cliente@ejemplo.com' });
    admin = t.nuevoCliente();
    await admin.login('dueno@ejemplo.com');
  });
  after(() => t.cerrar());

  test('lista solo administradores y marca la cuenta propia', async () => {
    const r = await admin.get('/api/admin/cuentas');
    assert.equal(r.estado, 200);
    assert.deepEqual(r.datos.cuentas.map((c) => c.email), ['dueno@ejemplo.com']);
    assert.equal(r.datos.cuentas[0].soy_yo, true);
    assert.equal(r.datos.cuentas[0].clave_hash, undefined);
  });

  test('un cliente no puede gestionar cuentas', async () => {
    const c = t.nuevoCliente();
    await c.login('cliente@ejemplo.com');
    assert.equal((await c.get('/api/admin/cuentas')).estado, 403);
    assert.equal((await c.post('/api/admin/cuentas', { email: 'x@ejemplo.com', nombre: 'X' })).estado, 403);
  });

  test('crear un admin envía la invitación y con ella puede entrar al panel', async () => {
    const r = await admin.post('/api/admin/cuentas', { email: 'Socio@Ejemplo.com', nombre: 'Socio' });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.cuenta.email, 'socio@ejemplo.com');
    assert.equal(r.datos.cuenta.tiene_clave, false);
    assert.equal(r.datos.correo_enviado, true);
    await correo.esperar();
    assert.equal(tx.enviados.at(-1).to, 'socio@ejemplo.com');
    assert.match(tx.enviados.at(-1).subject, /administrador/);
    const anon = t.nuevoCliente();
    assert.equal((await anon.post('/api/clave/establecer', { token: tokenDe(r.datos.enlace.url), password: 'clave-del-socio-larga' })).estado, 200);
    const socio = t.nuevoCliente();
    const login = await socio.login('socio@ejemplo.com', 'clave-del-socio-larga');
    assert.equal(login.estado, 200);
    assert.equal(login.datos.usuario.rol, 'admin');
    assert.equal((await socio.get('/api/admin/clientes')).estado, 200);
  });

  test('no se puede usar un correo ya registrado', async () => {
    assert.equal((await admin.post('/api/admin/cuentas', { email: 'cliente@ejemplo.com', nombre: 'X' })).estado, 409);
  });

  test('nadie puede desactivarse a sí mismo', async () => {
    const r = await admin.put(`/api/admin/cuentas/${adminId}`, { nombre: 'Dueño', activo: false });
    assert.equal(r.estado, 409);
  });

  test('desactivar a otro admin cierra sus sesiones; reactivar le devuelve el acceso', async () => {
    const { cuentas } = (await admin.get('/api/admin/cuentas')).datos;
    const socio = cuentas.find((c) => c.email === 'socio@ejemplo.com');
    const sesion = t.nuevoCliente();
    await sesion.login('socio@ejemplo.com', 'clave-del-socio-larga');
    assert.equal((await admin.put(`/api/admin/cuentas/${socio.id}`, { nombre: 'Socio', activo: false })).estado, 200);
    assert.equal((await sesion.get('/api/admin/clientes')).estado, 401);
    assert.equal((await t.nuevoCliente().login('socio@ejemplo.com', 'clave-del-socio-larga')).estado, 401);
    assert.equal((await admin.post(`/api/admin/cuentas/${socio.id}/enlace`)).estado, 409);
    assert.equal((await admin.put(`/api/admin/cuentas/${socio.id}`, { nombre: 'Socio', activo: true })).estado, 200);
    assert.equal((await t.nuevoCliente().login('socio@ejemplo.com', 'clave-del-socio-larga')).estado, 200);
  });

  test('el enlace de una cuenta con contraseña es de restablecimiento', async () => {
    const { cuentas } = (await admin.get('/api/admin/cuentas')).datos;
    const socio = cuentas.find((c) => c.email === 'socio@ejemplo.com');
    const r = await admin.post(`/api/admin/cuentas/${socio.id}/enlace`);
    assert.equal(r.estado, 201);
    assert.equal(r.datos.enlace.tipo, 'restablecer');
  });

  test('las cuentas de cliente no aparecen ni se pueden editar por aquí', async () => {
    const clienteId = t.db.prepare('SELECT id FROM usuarios WHERE email = ?').get('cliente@ejemplo.com').id;
    assert.equal((await admin.put(`/api/admin/cuentas/${clienteId}`, { nombre: 'X', activo: false })).estado, 404);
  });
});

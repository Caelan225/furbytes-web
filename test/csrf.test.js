// Protección CSRF en las peticiones que modifican datos.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './ayudantes.js';

describe('CSRF', () => {
  let t;
  let c;
  before(async () => {
    t = await montar();
    await t.crearUsuario({ email: 'ana@ejemplo.com', nombre: 'Ana' });
    c = t.nuevoCliente();
    await c.login('ana@ejemplo.com');
  });
  after(() => t.cerrar());

  const perfil = { nombre: 'Cambiado' };

  test('con sesión, sin cabecera X-CSRF-Token: 403', async () => {
    const r = await c.put('/api/cliente/perfil', perfil, { csrf: false });
    assert.equal(r.estado, 403);
    assert.equal(t.db.prepare(`SELECT nombre FROM usuarios WHERE email = 'ana@ejemplo.com'`).get().nombre, 'Ana');
  });

  test('token incorrecto: 403', async () => {
    const r = await c.put('/api/cliente/perfil', perfil, { csrf: false, cabeceras: { 'X-CSRF-Token': 'falso' } });
    assert.equal(r.estado, 403);
  });

  test('el token de otra sesión no vale', async () => {
    await t.crearUsuario({ email: 'beto@ejemplo.com' });
    const otro = t.nuevoCliente();
    await otro.login('beto@ejemplo.com');
    const r = await c.put('/api/cliente/perfil', perfil, { csrf: false, cabeceras: { 'X-CSRF-Token': otro.csrf } });
    assert.equal(r.estado, 403);
  });

  test('Origin de otro sitio: 403 aunque el token sea correcto', async () => {
    const r = await c.put('/api/cliente/perfil', perfil, { cabeceras: { Origin: 'https://evil.example' } });
    assert.equal(r.estado, 403);
  });

  test('Sec-Fetch-Site cross-site: 403 (también en el login, sin sesión)', async () => {
    assert.equal((await c.put('/api/cliente/perfil', perfil, { cabeceras: { 'Sec-Fetch-Site': 'cross-site' } })).estado, 403);
    const anon = t.nuevoCliente();
    const r = await anon.post('/api/login', { email: 'ana@ejemplo.com', password: 'x' }, { cabeceras: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(r.estado, 403);
  });

  test('cuerpo que no es JSON (formulario clásico): 415', async () => {
    const r = await c.pedir('POST', '/api/logout', null, { crudo: 'a=1', tipo: 'application/x-www-form-urlencoded' });
    assert.equal(r.estado, 415);
    const sinTipo = await t.nuevoCliente().pedir('POST', '/api/login', null, { crudo: 'email=x', tipo: 'text/plain' });
    assert.equal(sinTipo.estado, 415);
  });

  test('mismo origen y token correcto: se acepta', async () => {
    const r = await c.put('/api/cliente/perfil', perfil, { cabeceras: { Origin: t.base, 'Sec-Fetch-Site': 'same-origin' } });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.perfil.nombre, 'Cambiado');
  });

  test('las peticiones GET no exigen token', async () => {
    assert.equal((await c.get('/api/cliente/perfil')).estado, 200);
  });
});

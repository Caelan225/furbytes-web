// Registro público de clientes.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, CLAVE } from './ayudantes.js';
import { verificarClave } from '../server/seguridad.js';

describe('registro público', () => {
  let t;
  before(async () => {
    t = await montar({ REGISTRO_MAX_IP: '50' });
    await t.crearUsuario({ email: 'existe@ejemplo.com' });
  });
  after(() => t.cerrar());

  test('crea un cliente, deja la sesión iniciada y guarda la contraseña con hash', async () => {
    const c = t.nuevoCliente();
    const r = await c.post('/api/registro', { nombre: 'Nueva Persona', email: 'Nueva@Ejemplo.com', password: CLAVE });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.usuario.email, 'nueva@ejemplo.com');
    assert.equal(r.datos.usuario.rol, 'cliente');
    assert.equal(r.datos.usuario.clave_hash, undefined);
    const fila = t.db.prepare('SELECT rol, nombre, clave_hash FROM usuarios WHERE email = ?').get('nueva@ejemplo.com');
    assert.equal(fila.rol, 'cliente');
    assert.equal(fila.nombre, 'Nueva Persona');
    assert.notEqual(fila.clave_hash, CLAVE);
    assert.ok(await verificarClave(CLAVE, fila.clave_hash));
    const s = await c.get('/api/sesion');
    assert.equal(s.datos.usuario.email, 'nueva@ejemplo.com');
    assert.equal((await c.get('/api/cliente/facturas')).estado, 200);
    assert.equal((await c.get('/api/admin/clientes')).estado, 403);
    // Y puede volver a entrar con login normal.
    assert.equal((await t.nuevoCliente().login('nueva@ejemplo.com')).estado, 200);
  });

  test('no se puede elegir el rol: siempre cliente', async () => {
    const r = await t.nuevoCliente().post('/api/registro', { nombre: 'X', email: 'rol@ejemplo.com', password: CLAVE, rol: 'admin' });
    assert.equal(r.estado, 201);
    assert.equal(t.db.prepare('SELECT rol FROM usuarios WHERE email = ?').get('rol@ejemplo.com').rol, 'cliente');
  });

  test('correo ya registrado: 409 y no cambia la contraseña existente', async () => {
    const antes = t.db.prepare('SELECT clave_hash FROM usuarios WHERE email = ?').get('existe@ejemplo.com').clave_hash;
    const r = await t.nuevoCliente().post('/api/registro', { nombre: 'Otro', email: 'EXISTE@ejemplo.com', password: 'otra-clave-distinta' });
    assert.equal(r.estado, 409);
    const despues = t.db.prepare('SELECT clave_hash FROM usuarios WHERE email = ?').get('existe@ejemplo.com').clave_hash;
    assert.equal(despues, antes);
  });

  test('validación: nombre, correo y contraseña', async () => {
    const c = t.nuevoCliente();
    assert.equal((await c.post('/api/registro', { nombre: '', email: 'a@ejemplo.com', password: CLAVE })).estado, 400);
    assert.equal((await c.post('/api/registro', { nombre: 'A', email: 'no-es-correo', password: CLAVE })).estado, 400);
    assert.equal((await c.post('/api/registro', { nombre: 'A', email: 'a@ejemplo.com', password: 'corta' })).estado, 400);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE email = ?').get('a@ejemplo.com').n, 0);
  });

  test('GET /api/registro indica si está abierto', async () => {
    assert.deepEqual((await t.nuevoCliente().get('/api/registro')).datos, { abierto: true, verificacion: false });
  });
});

describe('registro: límites y cierre', () => {
  test('límite por IP: tras el máximo de intentos, 429', async () => {
    const t = await montar({ REGISTRO_MAX_IP: '2' });
    try {
      await t.nuevoCliente().post('/api/registro', { nombre: 'A', email: 'a1@ejemplo.com', password: CLAVE });
      await t.nuevoCliente().post('/api/registro', { nombre: 'A', email: 'a2@ejemplo.com', password: CLAVE });
      const r = await t.nuevoCliente().post('/api/registro', { nombre: 'A', email: 'a3@ejemplo.com', password: CLAVE });
      assert.equal(r.estado, 429);
      assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE email = ?').get('a3@ejemplo.com').n, 0);
    } finally {
      await t.cerrar();
    }
  });

  test('REGISTRO_ABIERTO=0: 403 y no crea la cuenta', async () => {
    const t = await montar({ REGISTRO_ABIERTO: '0' });
    try {
      assert.deepEqual((await t.nuevoCliente().get('/api/registro')).datos, { abierto: false, verificacion: false });
      const r = await t.nuevoCliente().post('/api/registro', { nombre: 'A', email: 'cerrado@ejemplo.com', password: CLAVE });
      assert.equal(r.estado, 403);
      assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n, 0);
    } finally {
      await t.cerrar();
    }
  });
});

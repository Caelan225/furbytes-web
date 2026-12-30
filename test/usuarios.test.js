// Control total de cuentas para el administrador principal.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, CLAVE } from './ayudantes.js';

describe('control de cuentas del administrador principal', () => {
  let t, principal, socio, principalId, socioId, clienteId;
  before(async () => {
    t = await montar({});
    principalId = await t.crearUsuario({ email: 'dueno@ejemplo.com', rol: 'admin', nombre: 'Dueño' });
    socioId = await t.crearUsuario({ email: 'socio@ejemplo.com', rol: 'admin', nombre: 'Socio' });
    clienteId = await t.crearUsuario({ email: 'cliente@ejemplo.com', nombre: 'Cliente' });
    principal = t.nuevoCliente();
    await principal.login('dueno@ejemplo.com');
    socio = t.nuevoCliente();
    await socio.login('socio@ejemplo.com');
  });
  after(() => t.cerrar());

  test('el admin más antiguo es el principal y los demás lo saben', async () => {
    assert.equal((await principal.get('/api/admin/principal')).datos.soy_principal, true);
    const r = await socio.get('/api/admin/principal');
    assert.equal(r.datos.soy_principal, false);
    assert.equal(r.datos.principal.id, principalId);
  });

  test('solo el principal ve y gestiona todas las cuentas', async () => {
    assert.equal((await socio.get('/api/admin/usuarios')).estado, 403);
    assert.equal((await socio.post('/api/admin/cuentas', { email: 'x@ejemplo.com', nombre: 'X' })).estado, 403);
    assert.equal((await socio.put(`/api/admin/cuentas/${principalId}`, { email: 'dueno@ejemplo.com', nombre: 'Hackeado' })).estado, 403);
    // Pero cada admin sigue pudiendo editar sus propios datos.
    assert.equal((await socio.put(`/api/admin/cuentas/${socioId}`, { email: 'socio@ejemplo.com', nombre: 'Socio 2' })).estado, 200);
    const r = await principal.get('/api/admin/usuarios');
    assert.equal(r.estado, 200);
    assert.deepEqual(r.datos.usuarios.map((u) => u.email).sort(), ['cliente@ejemplo.com', 'dueno@ejemplo.com', 'socio@ejemplo.com']);
    assert.equal(r.datos.usuarios.find((u) => u.id === principalId).principal, true);
    assert.equal(r.datos.usuarios[0].clave_hash, undefined);
    assert.equal((await principal.get('/api/admin/usuarios?rol=cliente')).datos.usuarios.length, 1);
    assert.equal((await principal.get('/api/admin/usuarios?q=soci')).datos.usuarios.length, 1);
  });

  test('crea cuentas con contraseña, listas para entrar', async () => {
    const r = await principal.post('/api/admin/usuarios', { rol: 'cliente', email: 'nuevo@ejemplo.com', nombre: 'Nuevo', password: 'clave-nueva-larga' });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.enlace, null);
    assert.equal(r.datos.cuenta.verificado, true);
    assert.equal((await t.nuevoCliente().login('nuevo@ejemplo.com', 'clave-nueva-larga')).estado, 200);
  });

  test('crea devs con su ficha, y sin contraseña genera invitación', async () => {
    assert.equal((await principal.post('/api/admin/usuarios', { rol: 'dev', email: 'dev@ejemplo.com', nombre: 'Dev' })).estado, 400);
    const r = await principal.post('/api/admin/usuarios', { rol: 'dev', email: 'dev@ejemplo.com', nombre: 'Dev', alias: 'pixel', fecha_nacimiento: '2000-01-01' });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.cuenta.dev.alias, 'pixel');
    assert.equal(r.datos.cuenta.dev.estado, 'aprobado');
    assert.ok(r.datos.enlace.url);
  });

  test('cambiar el rol cierra las sesiones de la cuenta', async () => {
    const c = t.nuevoCliente();
    await c.login('cliente@ejemplo.com');
    const r = await principal.put(`/api/admin/usuarios/${clienteId}`, { email: 'cliente@ejemplo.com', nombre: 'Cliente', rol: 'tutor' });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.cuenta.rol, 'tutor');
    assert.equal((await c.get('/api/sesion')).datos.usuario, null);
  });

  test('fija contraseñas y cierra sesiones', async () => {
    const r = await principal.post(`/api/admin/usuarios/${clienteId}/clave`, { password: 'otra-clave-larga' });
    assert.equal(r.estado, 200);
    assert.equal((await t.nuevoCliente().login('cliente@ejemplo.com', CLAVE)).estado, 401);
    assert.equal((await t.nuevoCliente().login('cliente@ejemplo.com', 'otra-clave-larga')).estado, 200);
    assert.equal((await principal.post(`/api/admin/usuarios/${principalId}/clave`, { password: 'otra-clave-larga' })).estado, 409);
  });

  test('protege al principal de sí mismo', async () => {
    assert.equal((await principal.put(`/api/admin/usuarios/${principalId}`, { email: 'dueno@ejemplo.com', nombre: 'D', rol: 'cliente' })).estado, 409);
    assert.equal((await principal.put(`/api/admin/usuarios/${principalId}`, { email: 'dueno@ejemplo.com', nombre: 'D', activo: false })).estado, 409);
    assert.equal((await principal.pedir('DELETE', `/api/admin/usuarios/${principalId}`)).estado, 409);
  });

  test('borra cuentas sin facturas', async () => {
    const { datos } = await principal.post('/api/admin/usuarios', { rol: 'cliente', email: 'borrar@ejemplo.com', nombre: 'Borrar' });
    assert.equal((await principal.pedir('DELETE', `/api/admin/usuarios/${datos.cuenta.id}`)).estado, 200);
    assert.equal((await principal.get(`/api/admin/usuarios/${datos.cuenta.id}`)).estado, 404);
  });

  test('traspasa el rol principal', async () => {
    assert.equal((await principal.put(`/api/admin/usuarios/${clienteId}/principal`)).estado, 409);
    assert.equal((await principal.put(`/api/admin/usuarios/${socioId}/principal`)).estado, 200);
    assert.equal((await socio.get('/api/admin/principal')).datos.soy_principal, true);
    assert.equal((await principal.get('/api/admin/usuarios')).estado, 403);
  });
});

describe('roles múltiples y "ver como"', () => {
  let t, admin, adminId, clienteId;
  before(async () => {
    t = await montar({});
    adminId = await t.crearUsuario({ email: 'dueno@ejemplo.com', rol: 'admin', nombre: 'Dueño' });
    clienteId = await t.crearUsuario({ email: 'cliente@ejemplo.com', nombre: 'Cliente' });
    admin = t.nuevoCliente();
    await admin.login('dueno@ejemplo.com');
  });
  after(() => t.cerrar());

  test('el admin hereda los demás roles y puede crearse su ficha de dev (para su correo)', async () => {
    const s = await admin.get('/api/sesion');
    assert.deepEqual(s.datos.usuario.roles, ['admin', 'cliente', 'dev', 'tutor']);
    assert.equal((await admin.get('/api/dev/perfil')).estado, 404);
    const r = await admin.put(`/api/admin/usuarios/${adminId}`, { email: 'dueno@ejemplo.com', nombre: 'Dueño', alias: 'dueno', fecha_nacimiento: '1995-05-05', roles_extra: ['dev'] });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.cuenta.dev.alias, 'dueno');
    assert.deepEqual(r.datos.cuenta.roles_extra, []);
    assert.equal((await admin.get('/api/dev/perfil')).datos.perfil.alias, 'dueno');
    assert.ok((await admin.get('/api/admin/devs')).datos.devs.some((d) => d.id === adminId));
  });

  test('una cuenta puede tener varios roles', async () => {
    const c = t.nuevoCliente();
    await c.login('cliente@ejemplo.com');
    assert.equal((await c.get('/api/dev/perfil')).estado, 403);
    const r = await admin.put(`/api/admin/usuarios/${clienteId}`, { email: 'cliente@ejemplo.com', nombre: 'Cliente', alias: 'clidev', fecha_nacimiento: '1990-01-01', roles_extra: ['dev', 'dev', 'cliente'] });
    assert.equal(r.estado, 200);
    assert.deepEqual(r.datos.cuenta.roles_extra, ['dev']);
    assert.deepEqual((await c.get('/api/sesion')).datos.usuario.roles, ['cliente', 'dev']);
    assert.equal((await c.get('/api/dev/perfil')).estado, 200);
    assert.equal((await c.get('/api/cliente/resumen')).estado, 200);
    assert.equal((await admin.get('/api/admin/usuarios?rol=dev')).datos.usuarios.length, 2);
    assert.equal((await admin.put(`/api/admin/usuarios/${clienteId}`, { email: 'cliente@ejemplo.com', nombre: 'Cliente', roles_extra: ['jefe'] })).estado, 400);
  });

  test('"ver como" en solo lectura: ve todo, no cambia nada', async () => {
    assert.equal((await admin.post(`/api/admin/ver-como/${adminId}`, {})).estado, 409);
    const r = await admin.post(`/api/admin/ver-como/${clienteId}`, {});
    assert.equal(r.estado, 200);
    assert.equal(r.datos.destino, '/portal/panel.html');
    const s = await admin.get('/api/sesion');
    assert.equal(s.datos.usuario.id, clienteId);
    assert.deepEqual(s.datos.ver_como, { admin: 'Dueño', escritura: false });
    assert.equal((await admin.get('/api/cliente/perfil')).datos.perfil.email, 'cliente@ejemplo.com');
    assert.equal((await admin.get('/api/admin/resumen')).estado, 403);
    assert.equal((await admin.put('/api/cliente/perfil', { nombre: 'Cambiado' })).estado, 403);
  });

  test('"ver como" con escritura: actúa como la cuenta y queda registrado', async () => {
    assert.equal((await admin.put('/api/ver-como/modo', { escritura: true })).estado, 200);
    assert.equal((await admin.put('/api/cliente/perfil', { nombre: 'Cambiado por admin' })).estado, 200);
    assert.equal((await admin.get('/api/cliente/perfil')).datos.perfil.nombre, 'Cambiado por admin');
    const salir = await admin.post('/api/ver-como/salir', {});
    assert.equal(salir.estado, 200);
    assert.equal(salir.datos.destino, `/portal/admin/#usuario/${clienteId}`);
    assert.equal((await admin.get('/api/sesion')).datos.usuario.id, adminId);
    const act = (await admin.get('/api/admin/actividad')).datos;
    const acciones = JSON.stringify(act);
    assert.match(acciones, /ver_como/);
    assert.match(acciones, /accion_como/);
  });
});

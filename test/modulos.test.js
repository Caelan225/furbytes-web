// Módulos que el admin activa o apaga desde el panel.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, CLAVE } from './ayudantes.js';

describe('módulos', () => {
  let t, admin, cliente;
  before(async () => {
    t = await montar();
    await t.crearUsuario({ email: 'dueno@ejemplo.com', rol: 'admin' });
    await t.crearUsuario({ email: 'cliente@ejemplo.com' });
    admin = t.nuevoCliente();
    await admin.login('dueno@ejemplo.com');
    cliente = t.nuevoCliente();
    await cliente.login('cliente@ejemplo.com');
  });
  after(() => t.cerrar());

  test('valores por defecto según la configuración (menores apagado)', async () => {
    const { modulos } = (await t.nuevoCliente().get('/api/modulos')).datos;
    assert.deepEqual(modulos, { registro: true, casos: true, postulacion: true, correos_dev: true, menores: false });
    const lista = (await admin.get('/api/admin/modulos')).datos.modulos;
    assert.equal(lista.length, 5);
    assert.ok(lista.find((m) => m.clave === 'menores').aviso);
  });

  test('solo un admin puede cambiarlos', async () => {
    assert.equal((await cliente.put('/api/admin/modulos/registro', { activo: false })).estado, 403);
    assert.equal((await admin.put('/api/admin/modulos/inventado', { activo: false })).estado, 404);
  });

  test('apagar el registro cierra /api/registro', async () => {
    assert.equal((await admin.put('/api/admin/modulos/registro', { activo: false })).estado, 200);
    const anon = t.nuevoCliente();
    assert.equal((await anon.get('/api/registro')).datos.abierto, false);
    assert.equal((await anon.post('/api/registro', { nombre: 'X', email: 'x@ejemplo.com', password: CLAVE })).estado, 403);
    await admin.put('/api/admin/modulos/registro', { activo: true });
    assert.equal((await anon.post('/api/registro', { nombre: 'X', email: 'x@ejemplo.com', password: CLAVE })).estado, 201);
  });

  test('apagar casos impide enviar casos nuevos pero deja ver los existentes', async () => {
    await cliente.post('/api/cliente/casos', { titulo: 'Uno', descripcion: 'x' });
    await admin.put('/api/admin/modulos/casos', { activo: false });
    assert.equal((await cliente.post('/api/cliente/casos', { titulo: 'Dos', descripcion: 'x' })).estado, 403);
    const r = await cliente.get('/api/cliente/casos');
    assert.equal(r.datos.abierto, false);
    assert.equal(r.datos.casos.length, 1);
    await admin.put('/api/admin/modulos/casos', { activo: true });
  });

  test('postulaciones y correos de devs', async () => {
    await admin.put('/api/admin/modulos/postulacion', { activo: false });
    const datos = { nombre: 'Dev', email: 'dev@ejemplo.com', password: CLAVE, alias: 'eldev', fecha_nacimiento: '1995-01-01', habilidades: 'JS', acepta: true };
    assert.equal((await t.nuevoCliente().post('/api/postulacion', datos)).estado, 403);
    await admin.put('/api/admin/modulos/postulacion', { activo: true });
    const dev = t.nuevoCliente();
    assert.equal((await dev.post('/api/postulacion', datos)).estado, 201);
    await admin.put('/api/admin/modulos/correos_dev', { activo: false });
    assert.equal((await dev.get('/api/dev/perfil')).datos.correos_abiertos, false);
    assert.equal((await dev.post('/api/dev/correo', { alias: 'eldev' })).estado, 403);
  });

  test('activar menores desde el panel permite que postulen con tutor', async () => {
    const anio = new Date().getFullYear() - 16;
    const datos = { nombre: 'Peque', email: 'menor@ejemplo.com', password: CLAVE, alias: 'peque', fecha_nacimiento: `${anio}-01-01`,
      habilidades: 'JS', acepta: true, tutor_email: 'tutor@ejemplo.com' };
    assert.equal((await t.nuevoCliente().post('/api/postulacion', datos)).estado, 400);
    await admin.put('/api/admin/modulos/menores', { activo: true });
    assert.equal((await t.nuevoCliente().post('/api/postulacion', datos)).estado, 201);
    const acciones = (await admin.get('/api/admin/actividad')).datos.actividad.map((a) => a.accion);
    assert.ok(acciones.includes('modulo_activado') && acciones.includes('modulo_desactivado'));
  });
});

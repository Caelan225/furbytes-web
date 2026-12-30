// Correos @furbytes.xyz de los devs sincronizados con Email Routing de Cloudflare (API simulada).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './ayudantes.js';

// Cloudflare falso en memoria: zonas, direcciones de destino y reglas.
function cloudflareFalso() {
  const estado = { direcciones: [], reglas: [], llamadas: [], fallar: false };
  let n = 0;
  const ok = (result) => new Response(JSON.stringify({ success: true, errors: [], result }), { status: 200 });
  estado.fetch = async (url, { method, headers, body }) => {
    const ruta = new URL(url).pathname.replace('/client/v4', '') + new URL(url).search;
    estado.llamadas.push(`${method} ${ruta}`);
    assert.equal(headers.Authorization, 'Bearer token-de-prueba');
    if (estado.fallar) return new Response(JSON.stringify({ success: false, errors: [{ message: 'Authentication error' }] }), { status: 403 });
    const datos = body ? JSON.parse(body) : null;
    if (ruta.startsWith('/zones?name=')) return ok([{ id: 'zona1', name: 'furbytes.xyz' }]);
    if (ruta.startsWith('/accounts/') && method === 'GET') return ok(estado.direcciones);
    if (ruta.startsWith('/accounts/') && method === 'POST') {
      const d = { id: `d${++n}`, email: datos.email, verified: null };
      estado.direcciones.push(d);
      return ok(d);
    }
    if (ruta.startsWith('/zones/zona1/email/routing/rules')) {
      const id = ruta.split('/rules/')[1];
      if (method === 'GET') return ok(estado.reglas);
      if (method === 'POST') { const r = { id: `r${++n}`, ...datos }; estado.reglas.push(r); return ok(r); }
      const i = estado.reglas.findIndex((r) => r.id === id);
      if (method === 'PUT') { estado.reglas[i] = { id, ...datos }; return ok(estado.reglas[i]); }
      if (method === 'DELETE') { estado.reglas.splice(i, 1); return ok({ id }); }
    }
    return new Response('{}', { status: 404 });
  };
  return estado;
}

describe('correo de dev con Cloudflare', () => {
  let t, admin, devId, cf;
  before(async () => {
    cf = cloudflareFalso();
    t = await montar({ CLOUDFLARE_API_TOKEN: 'token-de-prueba' }, { fetchCloudflare: cf.fetch });
    await t.crearUsuario({ email: 'dueno@ejemplo.com', rol: 'admin', nombre: 'Dueño' });
    devId = await t.crearUsuario({ email: 'dev.personal@ejemplo.com', rol: 'dev', nombre: 'Dev' });
    t.db.prepare(`INSERT INTO devs (usuario_id, alias, habilidades, fecha_nacimiento, estado) VALUES (?, 'pixel', 'js', '1999-01-01', 'aprobado')`).run(devId);
    admin = t.nuevoCliente();
    await admin.login('dueno@ejemplo.com');
  });
  after(() => t.cerrar());

  test('activar agrega el destino y crea la regla de reenvío', async () => {
    const r = await admin.put(`/api/admin/devs/${devId}/correo`, { alias: 'pixel', estado: 'activo' });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.dev.correo_estado, 'activo');
    assert.equal(r.datos.destino_verificado, false);
    assert.deepEqual(cf.direcciones.map((d) => d.email), ['dev.personal@ejemplo.com']);
    assert.equal(cf.reglas.length, 1);
    assert.equal(cf.reglas[0].enabled, true);
    assert.deepEqual(cf.reglas[0].matchers, [{ type: 'literal', field: 'to', value: 'pixel@furbytes.xyz' }]);
    assert.deepEqual(cf.reglas[0].actions, [{ type: 'forward', value: ['dev.personal@ejemplo.com'] }]);
    const e = await admin.get(`/api/admin/devs/${devId}/correo/cloudflare`);
    assert.deepEqual(e.datos.estado, { al_buzon: false, regla: 'activa', reenvia_a: 'dev.personal@ejemplo.com', destino_agregado: true, destino_verificado: false });
  });

  test('activar de nuevo no duplica nada', async () => {
    await admin.put(`/api/admin/devs/${devId}/correo`, { alias: 'pixel', estado: 'activo' });
    assert.equal(cf.direcciones.length, 1);
    assert.equal(cf.reglas.length, 1);
  });

  test('desactivar apaga la regla; cambiar de alias mueve la regla', async () => {
    await admin.put(`/api/admin/devs/${devId}/correo`, { alias: 'pixel', estado: 'desactivado' });
    assert.equal(cf.reglas[0].enabled, false);
    await admin.put(`/api/admin/devs/${devId}/correo`, { alias: 'pixeldev', estado: 'activo' });
    assert.equal(cf.reglas.length, 1);
    assert.equal(cf.reglas[0].matchers[0].value, 'pixeldev@furbytes.xyz');
  });

  test('quitar borra la regla', async () => {
    const r = await admin.put(`/api/admin/devs/${devId}/correo`, { estado: 'sin_solicitar' });
    assert.equal(r.estado, 200);
    assert.equal(cf.reglas.length, 0);
  });

  test('si Cloudflare falla, no se activa y se explica el motivo', async () => {
    cf.fallar = true;
    const r = await admin.put(`/api/admin/devs/${devId}/correo`, { alias: 'pixel', estado: 'activo' });
    cf.fallar = false;
    assert.equal(r.estado, 502);
    assert.match(r.datos.error, /token/);
    assert.equal((await admin.get(`/api/admin/devs/${devId}`)).datos.dev.correo_estado, 'sin_solicitar');
  });
});

describe('correo de dev sin token de Cloudflare', () => {
  let t, admin, devId;
  before(async () => {
    t = await montar({});
    await t.crearUsuario({ email: 'dueno@ejemplo.com', rol: 'admin', nombre: 'Dueño' });
    devId = await t.crearUsuario({ email: 'dev@ejemplo.com', rol: 'dev', nombre: 'Dev' });
    t.db.prepare(`INSERT INTO devs (usuario_id, alias, habilidades, fecha_nacimiento, estado) VALUES (?, 'pixel', 'js', '1999-01-01', 'aprobado')`).run(devId);
    admin = t.nuevoCliente();
    await admin.login('dueno@ejemplo.com');
  });
  after(() => t.cerrar());

  test('sigue funcionando a mano', async () => {
    assert.equal((await admin.get(`/api/admin/devs/${devId}`)).datos.cloudflare, false);
    const r = await admin.put(`/api/admin/devs/${devId}/correo`, { alias: 'pixel', estado: 'activo' });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.dev.correo_estado, 'activo');
  });
});

describe('Worker de correo', () => {
  let t, admin, devId, cf;
  before(async () => {
    cf = { scripts: {}, reglas: [] };
    const base = (url, opts) => {
      const ruta = new URL(url).pathname.replace('/client/v4', '');
      if (ruta.includes('/workers/scripts/')) {
        cf.scripts[ruta.split('/').pop()] = opts.body;
        return new Response(JSON.stringify({ success: true, result: {} }));
      }
      if (ruta === '/zones') return new Response(JSON.stringify({ success: true, result: [{ id: 'z' }] }));
      if (ruta.endsWith('/rules') && opts.method === 'GET') return new Response(JSON.stringify({ success: true, result: cf.reglas }));
      if (ruta.endsWith('/rules') && opts.method === 'POST') { cf.reglas.push({ id: String(cf.reglas.length + 1), ...JSON.parse(opts.body) }); return new Response(JSON.stringify({ success: true, result: {} })); }
      if (ruta.includes('/rules/') && opts.method === 'PUT') { const id = ruta.split('/').pop(); const i = cf.reglas.findIndex((r) => r.id === id); cf.reglas[i] = { id, ...JSON.parse(opts.body) }; return new Response(JSON.stringify({ success: true, result: {} })); }
      if (ruta.includes('/addresses')) return new Response(JSON.stringify({ success: true, result: opts.method === 'GET' ? [] : { email: 'x' } }));
      return new Response('{}', { status: 404 });
    };
    t = await montar({ CLOUDFLARE_API_TOKEN: 'token-de-prueba' }, { fetchCloudflare: async (u, o) => base(u, o) });
    await t.crearUsuario({ email: 'dueno@ejemplo.com', rol: 'admin', nombre: 'Dueño' });
    devId = await t.crearUsuario({ email: 'dev@ejemplo.com', rol: 'dev' });
    t.db.prepare(`INSERT INTO devs (usuario_id, alias, habilidades, fecha_nacimiento, estado) VALUES (?, 'pixel', 'js', '1999-01-01', 'aprobado')`).run(devId);
    admin = t.nuevoCliente();
    await admin.login('dueno@ejemplo.com');
    await admin.put(`/api/admin/devs/${devId}/correo`, { alias: 'pixel', estado: 'activo' });
  });
  after(() => t.cerrar());

  test('instalar el Worker sube el script y pasa los buzones al portal', async () => {
    assert.equal(cf.reglas[0].actions[0].type, 'forward');
    const r = await admin.post('/api/admin/correo/worker', {});
    assert.equal(r.estado, 200);
    assert.equal(r.datos.buzones, 1);
    assert.ok(cf.scripts['furbytes-correo']);
    assert.deepEqual(cf.reglas[0].actions, [{ type: 'worker', value: ['furbytes-correo'] }]);
    assert.equal((await admin.get('/api/admin/correo')).datos.worker, true);
  });
});

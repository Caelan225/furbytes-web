// Autenticación: contraseñas, sesiones, límites de intentos, enlaces de un solo uso y forward-auth.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, CLAVE } from './ayudantes.js';
import { hashClave, verificarClave } from '../server/seguridad.js';
import { leerConfig } from '../server/config.js';
import { validarNext } from '../server/sesiones.js';

describe('contraseñas', () => {
  test('scrypt con sal por usuario y verificación', async () => {
    const a = await hashClave('correcta-horse-battery');
    const b = await hashClave('correcta-horse-battery');
    assert.match(a, /^scrypt\$32768\$8\$1\$/);
    assert.notEqual(a, b, 'cada hash debe usar una sal distinta');
    assert.equal(await verificarClave('correcta-horse-battery', a), true);
    assert.equal(await verificarClave('incorrecta', a), false);
    assert.equal(await verificarClave('x', 'no-es-un-hash'), false);
  });
});

describe('sesiones', () => {
  let t;
  before(async () => {
    t = await montar({ LOGIN_MAX_EMAIL: '3', LOGIN_MAX_IP: '50' });
    await t.crearUsuario({ email: 'ana@ejemplo.com' });
    await t.crearUsuario({ email: 'inactivo@ejemplo.com', activo: 0 });
    await t.crearUsuario({ email: 'bloqueo@ejemplo.com' });
  });
  after(() => t.cerrar());

  test('login correcto: cookie HttpOnly, SameSite=Lax y sesión en el servidor', async () => {
    const c = t.nuevoCliente();
    const r = await c.login('ana@ejemplo.com');
    assert.equal(r.estado, 200);
    assert.equal(r.datos.usuario.email, 'ana@ejemplo.com');
    assert.equal(r.datos.usuario.clave_hash, undefined, 'nunca se devuelve el hash');
    const cookie = r.res.headers.getSetCookie().find((x) => x.startsWith('furbytes_sesion='));
    assert.ok(cookie, 'debe fijar la cookie de sesión');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\//);
    const s = await c.get('/api/sesion');
    assert.equal(s.datos.usuario.email, 'ana@ejemplo.com');
    assert.ok(s.datos.csrf);
  });

  test('correo en mayúsculas también funciona', async () => {
    const r = await t.nuevoCliente().login('ANA@Ejemplo.com');
    assert.equal(r.estado, 200);
  });

  test('contraseña incorrecta, usuario inexistente o desactivado: 401 con el mismo mensaje', async () => {
    const a = await t.nuevoCliente().login('ana@ejemplo.com', 'otra-clave-cualquiera');
    const b = await t.nuevoCliente().login('nadie@ejemplo.com');
    const c = await t.nuevoCliente().login('inactivo@ejemplo.com');
    assert.equal(a.estado, 401);
    assert.equal(b.estado, 401);
    assert.equal(c.estado, 401);
    assert.equal(a.datos.error, b.datos.error);
    assert.equal(a.datos.error, c.datos.error);
  });

  test('el login regenera la sesión (el token anterior deja de valer)', async () => {
    const c = t.nuevoCliente();
    await c.login('ana@ejemplo.com');
    const anterior = c.cookies.get('furbytes_sesion');
    await c.login('ana@ejemplo.com');
    const nueva = c.cookies.get('furbytes_sesion');
    assert.notEqual(anterior, nueva);
    const viejo = t.nuevoCliente();
    viejo.cookies.set('furbytes_sesion', anterior);
    const s = await viejo.get('/api/sesion');
    assert.equal(s.datos.usuario, null);
  });

  test('logout invalida la sesión en el servidor', async () => {
    const c = t.nuevoCliente();
    await c.login('ana@ejemplo.com');
    const token = c.cookies.get('furbytes_sesion');
    const r = await c.post('/api/logout');
    assert.equal(r.estado, 200);
    const robado = t.nuevoCliente();
    robado.cookies.set('furbytes_sesion', token);
    assert.equal((await robado.get('/api/sesion')).datos.usuario, null);
  });

  test('sesión caducada: no vale', async () => {
    const c = t.nuevoCliente();
    await c.login('ana@ejemplo.com');
    t.db.prepare('UPDATE sesiones SET expira_en = ?').run(Date.now() - 1000);
    assert.equal((await c.get('/api/sesion')).datos.usuario, null);
  });

  test('límite de intentos por correo: tras 3 fallos, 429 aunque la contraseña sea correcta', async () => {
    for (let i = 0; i < 3; i++) {
      const r = await t.nuevoCliente().login('bloqueo@ejemplo.com', 'mala-mala-mala');
      assert.equal(r.estado, 401);
    }
    const r = await t.nuevoCliente().login('bloqueo@ejemplo.com');
    assert.equal(r.estado, 429);
    assert.ok(Number(r.res.headers.get('retry-after')) > 0);
  });
});

describe('límite por IP', () => {
  let t;
  before(async () => {
    t = await montar({ LOGIN_MAX_IP: '4', LOGIN_MAX_EMAIL: '100' });
    await t.crearUsuario({ email: 'ip@ejemplo.com' });
  });
  after(() => t.cerrar());

  test('tras 4 fallos desde la misma IP, 429 para cualquier correo', async () => {
    for (let i = 0; i < 4; i++) await t.nuevoCliente().login(`x${i}@ejemplo.com`, 'mala-mala-mala');
    const r = await t.nuevoCliente().login('ip@ejemplo.com');
    assert.equal(r.estado, 429);
  });
});

describe('invitaciones y restablecimiento', () => {
  let t;
  let admin;
  before(async () => {
    t = await montar();
    await t.crearUsuario({ email: 'admin@ejemplo.com', rol: 'admin' });
    admin = t.nuevoCliente();
    await admin.login('admin@ejemplo.com');
  });
  after(() => t.cerrar());

  const tokenDe = (url) => /#(?:invitacion|restablecer)=(.+)$/.exec(url)[1];

  test('flujo completo: crear cliente, invitación, elegir contraseña y entrar; el enlace es de un solo uso', async () => {
    const r = await admin.post('/api/admin/clientes', { email: 'nuevo@ejemplo.com', nombre: 'Nuevo' });
    assert.equal(r.estado, 201);
    assert.match(r.datos.enlace.url, /^https:\/\/www\.furbytes\.xyz\/portal\/clave\.html#invitacion=/);
    const token = tokenDe(r.datos.enlace.url);

    // Sin contraseña todavía no se puede entrar.
    assert.equal((await t.nuevoCliente().login('nuevo@ejemplo.com')).estado, 401);

    const anon = t.nuevoCliente();
    const info = await anon.post('/api/clave/token', { token });
    assert.equal(info.estado, 200);
    assert.deepEqual(info.datos, { tipo: 'invitacion', email: 'nuevo@ejemplo.com' });

    assert.equal((await anon.post('/api/clave/establecer', { token, password: 'corta' })).estado, 400);
    assert.equal((await anon.post('/api/clave/establecer', { token, password: CLAVE })).estado, 200);
    assert.equal((await t.nuevoCliente().login('nuevo@ejemplo.com')).estado, 200);

    // Segundo uso: rechazado.
    assert.equal((await anon.post('/api/clave/establecer', { token, password: 'otra-clave-distinta' })).estado, 400);
    assert.equal((await anon.post('/api/clave/token', { token })).estado, 400);
  });

  test('el restablecimiento cierra las sesiones abiertas e invalida enlaces anteriores', async () => {
    const id = await t.crearUsuario({ email: 'olvido@ejemplo.com' });
    const cliente = t.nuevoCliente();
    await cliente.login('olvido@ejemplo.com');
    const primero = await admin.post(`/api/admin/clientes/${id}/enlace`, { tipo: 'restablecer' });
    const segundo = await admin.post(`/api/admin/clientes/${id}/enlace`, { tipo: 'restablecer' });
    assert.equal(segundo.estado, 201);
    assert.equal((await t.nuevoCliente().post('/api/clave/token', { token: tokenDe(primero.datos.enlace.url) })).estado, 400,
      'generar un enlace nuevo invalida el anterior');
    const r = await t.nuevoCliente().post('/api/clave/establecer', { token: tokenDe(segundo.datos.enlace.url), password: 'nueva-clave-segura-123' });
    assert.equal(r.estado, 200);
    assert.equal((await cliente.get('/api/sesion')).datos.usuario, null, 'la sesión anterior queda cerrada');
    assert.equal((await t.nuevoCliente().login('olvido@ejemplo.com', 'nueva-clave-segura-123')).estado, 200);
  });

  test('enlace caducado: rechazado', async () => {
    const id = await t.crearUsuario({ email: 'caduca@ejemplo.com', clave: null });
    const r = await admin.post(`/api/admin/clientes/${id}/enlace`, { tipo: 'invitacion' });
    t.db.prepare('UPDATE enlaces SET expira_en = ? WHERE usuario_id = ?').run(Date.now() - 1, id);
    assert.equal((await t.nuevoCliente().post('/api/clave/token', { token: tokenDe(r.datos.enlace.url) })).estado, 400);
  });

  test('cambio de contraseña exige la actual y cierra las demás sesiones', async () => {
    await t.crearUsuario({ email: 'cambio@ejemplo.com' });
    const a = t.nuevoCliente();
    const b = t.nuevoCliente();
    await a.login('cambio@ejemplo.com');
    await b.login('cambio@ejemplo.com');
    assert.equal((await a.post('/api/cuenta/clave', { actual: 'no-es-esta-clave', nueva: 'otra-clave-larga-1' })).estado, 400);
    assert.equal((await a.post('/api/cuenta/clave', { actual: CLAVE, nueva: 'otra-clave-larga-1' })).estado, 200);
    assert.ok((await a.get('/api/sesion')).datos.usuario, 'la sesión actual sigue abierta');
    assert.equal((await b.get('/api/sesion')).datos.usuario, null, 'las otras sesiones se cierran');
  });
});

describe('forward-auth del panel de Coolify', () => {
  let t;
  before(async () => {
    t = await montar();
    await t.crearUsuario({ email: 'admin@ejemplo.com', rol: 'admin' });
    await t.crearUsuario({ email: 'cliente@ejemplo.com' });
  });
  after(() => t.cerrar());

  const cabeceras = { 'X-Forwarded-Proto': 'http', 'X-Forwarded-Host': 'panel.furbytes.xyz', 'X-Forwarded-Uri': '/project/abc?x=1' };

  test('sin sesión: 302 al login con next en https (aunque X-Forwarded-Proto diga http)', async () => {
    const r = await t.nuevoCliente().get('/portal/api/forward-auth', { cabeceras });
    assert.equal(r.estado, 302);
    const destino = new URL(r.res.headers.get('location'));
    assert.equal(destino.origin + destino.pathname, 'https://www.furbytes.xyz/portal/');
    assert.equal(destino.searchParams.get('next'), 'https://panel.furbytes.xyz/project/abc?x=1');
  });

  test('cliente (no admin): 302; admin: 200', async () => {
    const cliente = t.nuevoCliente();
    await cliente.login('cliente@ejemplo.com');
    assert.equal((await cliente.get('/portal/api/forward-auth', { cabeceras })).estado, 302);
    const admin = t.nuevoCliente();
    await admin.login('admin@ejemplo.com');
    assert.equal((await admin.get('/portal/api/forward-auth', { cabeceras })).estado, 200);
  });

  test('host ajeno: redirige al login sin next', async () => {
    const r = await t.nuevoCliente().get('/portal/api/forward-auth', { cabeceras: { ...cabeceras, 'X-Forwarded-Host': 'evil.com' } });
    assert.equal(r.estado, 302);
    assert.equal(r.res.headers.get('location'), 'https://www.furbytes.xyz/portal/');
  });

  test('tras el login, un admin vuelve a next solo si es de furbytes.xyz', async () => {
    const ok = await t.nuevoCliente().login('admin@ejemplo.com', CLAVE, { next: 'https://panel.furbytes.xyz/' });
    assert.equal(ok.datos.redireccion, 'https://panel.furbytes.xyz/');
    const malo = await t.nuevoCliente().login('admin@ejemplo.com', CLAVE, { next: 'https://furbytes.xyz.evil.com/' });
    assert.equal(malo.datos.redireccion, null);
    const cliente = await t.nuevoCliente().login('cliente@ejemplo.com', CLAVE, { next: 'https://panel.furbytes.xyz/' });
    assert.equal(cliente.datos.redireccion, null, 'un cliente no se redirige al panel');
  });

  test('validarNext rechaza redirecciones abiertas', () => {
    const config = leerConfig({ NODE_ENV: 'production' });
    assert.equal(validarNext('https://panel.furbytes.xyz/a', config), 'https://panel.furbytes.xyz/a');
    assert.equal(validarNext('https://furbytes.xyz/', config), 'https://furbytes.xyz/');
    assert.equal(validarNext('http://panel.furbytes.xyz/', config), null, 'en producción solo https');
    assert.equal(validarNext('https://evilfurbytes.xyz/', config), null);
    assert.equal(validarNext('https://user:pw@panel.furbytes.xyz/', config), null);
    assert.equal(validarNext('//evil.com', config), null);
    assert.equal(validarNext('javascript:alert(1)', config), null);
  });

  test('COOKIE_DOMAIN: la cookie se emite para el dominio y con prefijo __Secure-', async () => {
    const config = leerConfig({ NODE_ENV: 'production', COOKIE_DOMAIN: '.furbytes.xyz' });
    assert.equal(config.cookieSegura, true);
    assert.equal(config.cookieNombre, '__Secure-furbytes_sesion');
    const sinDominio = leerConfig({ NODE_ENV: 'production' });
    assert.equal(sinDominio.cookieNombre, '__Host-furbytes_sesion');
    const t2 = await montar({ COOKIE_DOMAIN: '.furbytes.xyz' });
    await t2.crearUsuario({ email: 'a@ejemplo.com' });
    const r = await t2.nuevoCliente().login('a@ejemplo.com');
    const cookie = r.res.headers.getSetCookie()[0];
    assert.match(cookie, /Domain=\.?furbytes\.xyz/i);
    await t2.cerrar();
  });
});

// Sitio estático, cabeceras de seguridad y healthcheck.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './ayudantes.js';

describe('sitio estático y cabeceras', () => {
  let t;
  before(async () => { t = await montar(); });
  after(() => t.cerrar());

  for (const ruta of ['/', '/contacto.html', '/portal/', '/css/estilo.css', '/api/sesion', '/healthz']) {
    test(`cabeceras de seguridad en ${ruta}`, async () => {
      const r = await t.nuevoCliente().get(ruta);
      assert.equal(r.estado, 200, ruta);
      const csp = r.res.headers.get('content-security-policy');
      assert.match(csp, /default-src 'self'/);
      assert.match(csp, /script-src 'self'(;|$)/);
      assert.doesNotMatch(csp, /unsafe-inline/);
      assert.equal(r.res.headers.get('x-frame-options'), 'SAMEORIGIN');
      assert.equal(r.res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(r.res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
      assert.equal(r.res.headers.get('x-powered-by'), null);
    });
  }

  test('portada y contacto se sirven como antes', async () => {
    const inicio = await t.nuevoCliente().get('/');
    assert.match(inicio.datos, /furbytes — desarrollador de software/);
    assert.match(inicio.datos, /Iniciar sesión/);
    assert.match(inicio.datos, /\/portal\/registro.html/);
    const contacto = await t.nuevoCliente().get('/contacto.html');
    assert.match(contacto.datos, /Contacto — furbytes/);
    const gpg = await t.nuevoCliente().get('/gpg.asc');
    assert.match(gpg.res.headers.get('content-type'), /text\/plain/);
  });

  test('las páginas no usan estilos ni scripts en línea (la CSP los bloquearía)', async () => {
    for (const ruta of ['/', '/contacto.html', '/portal/', '/portal/clave.html', '/portal/panel.html', '/portal/factura.html']) {
      const html = (await t.nuevoCliente().get(ruta)).datos;
      assert.doesNotMatch(html, /\sstyle=/, `${ruta} tiene style=`);
      assert.doesNotMatch(html, /<script>(?!<\/script>)/, `${ruta} tiene un script en línea`);
      assert.doesNotMatch(html, /\son[a-z]+=/, `${ruta} tiene un manejador en línea`);
    }
  });

  test('no se sirve el código del servidor ni archivos ocultos', async () => {
    for (const ruta of ['/server/app.js', '/package.json', '/../server/app.js', '/.env']) {
      assert.equal((await t.nuevoCliente().get(ruta)).estado, 404, ruta);
    }
  });

  test('healthz responde ok', async () => {
    const r = await t.nuevoCliente().get('/healthz');
    assert.deepEqual(r.datos, { ok: true });
  });

  test('la API responde 404 en JSON y no se cachea', async () => {
    const r = await t.nuevoCliente().get('/api/no-existe');
    assert.equal(r.estado, 404);
    assert.ok(r.datos.error);
    assert.equal(r.res.headers.get('cache-control'), 'no-store');
  });

  test('JSON mal formado: 400 y no error interno', async () => {
    const r = await t.nuevoCliente().pedir('POST', '/api/login', null, { crudo: '{malo' });
    assert.equal(r.estado, 400);
  });
});

// Webmail @furbytes.xyz: recepción desde el Worker, lectura, envío, respuestas, papelera y buzón de admin.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar } from './ayudantes.js';
import { crearCorreo, transporteMemoria } from '../server/correo.js';
import { leerConfig } from '../server/config.js';
import { secretoEntrante } from '../server/buzon.js';

const CRUDO = [
  'From: =?UTF-8?Q?Jos=C3=A9_Cliente?= <jose@cliente.com>',
  'To: pixel@furbytes.xyz',
  'Subject: Consulta por el proyecto',
  'Message-ID: <abc123@cliente.com>',
  'Content-Type: multipart/mixed; boundary=zz',
  '',
  '--zz',
  'Content-Type: multipart/alternative; boundary=yy',
  '',
  '--yy',
  'Content-Type: text/plain; charset=utf-8',
  '',
  'Hola, ¿cómo va?',
  '--yy',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<p>Hola, <b>¿cómo va?</b></p><img src="https://rastreo.example/p.gif"><script>alert(1)</script>',
  '--yy--',
  '--zz',
  'Content-Type: application/pdf; name=brief.pdf',
  'Content-Disposition: attachment; filename=brief.pdf',
  'Content-Transfer-Encoding: base64',
  '',
  'SGVsbG8=',
  '--zz--',
  '',
].join('\r\n');

describe('webmail', () => {
  let t, tx, correo, dev, admin, devId, adminId, secreto;
  const entrante = (para, cuerpo = CRUDO, token = secreto) => fetch(`${t.base}/api/correo/entrante`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'message/rfc822', 'X-Para': para }, body: cuerpo,
  });

  before(async () => {
    tx = transporteMemoria();
    correo = crearCorreo(leerConfig({ PUBLIC_URL: 'https://www.furbytes.xyz' }), { transporte: tx });
    t = await montar({}, { correo });
    adminId = await t.crearUsuario({ email: 'dueno@ejemplo.com', rol: 'admin', nombre: 'Dueño' });
    devId = await t.crearUsuario({ email: 'dev@ejemplo.com', rol: 'dev', nombre: 'Nombre Real' });
    t.db.prepare(`INSERT INTO devs (usuario_id, alias, habilidades, fecha_nacimiento, estado, correo_alias, correo_estado)
      VALUES (?, 'pixel', 'js', '1999-01-01', 'aprobado', 'pixel', 'activo')`).run(devId);
    secreto = secretoEntrante(t.db);
    dev = t.nuevoCliente();
    await dev.login('dev@ejemplo.com');
    admin = t.nuevoCliente();
    await admin.login('dueno@ejemplo.com');
  });
  after(() => t.cerrar());

  test('la entrada exige el secreto del Worker y una dirección activa', async () => {
    assert.equal((await entrante('pixel@furbytes.xyz', CRUDO, 'malo')).status, 401);
    assert.equal((await entrante('nadie@furbytes.xyz')).status, 404);
    assert.equal((await entrante('pixel@otro.com')).status, 404);
  });

  test('recibe, lista y lee un correo con adjunto', async () => {
    assert.equal((await entrante('Pixel@furbytes.xyz')).status, 201);
    const b = await dev.get('/api/correo/buzon');
    assert.equal(b.datos.direccion, 'pixel@furbytes.xyz');
    assert.equal(b.datos.correos.length, 1);
    const c = b.datos.correos[0];
    assert.equal(c.de, 'jose@cliente.com');
    assert.equal(c.de_nombre, 'José Cliente');
    assert.equal(c.leido, false);
    assert.equal(c.adjuntos, 1);
    assert.equal(b.datos.conteo.entrada.sin_leer, 1);
    const m = await dev.get(`/api/correo/mensajes/${c.id}`);
    assert.equal(m.datos.correo.texto.trim(), 'Hola, ¿cómo va?');
    assert.equal(m.datos.correo.tiene_html, true);
    assert.equal(m.datos.correo.adjuntos[0].nombre, 'brief.pdf');
    assert.equal((await dev.get('/api/correo/sin-leer')).datos.sin_leer, 0);
    const adj = await dev.pedir('GET', `/api/correo/mensajes/${c.id}/adjuntos/${m.datos.correo.adjuntos[0].id}`);
    assert.match(adj.res.headers.get('content-disposition'), /attachment/);
  });

  test('el HTML se sirve aislado: sin scripts ni recursos remotos', async () => {
    const id = (await dev.get('/api/correo/buzon')).datos.correos[0].id;
    const r = await dev.pedir('GET', `/api/correo/mensajes/${id}/html`);
    const csp = r.res.headers.get('content-security-policy');
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /sandbox/);
    assert.doesNotMatch(csp, /script-src/);
  });

  test('otra cuenta no ve el correo', async () => {
    const id = (await dev.get('/api/correo/buzon')).datos.correos[0].id;
    assert.equal((await admin.get(`/api/correo/mensajes/${id}`)).estado, 404);
    assert.equal((await admin.post('/api/correo/enviar', { para: 'x@y.com', texto: 'hola' })).estado, 409);
  });

  test('envía y responde como alias@furbytes.xyz, sin exponer el nombre real del dev', async () => {
    const orig = (await dev.get('/api/correo/buzon')).datos.correos[0];
    const r = await dev.post('/api/correo/enviar', {
      para: 'jose@cliente.com', asunto: 'Re: Consulta por el proyecto', texto: 'Va muy bien.', responde_a: orig.id,
      adjuntos: [{ nombre: 'avance.txt', tipo: 'text/plain', datos: Buffer.from('avance').toString('base64') }],
    });
    assert.equal(r.estado, 201);
    const m = tx.enviados.at(-1);
    assert.equal(m.from, '"pixel · furbytes" <pixel@furbytes.xyz>');
    assert.equal(m.to, 'jose@cliente.com');
    assert.equal(m.inReplyTo, '<abc123@cliente.com>');
    assert.equal(m.attachments[0].filename, 'avance.txt');
    assert.doesNotMatch(JSON.stringify(m), /Nombre Real/);
    const enviados = await dev.get('/api/correo/buzon?carpeta=enviados');
    assert.equal(enviados.datos.correos[0].para, 'jose@cliente.com');
  });

  test('valida destinatarios', async () => {
    assert.equal((await dev.post('/api/correo/enviar', { para: '', texto: 'x' })).estado, 400);
    assert.equal((await dev.post('/api/correo/enviar', { para: 'no-es-correo', texto: 'x' })).estado, 400);
  });

  test('papelera: mover, restaurar y borrar definitivo', async () => {
    const id = (await dev.get('/api/correo/buzon')).datos.correos[0].id;
    assert.equal((await dev.pedir('DELETE', `/api/correo/mensajes/${id}`)).datos.definitivo, false);
    assert.equal((await dev.get('/api/correo/buzon?carpeta=papelera')).datos.correos.length, 1);
    assert.equal((await dev.put(`/api/correo/mensajes/${id}`, { carpeta: 'entrada' })).datos.carpeta, 'entrada');
    await dev.pedir('DELETE', `/api/correo/mensajes/${id}`);
    assert.equal((await dev.pedir('DELETE', `/api/correo/mensajes/${id}`)).datos.definitivo, true);
    assert.equal((await dev.get(`/api/correo/mensajes/${id}`)).estado, 404);
  });

  test('un admin puede tener su propio buzón', async () => {
    assert.equal((await admin.put('/api/admin/correo/buzon', { alias: 'pixel' })).estado, 409);
    assert.equal((await admin.put('/api/admin/correo/buzon', { alias: 'contacto' })).estado, 200);
    assert.equal((await admin.put('/api/admin/correo/buzon', { alias: 'nicolas' })).estado, 200);
    assert.equal((await admin.get('/api/admin/correo')).datos.buzon, 'nicolas');
    assert.equal((await entrante('nicolas@furbytes.xyz')).status, 201);
    assert.equal((await admin.get('/api/correo/buzon')).datos.correos.length, 1);
    assert.equal((await dev.get('/api/correo/buzon')).datos.correos.length, 0);
  });
});

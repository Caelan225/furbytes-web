// Envío de correos: verificación, olvido de contraseña, invitaciones y avisos de facturas.
// Se usa un transporte en memoria: no sale nada a la red.
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { montar, CLAVE, crearFactura } from './ayudantes.js';
import { crearCorreo, transporteMemoria } from '../server/correo.js';
import { revisarVencimientos } from '../server/avisos.js';
import { leerConfig } from '../server/config.js';

const tokenDe = (texto) => /#(?:verificacion|invitacion|restablecer)=([A-Za-z0-9_-]+)/.exec(texto)[1];

async function montarConCorreo(env = {}) {
  const tx = transporteMemoria();
  const config = leerConfig({ PUBLIC_URL: 'https://www.furbytes.xyz', ...env });
  const correo = crearCorreo(config, { transporte: tx });
  const t = await montar({ REGISTRO_MAX_IP: '100', CORREO_MAX_IP: '1000', ...env }, { correo });
  return { t, tx, correo };
}

describe('correo sin SMTP configurado', () => {
  test('no está configurado y no envía nada', async () => {
    const correo = crearCorreo(leerConfig({}));
    assert.equal(correo.configurado, false);
    assert.equal(await correo.enviar({ para: 'a@b.c', asunto: 'x', texto: 'x', html: 'x' }), false);
  });

  test('con SMTP_HOST, SMTP_PASS y SMTP_FROM sí lo está', () => {
    const correo = crearCorreo(leerConfig({ SMTP_HOST: 'smtp.resend.com', SMTP_PASS: 're_prueba', SMTP_FROM: 'furbytes <no-responder@furbytes.xyz>' }));
    assert.equal(correo.configurado, true);
  });

  test('olvido de contraseña responde enviado:false', async () => {
    const t = await montar();
    try {
      await t.crearUsuario({ email: 'sin@ejemplo.com' });
      const r = await t.nuevoCliente().post('/api/clave/olvido', { email: 'sin@ejemplo.com' });
      assert.equal(r.estado, 200);
      assert.equal(r.datos.enviado, false);
    } finally {
      await t.cerrar();
    }
  });
});

describe('verificación de correo al registrarse', () => {
  let t, tx, correo;
  before(async () => ({ t, tx, correo } = await montarConCorreo()));
  after(() => t.cerrar());
  beforeEach(() => { tx.enviados.length = 0; });

  test('registro pendiente: no inicia sesión y envía el enlace', async () => {
    const c = t.nuevoCliente();
    const r = await c.post('/api/registro', { nombre: 'Ana', email: 'ana@ejemplo.com', password: CLAVE });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.verificar, true);
    assert.equal(r.datos.usuario, undefined);
    assert.equal((await c.get('/api/sesion')).datos.usuario, null);
    await correo.esperar();
    assert.equal(tx.enviados.length, 1);
    assert.equal(tx.enviados[0].to, 'ana@ejemplo.com');
    assert.match(tx.enviados[0].text, /verificar\.html#verificacion=/);
    assert.equal(t.db.prepare('SELECT verificado FROM usuarios WHERE email = ?').get('ana@ejemplo.com').verificado, 0);
  });

  test('sin confirmar no puede iniciar sesión (403); con el enlace queda dentro', async () => {
    await t.nuevoCliente().post('/api/registro', { nombre: 'Beto', email: 'beto@ejemplo.com', password: CLAVE });
    await correo.esperar();
    assert.equal((await t.nuevoCliente().login('beto@ejemplo.com')).estado, 403);
    const token = tokenDe(tx.enviados[0].text);
    const c = t.nuevoCliente();
    const v = await c.post('/api/verificar', { token });
    assert.equal(v.estado, 200);
    assert.equal(v.datos.usuario.email, 'beto@ejemplo.com');
    assert.equal((await c.get('/api/cliente/facturas')).estado, 200);
    // El enlace es de un solo uso.
    assert.equal((await t.nuevoCliente().post('/api/verificar', { token })).estado, 400);
    assert.equal((await t.nuevoCliente().login('beto@ejemplo.com')).estado, 200);
  });

  test('una contraseña incorrecta no revela si la cuenta está sin confirmar', async () => {
    await t.nuevoCliente().post('/api/registro', { nombre: 'Caro', email: 'caro@ejemplo.com', password: CLAVE });
    assert.equal((await t.nuevoCliente().login('caro@ejemplo.com', 'otra-clave-cualquiera')).estado, 401);
  });

  test('el enlace de verificación no sirve para cambiar la contraseña', async () => {
    await t.nuevoCliente().post('/api/registro', { nombre: 'Dani', email: 'dani@ejemplo.com', password: CLAVE });
    await correo.esperar();
    const token = tokenDe(tx.enviados[0].text);
    assert.equal((await t.nuevoCliente().post('/api/clave/token', { token })).estado, 400);
    assert.equal((await t.nuevoCliente().post('/api/clave/establecer', { token, password: 'otra-clave-muy-larga' })).estado, 400);
  });

  test('volver a registrar un correo sin confirmar reemplaza el intento anterior', async () => {
    await t.nuevoCliente().post('/api/registro', { nombre: 'Eva', email: 'eva@ejemplo.com', password: CLAVE });
    const r = await t.nuevoCliente().post('/api/registro', { nombre: 'Eva Real', email: 'eva@ejemplo.com', password: 'clave-de-la-duena-real' });
    assert.equal(r.estado, 201);
    await correo.esperar();
    assert.equal(tx.enviados.length, 2);
    // Solo el último enlace sirve.
    assert.equal((await t.nuevoCliente().post('/api/verificar', { token: tokenDe(tx.enviados[0].text) })).estado, 400);
    assert.equal((await t.nuevoCliente().post('/api/verificar', { token: tokenDe(tx.enviados[1].text) })).estado, 200);
    assert.equal((await t.nuevoCliente().login('eva@ejemplo.com', 'clave-de-la-duena-real')).estado, 200);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE email = ?').get('eva@ejemplo.com').n, 1);
  });

  test('un correo ya confirmado da 409', async () => {
    await t.crearUsuario({ email: 'confirmado@ejemplo.com' });
    const r = await t.nuevoCliente().post('/api/registro', { nombre: 'X', email: 'confirmado@ejemplo.com', password: CLAVE });
    assert.equal(r.estado, 409);
  });

  test('reenviar: misma respuesta exista o no la cuenta; solo envía si está pendiente', async () => {
    await t.nuevoCliente().post('/api/registro', { nombre: 'Fede', email: 'fede@ejemplo.com', password: CLAVE });
    await correo.esperar();
    tx.enviados.length = 0;
    for (const email of ['fede@ejemplo.com', 'nadie@ejemplo.com', 'confirmado@ejemplo.com']) {
      const r = await t.nuevoCliente().post('/api/registro/reenviar', { email });
      assert.equal(r.estado, 200);
      assert.deepEqual(r.datos, { ok: true });
    }
    await correo.esperar();
    assert.deepEqual(tx.enviados.map((m) => m.to), ['fede@ejemplo.com']);
  });

  test('los usuarios que ya existían siguen confirmados tras la migración', () => {
    const fila = t.db.prepare("SELECT dflt_value FROM pragma_table_info('usuarios') WHERE name = 'verificado'").get();
    assert.equal(fila.dflt_value, '1');
  });
});

describe('olvidé mi contraseña', () => {
  let t, tx, correo;
  before(async () => {
    ({ t, tx, correo } = await montarConCorreo());
    await t.crearUsuario({ email: 'olvido@ejemplo.com', nombre: 'Gabi' });
    await t.crearUsuario({ email: 'inactivo@ejemplo.com', activo: 0 });
  });
  after(() => t.cerrar());
  beforeEach(() => { tx.enviados.length = 0; });

  test('envía un enlace que permite elegir una contraseña nueva', async () => {
    const r = await t.nuevoCliente().post('/api/clave/olvido', { email: 'OLVIDO@ejemplo.com' });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.enviado, true);
    await correo.esperar();
    assert.equal(tx.enviados.length, 1);
    assert.match(tx.enviados[0].subject, /Restablece/);
    const token = tokenDe(tx.enviados[0].text);
    assert.equal((await t.nuevoCliente().post('/api/clave/establecer', { token, password: 'nueva-clave-larguisima' })).estado, 200);
    assert.equal((await t.nuevoCliente().login('olvido@ejemplo.com', 'nueva-clave-larguisima')).estado, 200);
  });

  test('misma respuesta para correos inexistentes o cuentas desactivadas, sin enviar', async () => {
    for (const email of ['nadie@ejemplo.com', 'inactivo@ejemplo.com']) {
      const r = await t.nuevoCliente().post('/api/clave/olvido', { email });
      assert.equal(r.estado, 200);
      assert.deepEqual(r.datos, { ok: true, enviado: true });
    }
    await correo.esperar();
    assert.equal(tx.enviados.length, 0);
  });

  test('como mucho 3 correos por dirección y hora', async () => {
    for (let i = 0; i < 5; i++) await t.nuevoCliente().post('/api/clave/olvido', { email: 'limite@ejemplo.com' });
    await t.crearUsuario({ email: 'limite2@ejemplo.com' });
    for (let i = 0; i < 5; i++) await t.nuevoCliente().post('/api/clave/olvido', { email: 'limite2@ejemplo.com' });
    await correo.esperar();
    assert.equal(tx.enviados.length, 3);
  });
});

describe('correos del panel de admin y avisos de facturas', () => {
  let t, tx, correo, admin, clienteId;
  before(async () => {
    ({ t, tx, correo } = await montarConCorreo());
    await t.crearUsuario({ email: 'admin@ejemplo.com', rol: 'admin' });
    admin = t.nuevoCliente();
    await admin.login('admin@ejemplo.com');
  });
  after(() => t.cerrar());
  beforeEach(() => { tx.enviados.length = 0; });

  test('crear un cliente le envía la invitación y devuelve el enlace igualmente', async () => {
    const r = await admin.post('/api/admin/clientes', { email: 'cliente@ejemplo.com', nombre: 'Hugo' });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.correo_enviado, true);
    clienteId = r.datos.cliente.id;
    await correo.esperar();
    assert.equal(tx.enviados.length, 1);
    assert.equal(tx.enviados[0].to, 'cliente@ejemplo.com');
    assert.ok(tx.enviados[0].text.includes(r.datos.enlace.url));
  });

  test('generar un enlace de restablecimiento también lo envía', async () => {
    const r = await admin.post(`/api/admin/clientes/${clienteId}/enlace`, { tipo: 'restablecer' });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.correo_enviado, true);
    await correo.esperar();
    assert.match(tx.enviados[0].subject, /Restablece/);
  });

  test('emitir una factura avisa al cliente; un borrador no', async () => {
    const borrador = await crearFactura(admin, clienteId, { emitir: false });
    await correo.esperar();
    assert.equal(tx.enviados.length, 0);
    await admin.post(`/api/admin/facturas/${borrador.id}/emitir`);
    await crearFactura(admin, clienteId, { precio: '25000' });
    await correo.esperar();
    assert.equal(tx.enviados.length, 2);
    assert.match(tx.enviados[0].subject, /Nueva factura F-/);
    assert.match(tx.enviados[1].text, /\$25\.000 CLP/);
    assert.match(tx.enviados[1].text, /portal\/factura\.html\?id=/);
  });

  test('registrar un pago y marcar como pagada avisan al cliente', async () => {
    const f = await crearFactura(admin, clienteId, { precio: '10000' });
    tx.enviados.length = 0;
    assert.equal((await admin.post('/api/admin/pagos', { factura_id: f.id, importe: '4000' })).estado, 201);
    assert.equal((await admin.post(`/api/admin/facturas/${f.id}/pagada`, {})).estado, 200);
    await correo.esperar();
    assert.equal(tx.enviados.length, 2);
    assert.match(tx.enviados[0].text, /\$4\.000 CLP/);
    assert.match(tx.enviados[0].text, /Saldo pendiente: \$6\.000 CLP/);
    assert.match(tx.enviados[1].text, /pagada por completo/);
  });

  test('recordatorios: uno antes de vencer y otro al vencer, sin repetir', async () => {
    const f = await crearFactura(admin, clienteId, { emision: '2026-01-01', vence: '2026-01-20' });
    t.db.prepare("UPDATE facturas SET estado = 'anulada' WHERE id <> ? AND estado = 'pendiente'").run(f.id);
    t.db.prepare('UPDATE facturas SET aviso_previo_en = NULL, aviso_vencida_en = NULL WHERE id = ?').run(f.id);
    tx.enviados.length = 0;
    const ctx = { db: t.db, config: t.config, correo };
    assert.equal(revisarVencimientos(ctx, '2026-01-10'), 0, 'faltan más de 3 días');
    assert.equal(revisarVencimientos(ctx, '2026-01-18'), 1);
    assert.equal(revisarVencimientos(ctx, '2026-01-19'), 0);
    assert.equal(revisarVencimientos(ctx, '2026-01-20'), 0, 'el mismo día aún no está vencida');
    assert.equal(revisarVencimientos(ctx, '2026-01-21'), 1);
    assert.equal(revisarVencimientos(ctx, '2026-01-25'), 0);
    await correo.esperar();
    assert.match(tx.enviados[0].subject, /vence pronto/);
    assert.match(tx.enviados[1].subject, /vencida/);
    // Cambiar el vencimiento reinicia los avisos.
    assert.equal((await admin.put(`/api/admin/facturas/${f.id}`, { fecha_vencimiento: '2026-02-10', notas: '' })).estado, 200);
    assert.equal(revisarVencimientos(ctx, '2026-02-08'), 1);
  });

  test('un cliente desactivado no recibe avisos', async () => {
    const r = await admin.post('/api/admin/clientes', { email: 'baja@ejemplo.com', nombre: 'Baja' });
    const id = r.datos.cliente.id;
    await admin.put(`/api/admin/clientes/${id}`, { email: 'baja@ejemplo.com', nombre: 'Baja', activo: false });
    await correo.esperar();
    tx.enviados.length = 0;
    await crearFactura(admin, id);
    await correo.esperar();
    assert.equal(tx.enviados.length, 0);
  });
});

describe('plantillas', () => {
  test('escapan el HTML de los datos del usuario', async () => {
    const { correoVerificacion } = await import('../server/plantillas-correo.js');
    const m = correoVerificacion({ nombre: '<script>x</script>', url: 'https://www.furbytes.xyz/portal/verificar.html#verificacion=abc', horas: 48 }, leerConfig({}));
    assert.ok(!m.html.includes('<script>x'));
    assert.ok(m.html.includes('&lt;script&gt;'));
    assert.ok(m.texto.includes('<script>x</script>'), 'el texto plano no se escapa');
  });
});

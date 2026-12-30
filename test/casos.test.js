// Portal de casos: cliente -> furbytes -> dev, con revisión, entrega, pagos a devs, tutores y correo @furbytes.xyz.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { montar, CLAVE } from './ayudantes.js';
import { crearCorreo, transporteMemoria } from '../server/correo.js';
import { leerConfig } from '../server/config.js';

const nacimiento = (años) => {
  const d = new Date();
  return `${d.getFullYear() - años}-01-01`;
};

const postulacion = (extra = {}) => ({
  nombre: 'Dev Uno', email: 'dev1@ejemplo.com', password: CLAVE, alias: 'devuno', fecha_nacimiento: nacimiento(25),
  habilidades: 'JavaScript, Node', acepta: true, ...extra,
});

describe('flujo completo de un caso', () => {
  let t, admin, cliente, dev, devId, casoId, otroCasoId;
  before(async () => {
    t = await montar();
    await t.crearUsuario({ email: 'dueno@ejemplo.com', rol: 'admin', nombre: 'Dueño' });
    await t.crearUsuario({ email: 'cliente@ejemplo.com', nombre: 'Cliente Uno' });
    await t.crearUsuario({ email: 'cliente2@ejemplo.com', nombre: 'Cliente Dos' });
    admin = t.nuevoCliente();
    await admin.login('dueno@ejemplo.com');
    cliente = t.nuevoCliente();
    await cliente.login('cliente@ejemplo.com');
  });
  after(() => t.cerrar());

  test('el cliente envía un caso y lo ve; otro cliente no', async () => {
    const r = await cliente.post('/api/cliente/casos', {
      titulo: 'Tienda online', descripcion: 'Necesito una tienda con carrito.', tipo: 'Web', presupuesto: '500 mil', enlaces: 'https://ejemplo.com',
    });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.caso.estado, 'recibido');
    casoId = r.datos.caso.id;
    assert.equal((await cliente.get('/api/cliente/casos')).datos.casos.length, 1);
    const otro = t.nuevoCliente();
    await otro.login('cliente2@ejemplo.com');
    assert.equal((await otro.get(`/api/cliente/casos/${casoId}`)).estado, 404);
    otroCasoId = (await otro.post('/api/cliente/casos', { titulo: 'Otro', descripcion: 'Otro caso' })).datos.caso.id;
  });

  test('valida el caso (título, enlaces)', async () => {
    assert.equal((await cliente.post('/api/cliente/casos', { titulo: '', descripcion: 'x' })).estado, 400);
    assert.equal((await cliente.post('/api/cliente/casos', { titulo: 'x', descripcion: 'x', enlaces: 'javascript:alert(1)' })).estado, 400);
  });

  test('un dev postula, queda pendiente y no ve casos hasta que lo aprueban', async () => {
    dev = t.nuevoCliente();
    const r = await dev.post('/api/postulacion', postulacion());
    assert.equal(r.estado, 201);
    assert.equal(r.datos.usuario.rol, 'dev');
    devId = r.datos.usuario.id;
    assert.equal((await dev.get('/api/dev/perfil')).datos.perfil.estado, 'postulando');
    assert.equal((await dev.get('/api/dev/casos')).estado, 403);
    assert.equal((await dev.get('/api/cliente/casos')).estado, 403);
    assert.equal((await dev.get('/api/admin/casos')).estado, 403);
  });

  test('postulación: alias y correo únicos, condiciones obligatorias', async () => {
    const otro = t.nuevoCliente();
    assert.equal((await otro.post('/api/postulacion', postulacion({ email: 'dev9@ejemplo.com' }))).estado, 409);
    assert.equal((await otro.post('/api/postulacion', postulacion({ alias: 'otro', email: 'cliente@ejemplo.com' }))).estado, 409);
    assert.equal((await otro.post('/api/postulacion', postulacion({ alias: 'otro2', email: 'dev8@ejemplo.com', acepta: false }))).estado, 400);
  });

  test('los menores de edad están bloqueados por defecto', async () => {
    const r = await t.nuevoCliente().post('/api/postulacion', postulacion({
      alias: 'peque', email: 'menor@ejemplo.com', fecha_nacimiento: nacimiento(16), tutor_email: 'mama@ejemplo.com',
    }));
    assert.equal(r.estado, 400);
    assert.match(r.datos.error, /mayores de 18/);
  });

  test('no se asigna un caso sin cotización aceptada', async () => {
    await admin.put(`/api/admin/devs/${devId}`, { estado: 'aprobado' });
    assert.equal((await admin.post(`/api/admin/casos/${casoId}/asignar`, { usuario_id: devId })).estado, 409);
  });

  test('cotizar -> el cliente acepta', async () => {
    const r = await admin.post(`/api/admin/casos/${casoId}/cotizar`, { precio: '500000', moneda: 'CLP', cotizacion: 'Tienda completa en 3 semanas.' });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.caso.estado, 'cotizado');
    const vista = (await cliente.get(`/api/cliente/casos/${casoId}`)).datos.caso;
    assert.equal(vista.precio, 50000000);
    assert.equal(vista.asignado_a, undefined);
    assert.equal((await cliente.post(`/api/cliente/casos/${casoId}/cotizacion`, { acepta: true })).datos.caso.estado, 'aceptado');
    assert.equal((await cliente.post(`/api/cliente/casos/${casoId}/cotizacion`, { acepta: true })).estado, 409);
  });

  test('asignar al dev calcula su pago con su porcentaje', async () => {
    const det = (await admin.get(`/api/admin/casos/${casoId}`)).datos;
    assert.ok(det.candidatos.some((c) => c.id === devId && c.disponible));
    const r = await admin.post(`/api/admin/casos/${casoId}/asignar`, { usuario_id: devId, instrucciones_dev: 'Usa Next.js' });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.caso.estado, 'en_desarrollo');
    assert.equal(r.datos.caso.pago_dev, 35000000); // 70 % de 500.000
  });

  test('el dev ve su caso sin datos del cliente, y no ve casos ajenos', async () => {
    const r = await dev.get(`/api/dev/casos/${casoId}`);
    assert.equal(r.estado, 200);
    assert.equal(r.datos.caso.instrucciones_dev, 'Usa Next.js');
    assert.equal(r.datos.caso.cliente_id, undefined);
    assert.ok(!JSON.stringify(r.datos).includes('cliente@ejemplo.com'));
    assert.equal((await dev.get(`/api/dev/casos/${otroCasoId}`)).estado, 404);
  });

  test('mensajes por canal: el cliente no ve los del dev y viceversa', async () => {
    await dev.post(`/api/dev/casos/${casoId}/mensajes`, { texto: 'Duda interna del dev' });
    await cliente.post(`/api/cliente/casos/${casoId}/mensajes`, { texto: 'Hola, ¿cómo va?' });
    await admin.post(`/api/admin/casos/${casoId}/mensajes`, { canal: 'cliente', texto: 'Va bien' });
    const mc = (await cliente.get(`/api/cliente/casos/${casoId}`)).datos.mensajes;
    assert.deepEqual(mc.map((m) => m.texto), ['Hola, ¿cómo va?', 'Va bien']);
    assert.equal(mc[1].autor, 'furbytes');
    const md = (await dev.get(`/api/dev/casos/${casoId}`)).datos.mensajes;
    assert.deepEqual(md.map((m) => m.texto), ['Duda interna del dev']);
  });

  test('entrega -> cambios -> nueva entrega -> aprobada', async () => {
    assert.equal((await admin.post(`/api/admin/casos/${casoId}/entregar`, { mensaje: 'Listo' })).estado, 409);
    let r = await dev.post(`/api/dev/casos/${casoId}/entregas`, { nota: 'Primera versión', enlace: 'https://github.com/x/tienda' });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.caso.estado, 'en_revision');
    assert.equal((await dev.post(`/api/dev/casos/${casoId}/entregas`, { nota: 'otra' })).estado, 409);
    const e1 = r.datos.entregas[0].id;
    assert.equal((await admin.post(`/api/admin/entregas/${e1}/revisar`, { aprobar: false, comentario: '' })).estado, 400);
    r = await admin.post(`/api/admin/entregas/${e1}/revisar`, { aprobar: false, comentario: 'Falta el carrito' });
    assert.equal(r.datos.caso.estado, 'en_desarrollo');
    r = await dev.post(`/api/dev/casos/${casoId}/entregas`, { nota: 'Con carrito' });
    const e2 = r.datos.entregas[0].id;
    r = await admin.post(`/api/admin/entregas/${e2}/revisar`, { aprobar: true });
    assert.equal(r.estado, 200);
    assert.equal((await admin.post(`/api/admin/entregas/${e2}/revisar`, { aprobar: true })).estado, 409);
  });

  test('entregar al cliente crea el borrador de factura y el pago pendiente del dev', async () => {
    const r = await admin.post(`/api/admin/casos/${casoId}/entregar`, { mensaje: 'Aquí está tu tienda.', crear_factura: true });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.caso.estado, 'entregado');
    const f = t.db.prepare('SELECT estado, total, cliente_id FROM facturas WHERE id = ?').get(r.datos.factura_id);
    assert.equal(f.estado, 'borrador');
    assert.equal(f.total, 50000000);
    const vista = (await cliente.get(`/api/cliente/casos/${casoId}`)).datos.caso;
    assert.equal(vista.mensaje_entrega, 'Aquí está tu tienda.');
    const g = (await dev.get('/api/dev/ganancias')).datos.pagos;
    assert.equal(g.length, 1);
    assert.equal(g[0].estado, 'pendiente');
    assert.equal(g[0].monto, 35000000);
  });

  test('marcar el pago al dev como pagado', async () => {
    const { pagos } = (await admin.get('/api/admin/pagos-dev?estado=pendiente')).datos;
    assert.equal(pagos.length, 1);
    assert.equal((await admin.post(`/api/admin/pagos-dev/${pagos[0].id}/pagar`, { referencia: 'Transf. 123' })).estado, 200);
    assert.equal((await admin.post(`/api/admin/pagos-dev/${pagos[0].id}/pagar`, {})).estado, 409);
    assert.equal((await dev.get('/api/dev/ganancias')).datos.pagos[0].estado, 'pagado');
  });

  test('el admin puede tomar un caso él mismo y entregarlo sin revisión', async () => {
    const id = (await cliente.post('/api/cliente/casos', { titulo: 'Landing', descripcion: 'Una landing' })).datos.caso.id;
    await admin.post(`/api/admin/casos/${id}/cotizar`, { precio: '100000', cotizacion: 'Landing simple' });
    await cliente.post(`/api/cliente/casos/${id}/cotizacion`, { acepta: true });
    const yo = (await admin.get(`/api/admin/casos/${id}`)).datos.candidatos.find((c) => c.tipo === 'admin');
    assert.equal((await admin.post(`/api/admin/casos/${id}/asignar`, { usuario_id: yo.id })).datos.caso.pago_dev, null);
    assert.equal((await admin.post(`/api/admin/casos/${id}/entregar`, { mensaje: 'Lista' })).datos.caso.estado, 'entregado');
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM pagos_dev WHERE caso_id = ?').get(id).n, 0);
  });

  test('el cliente rechaza una cotización o retira un caso', async () => {
    const id = (await cliente.post('/api/cliente/casos', { titulo: 'App', descripcion: 'Una app' })).datos.caso.id;
    await admin.post(`/api/admin/casos/${id}/cotizar`, { precio: '9000000', cotizacion: 'Cara' });
    assert.equal((await cliente.post(`/api/cliente/casos/${id}/cotizacion`, { acepta: false })).datos.caso.estado, 'cancelado');
    const id2 = (await cliente.post('/api/cliente/casos', { titulo: 'Bot', descripcion: 'Un bot' })).datos.caso.id;
    assert.equal((await cliente.post(`/api/cliente/casos/${id2}/cancelar`, {})).datos.caso.estado, 'cancelado');
  });

  test('límite de casos activos del dev', async () => {
    await admin.put(`/api/admin/devs/${devId}`, { max_casos: 0 });
    const id = (await cliente.post('/api/cliente/casos', { titulo: 'Extra', descripcion: 'x' })).datos.caso.id;
    await admin.post(`/api/admin/casos/${id}/cotizar`, { precio: '1000', cotizacion: 'x' });
    await cliente.post(`/api/cliente/casos/${id}/cotizacion`, { acepta: true });
    const r = await admin.post(`/api/admin/casos/${id}/asignar`, { usuario_id: devId });
    assert.equal(r.estado, 409);
    assert.match(r.datos.error, /límite/);
  });

  test('correo @furbytes.xyz: el dev lo pide y solo un admin lo activa', async () => {
    assert.equal((await dev.post('/api/dev/correo', { alias: 'admin' })).estado, 400);
    assert.equal((await dev.post('/api/dev/correo', { alias: 'Con Espacio' })).estado, 400);
    let r = await dev.post('/api/dev/correo', { alias: 'devuno' });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.perfil.correo_estado, 'solicitado');
    assert.equal(r.datos.perfil.correo_furbytes, 'devuno@furbytes.xyz');
    assert.equal((await dev.put(`/api/admin/devs/${devId}/correo`, { estado: 'activo' })).estado, 403);
    r = await admin.put(`/api/admin/devs/${devId}/correo`, { alias: 'devuno', estado: 'activo' });
    assert.equal(r.datos.dev.correo_estado, 'activo');
    assert.equal((await dev.post('/api/dev/correo', { alias: 'otro' })).estado, 409);
  });

  test('el registro de actividad guarda lo que pasó', async () => {
    const { actividad } = (await admin.get('/api/admin/actividad')).datos;
    const acciones = actividad.map((a) => a.accion);
    for (const a of ['caso_creado', 'caso_cotizado', 'cotizacion_aceptada', 'caso_asignado', 'entrega_enviada', 'entrega_aprobada', 'caso_entregado', 'pago_dev', 'correo_dev']) {
      assert.ok(acciones.includes(a), `falta ${a}`);
    }
  });
});

describe('devs menores de edad con tutor (habilitado)', () => {
  let t, admin, cliente, tx, correo, devId, casoId;
  before(async () => {
    tx = transporteMemoria();
    correo = crearCorreo(leerConfig({ PUBLIC_URL: 'https://www.furbytes.xyz' }), { transporte: tx });
    t = await montar({ MENORES_HABILITADOS: '1', REGISTRO_MAX_IP: '100' }, { correo });
    await t.crearUsuario({ email: 'dueno@ejemplo.com', rol: 'admin' });
    await t.crearUsuario({ email: 'cliente@ejemplo.com' });
    admin = t.nuevoCliente();
    await admin.login('dueno@ejemplo.com');
    cliente = t.nuevoCliente();
    await cliente.login('cliente@ejemplo.com');
  });
  after(() => t.cerrar());

  test('bajo la edad mínima no puede postular', async () => {
    const r = await t.nuevoCliente().post('/api/postulacion', postulacion({ email: 'nino@ejemplo.com', alias: 'nino', fecha_nacimiento: nacimiento(12), tutor_email: 'p@ejemplo.com' }));
    assert.equal(r.estado, 400);
  });

  test('un menor necesita el correo del tutor; se crea la cuenta del tutor y se le invita', async () => {
    const base = postulacion({ email: 'menor@ejemplo.com', alias: 'menor', fecha_nacimiento: nacimiento(16) });
    assert.equal((await t.nuevoCliente().post('/api/postulacion', base)).estado, 400);
    const r = await t.nuevoCliente().post('/api/postulacion', { ...base, tutor_email: 'mama@ejemplo.com' });
    assert.equal(r.estado, 201);
    assert.equal(r.datos.menor, true);
    await correo.esperar();
    const invitacion = tx.enviados.find((m) => m.to === 'mama@ejemplo.com');
    assert.ok(invitacion, 'el tutor recibe un correo');
    const tutor = t.db.prepare("SELECT id, rol FROM usuarios WHERE email = 'mama@ejemplo.com'").get();
    assert.equal(tutor.rol, 'tutor');
    devId = t.db.prepare("SELECT id FROM usuarios WHERE email = 'menor@ejemplo.com'").get().id;
    t.db.prepare('UPDATE usuarios SET verificado = 1 WHERE id = ?').run(devId);
    assert.equal(t.db.prepare('SELECT max_casos FROM devs WHERE usuario_id = ?').get(devId).max_casos, 1);
  });

  test('sin autorización del tutor no se le puede asignar un caso', async () => {
    await admin.put(`/api/admin/devs/${devId}`, { estado: 'aprobado' });
    casoId = (await cliente.post('/api/cliente/casos', { titulo: 'Web', descripcion: 'x' })).datos.caso.id;
    await admin.post(`/api/admin/casos/${casoId}/cotizar`, { precio: '100000', cotizacion: 'x' });
    await cliente.post(`/api/cliente/casos/${casoId}/cotizacion`, { acepta: true });
    const r = await admin.post(`/api/admin/casos/${casoId}/asignar`, { usuario_id: devId });
    assert.equal(r.estado, 409);
    assert.match(r.datos.error, /tutor/);
  });

  test('el tutor autoriza desde su portal y ya se puede asignar; ve los casos y puede retirar la autorización', async () => {
    const tutorId = t.db.prepare("SELECT id FROM usuarios WHERE email = 'mama@ejemplo.com'").get().id;
    const { hashClave } = await import('../server/seguridad.js');
    t.db.prepare('UPDATE usuarios SET clave_hash = ?, verificado = 1 WHERE id = ?').run(await hashClave(CLAVE), tutorId);
    const tutor = t.nuevoCliente();
    assert.equal((await tutor.login('mama@ejemplo.com')).estado, 200);
    let r = await tutor.get('/api/tutor/resumen');
    assert.equal(r.datos.devs.length, 1);
    assert.equal(r.datos.devs[0].consentimiento_en, null);
    r = await tutor.post(`/api/tutor/devs/${devId}/consentimiento`, { acepta: true });
    assert.ok(r.datos.devs[0].consentimiento_en);
    assert.equal((await admin.post(`/api/admin/casos/${casoId}/asignar`, { usuario_id: devId })).estado, 200);
    assert.equal((await tutor.get('/api/tutor/resumen')).datos.devs[0].casos.length, 1);
    // Otro tutor (o un cliente) no puede tocar a este dev.
    assert.equal((await cliente.post(`/api/tutor/devs/${devId}/consentimiento`, { acepta: false })).estado, 403);
    r = await tutor.post(`/api/tutor/devs/${devId}/consentimiento`, { acepta: false });
    assert.equal(r.datos.devs[0].consentimiento_en, null);
    const cand = (await admin.get(`/api/admin/casos/${casoId}`)).datos.candidatos.find((c) => c.id === devId);
    assert.equal(cand.disponible, false);
  });
});

// Cálculo de estados, totales e importes de facturas.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  estadoEfectivo, calcularTotales, redondearImporte, formatearNumero, presentarFactura, sumarPorMoneda, hoyISO,
} from '../server/facturas.js';
import { importe, cantidad, fecha } from '../server/validar.js';
import { montar, crearFactura } from './ayudantes.js';

describe('estado efectivo', () => {
  const f = (estado, vence) => ({ estado, fecha_vencimiento: vence });
  test('pendiente con vencimiento pasado => vencida', () => {
    assert.equal(estadoEfectivo(f('pendiente', '2026-05-09'), '2026-05-10'), 'vencida');
  });
  test('el mismo día del vencimiento sigue pendiente', () => {
    assert.equal(estadoEfectivo(f('pendiente', '2026-05-10'), '2026-05-10'), 'pendiente');
  });
  test('pagada, anulada y borrador no se vuelven vencidas', () => {
    for (const e of ['pagada', 'anulada', 'borrador']) assert.equal(estadoEfectivo(f(e, '2000-01-01'), '2026-05-10'), e);
  });
  test('presentarFactura: saldo solo en pendientes', () => {
    const base = { numero: 7, total: 10000, pagado: 2500, fecha_vencimiento: '2026-01-01' };
    const p = presentarFactura({ ...base, estado: 'pendiente' }, '2026-02-01');
    assert.equal(p.estado, 'vencida');
    assert.equal(p.estado_guardado, 'pendiente');
    assert.equal(p.saldo, 7500);
    assert.equal(p.numero_texto, 'F-000007');
    assert.equal(presentarFactura({ ...base, estado: 'anulada' }, '2026-02-01').saldo, 0);
  });
});

describe('totales e importes', () => {
  test('CLP redondea a pesos enteros; USD a centavos', () => {
    assert.equal(redondearImporte(1499850, 'CLP'), 1499900);
    assert.equal(redondearImporte(1234.4, 'USD'), 1234);
  });
  test('calcularTotales suma las líneas redondeadas', () => {
    const r = calcularTotales([
      { cantidad: 1.5, precio_unitario: 999900 }, // 1,5 × $9.999 = $14.998,5 -> $14.999
      { cantidad: 2, precio_unitario: 100000 },
    ], 'CLP');
    assert.deepEqual(r.lineas.map((l) => l.importe), [1499900, 200000]);
    assert.equal(r.total, 1699900);
  });
  test('importe(): formatos aceptados y rechazados', () => {
    assert.equal(importe('15000', 'x', 'CLP'), 1500000);
    assert.equal(importe(15000, 'x', 'CLP'), 1500000);
    assert.equal(importe('19,99', 'x', 'USD'), 1999);
    assert.equal(importe('19.9', 'x', 'USD'), 1990);
    assert.equal(importe('100,00', 'x', 'CLP'), 10000);
    for (const malo of ['15.000', '-5', '1e5', '', 'abc', '1,234', null, {}]) {
      assert.throws(() => importe(malo, 'x', 'USD'), undefined, String(malo));
    }
    assert.throws(() => importe('10,5', 'x', 'CLP'));
    assert.throws(() => importe('0', 'x', 'CLP', { positivo: true }));
  });
  test('cantidad() y fecha()', () => {
    assert.equal(cantidad('2,5', 'c'), 2.5);
    assert.throws(() => cantidad('0', 'c'));
    assert.equal(fecha('2028-02-29', 'f'), '2028-02-29');
    assert.throws(() => fecha('2027-02-29', 'f'));
    assert.equal(fecha('', 'f'), null);
  });
  test('formatearNumero y sumarPorMoneda', () => {
    assert.equal(formatearNumero(null), 'Borrador');
    assert.equal(formatearNumero(42), 'F-000042');
    assert.deepEqual(sumarPorMoneda([
      { moneda: 'USD', saldo: 100 }, { moneda: 'CLP', saldo: 5 }, { moneda: 'USD', saldo: 1 }, { moneda: 'EUR', saldo: 0 },
    ], 'saldo'), [{ moneda: 'CLP', importe: 5 }, { moneda: 'USD', importe: 101 }]);
  });
  test('hoyISO usa la zona horaria indicada', () => {
    const instante = new Date('2026-03-01T02:00:00Z'); // 1 de marzo en UTC, aún 28 de febrero en Santiago
    assert.equal(hoyISO('UTC', instante), '2026-03-01');
    assert.equal(hoyISO('America/Santiago', instante), '2026-02-28');
  });
});

describe('estado vencida a través de la API', () => {
  let t;
  before(async () => {
    t = await montar();
    await t.crearUsuario({ email: 'admin@ejemplo.com', rol: 'admin' });
  });
  after(() => t.cerrar());

  test('una factura pendiente con vencimiento pasado aparece como vencida para el cliente y el admin', async () => {
    const id = await t.crearUsuario({ email: 'moroso@ejemplo.com' });
    const admin = t.nuevoCliente();
    await admin.login('admin@ejemplo.com');
    const f = await crearFactura(admin, id, { emision: '2020-01-01', vence: '2020-01-15' });
    assert.equal(f.estado, 'vencida');
    assert.equal(t.db.prepare('SELECT estado FROM facturas WHERE id = ?').get(f.id).estado, 'pendiente', 'en la base de datos sigue pendiente');
    const filtro = await admin.get('/api/admin/facturas?estado=vencida');
    assert.deepEqual(filtro.datos.facturas.map((x) => x.id), [f.id]);
    const resumen = await admin.get('/api/admin/resumen');
    assert.equal(resumen.datos.facturas_vencidas.length, 1);
    const cliente = t.nuevoCliente();
    await cliente.login('moroso@ejemplo.com');
    assert.equal((await cliente.get(`/api/cliente/facturas/${f.id}`)).datos.factura.estado, 'vencida');
  });
});

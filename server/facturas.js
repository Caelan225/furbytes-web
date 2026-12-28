// Reglas de negocio puras de facturas (sin base de datos): fáciles de probar.

// Decimales por moneda. Los importes se guardan siempre en centésimas.
export const MONEDAS = Object.freeze({ CLP: 0, USD: 2, EUR: 2 });
export const ESTADOS_FACTURA = ['borrador', 'pendiente', 'pagada', 'anulada'];
export const PERIODICIDADES = ['unico', 'mensual', 'anual'];
export const ESTADOS_SERVICIO = ['activo', 'pausado', 'cancelado'];
export const METODOS_PAGO = ['transferencia', 'efectivo', 'tarjeta', 'webpay', 'mercadopago', 'flow', 'paypal', 'otro'];

// Fecha de hoy (AAAA-MM-DD) en la zona horaria indicada.
export function hoyISO(zona = 'America/Santiago', ahora = new Date()) {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(ahora);
  const v = (tipo) => partes.find((p) => p.type === tipo).value;
  return `${v('year')}-${v('month')}-${v('day')}`;
}

// Estado que se muestra: una factura pendiente cuyo vencimiento ya pasó es "vencida".
// Vence al terminar el día del vencimiento (el mismo día sigue pendiente).
export function estadoEfectivo(factura, hoy) {
  if (factura.estado === 'pendiente' && factura.fecha_vencimiento < hoy) return 'vencida';
  return factura.estado;
}

// Redondea un importe en centésimas a la precisión de la moneda (CLP: pesos enteros).
export function redondearImporte(centimos, moneda) {
  const paso = 10 ** (2 - (MONEDAS[moneda] ?? 2));
  return Math.round(centimos / paso) * paso;
}

export function calcularTotales(lineas, moneda) {
  let total = 0;
  const resultado = lineas.map((l) => {
    const importe = redondearImporte(l.cantidad * l.precio_unitario, moneda);
    total += importe;
    return { ...l, importe };
  });
  return { lineas: resultado, total };
}

export function formatearNumero(numero) {
  return numero == null ? 'Borrador' : `F-${String(numero).padStart(6, '0')}`;
}

export function saldoDe(factura) {
  return factura.estado === 'pendiente' ? Math.max(0, factura.total - factura.pagado) : 0;
}

// Añade a una fila de factura (con "pagado") los campos calculados.
export function presentarFactura(f, hoy) {
  return {
    ...f,
    numero_texto: formatearNumero(f.numero),
    estado_guardado: f.estado,
    estado: estadoEfectivo(f, hoy),
    saldo: saldoDe(f),
  };
}

// Suma un campo agrupando por moneda: [{ moneda, importe }].
export function sumarPorMoneda(lista, campo) {
  const mapa = new Map();
  for (const x of lista) mapa.set(x.moneda, (mapa.get(x.moneda) || 0) + (x[campo] || 0));
  return [...mapa].filter(([, v]) => v !== 0).map(([moneda, importe]) => ({ moneda, importe }))
    .sort((a, b) => a.moneda.localeCompare(b.moneda));
}

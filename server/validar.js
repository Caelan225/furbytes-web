// Validación de entradas en el servidor. Cada función devuelve el valor limpio o lanza ErrorHttp(400).
import { MONEDAS } from './facturas.js';

export class ErrorHttp extends Error {
  constructor(estado, mensaje) {
    super(mensaje);
    this.estado = estado;
  }
}

const falla = (mensaje) => new ErrorHttp(400, mensaje);
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function texto(v, campo, { max = 200, requerido = false, multilinea = false } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw falla(`${campo}: debe ser texto.`);
  v = v.trim();
  if (requerido && !v) throw falla(`${campo}: es obligatorio.`);
  if (v.length > max) throw falla(`${campo}: máximo ${max} caracteres.`);
  if (CONTROL.test(v) || (!multilinea && /[\r\n\t]/.test(v))) throw falla(`${campo}: contiene caracteres no permitidos.`);
  return v;
}

export function email(v, campo = 'Correo') {
  const s = texto(v, campo, { max: 254, requerido: true }).toLowerCase();
  if (!/^[^\s@<>()",;:\\]+@[^\s@<>()",;:\\]+\.[^\s@<>()",;:\\]{2,}$/.test(s)) throw falla(`${campo}: no es un correo válido.`);
  return s;
}

export function id(v, campo = 'Identificador') {
  const s = typeof v === 'number' ? String(v) : v;
  if (typeof s !== 'string' || !/^[1-9]\d{0,14}$/.test(s)) throw falla(`${campo}: no es válido.`);
  return Number(s);
}

export function fecha(v, campo, { requerido = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (requerido) throw falla(`${campo}: es obligatoria.`);
    return null;
  }
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw falla(`${campo}: usa el formato AAAA-MM-DD.`);
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw falla(`${campo}: fecha no válida.`);
  return v;
}

export function opcion(v, campo, opciones) {
  if (typeof v !== 'string' || !opciones.includes(v)) throw falla(`${campo}: valor no válido.`);
  return v;
}

export function booleano(v, campo) {
  if (typeof v !== 'boolean') throw falla(`${campo}: debe ser verdadero o falso.`);
  return v;
}

export function moneda(v) {
  return opcion(v ?? 'CLP', 'Moneda', Object.keys(MONEDAS));
}

// Importe escrito como "15000", "15000,50" o "15000.50" -> centésimas (entero).
// Sin separador de miles para evitar ambigüedades ("15.000" se rechaza).
export function importe(v, campo, mon = 'CLP', { positivo = false } = {}) {
  if (typeof v === 'number') v = String(v);
  if (typeof v !== 'string' || !v.trim()) throw falla(`${campo}: introduce un importe.`);
  const m = /^(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(v.trim());
  if (!m) throw falla(`${campo}: formato no válido (ej.: 15000 o 15000,50, sin puntos de miles).`);
  if (m[2] && MONEDAS[mon] === 0 && /[1-9]/.test(m[2])) throw falla(`${campo}: ${mon} no admite decimales.`);
  const centimos = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
  if (positivo && centimos <= 0) throw falla(`${campo}: debe ser mayor que 0.`);
  return centimos;
}

export function cantidad(v, campo) {
  const s = typeof v === 'number' ? String(v) : v;
  const m = typeof s === 'string' ? /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(s.trim()) : null;
  if (!m) throw falla(`${campo}: número no válido (hasta 2 decimales).`);
  const n = Number(`${m[1]}.${m[2] || '0'}`);
  if (n <= 0) throw falla(`${campo}: debe ser mayor que 0.`);
  return n;
}

export function claveNueva(v) {
  if (typeof v !== 'string' || v.length < 10) throw falla('La contraseña debe tener al menos 10 caracteres.');
  if (v.length > 200) throw falla('La contraseña es demasiado larga (máximo 200 caracteres).');
  return v;
}

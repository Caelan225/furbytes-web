// Utilidades compartidas del portal: llamadas a la API, sesión, formato y DOM.
// Regla: nunca se usa innerHTML; todo texto entra en el DOM como textContent.

let csrf = null;

export class ErrorApi extends Error {
  constructor(estado, mensaje) {
    super(mensaje);
    this.estado = estado;
  }
}

export async function api(metodo, ruta, cuerpo) {
  const opciones = { method: metodo, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (metodo !== 'GET') {
    opciones.headers['Content-Type'] = 'application/json';
    if (csrf) opciones.headers['X-CSRF-Token'] = csrf;
    opciones.body = JSON.stringify(cuerpo ?? {});
  }
  let res;
  try {
    res = await fetch(ruta, opciones);
  } catch {
    throw new ErrorApi(0, 'No se pudo conectar con el servidor.');
  }
  let datos = null;
  try {
    datos = await res.json();
  } catch {
    datos = null;
  }
  if (!res.ok) throw new ErrorApi(res.status, datos?.error || `Error ${res.status}`);
  if (datos && typeof datos.csrf === 'string') csrf = datos.csrf;
  return datos;
}

export async function cargarSesion() {
  const d = await api('GET', '/api/sesion');
  if (d.usuario) d.usuario.ver_como = d.ver_como ?? null;
  return d.usuario;
}

const PORTALES = [
  ['admin', 'Panel de admin', '/portal/admin/'],
  ['cliente', 'Portal de cliente', '/portal/panel.html'],
  ['dev', 'Portal de dev', '/portal/dev/'],
  ['tutor', 'Portal de tutor', '/portal/tutor/'],
];

// Aviso fijo mientras un admin está viendo otra cuenta, con el modo y la salida.
function avisoVerComo(usuario) {
  const v = usuario.ver_como;
  const msg = el('span', { class: 'ver-como-msg' });
  const pintar = () => msg.replaceChildren(
    'Estás viendo la cuenta de ', el('strong', {}, usuario.nombre || usuario.email), ' como ', v.admin, ' · ',
    el('strong', {}, v.escritura ? 'lectura y escritura' : 'solo lectura'));
  pintar();
  const modo = el('button', { class: 'btn ghost sm', type: 'button' }, v.escritura ? 'Pasar a solo lectura' : 'Permitir escritura');
  modo.addEventListener('click', async () => {
    if (!v.escritura && !confirm(`¿Permitir cambios? Todo lo que hagas quedará hecho a nombre de ${usuario.email} (y registrado en Actividad).`)) return;
    try {
      await api('PUT', '/api/ver-como/modo', { escritura: !v.escritura });
      location.reload();
    } catch (e) { alert(e.message); }
  });
  const salir = el('button', { class: 'btn primary sm', type: 'button' }, 'Volver a mi cuenta');
  salir.addEventListener('click', async () => {
    try {
      const r = await api('POST', '/api/ver-como/salir', {});
      location.href = r.destino;
    } catch (e) { alert(e.message); }
  });
  document.body.classList.add('con-ver-como');
  document.body.prepend(el('div', { class: `ver-como ${v.escritura ? 'escritura' : ''}`, role: 'status' }, msg, el('span', { class: 'acciones' }, modo, salir)));
}

// Si la cuenta tiene más de un rol, enlaces a sus otros portales en el menú lateral.
function menuPortales(usuario) {
  const roles = usuario.roles ?? [usuario.rol];
  const side = document.querySelector('.sidebar');
  if (roles.length < 2 || !side) return;
  const actual = location.pathname;
  const enlaces = PORTALES.filter(([r]) => roles.includes(r))
    .map(([, texto, url]) => el('a', { href: url, class: actual === url || (url.endsWith('/') && actual.startsWith(url)) ? 'active' : '' }, texto));
  const pie = side.querySelector('.side-foot');
  const bloque = [el('div', { class: 'side-label' }, 'mis portales'), el('nav', {}, enlaces)];
  if (pie) pie.before(...bloque); else side.append(...bloque);
}

// Comprueba la sesión y el rol; si no encaja, redirige a donde corresponde.
export async function exigirSesion(rol) {
  const usuario = await cargarSesion();
  if (!usuario) {
    location.replace('/portal/');
    throw new ErrorApi(401, 'Sin sesión');
  }
  if (rol && !(usuario.roles ?? [usuario.rol]).includes(rol)) {
    location.replace(inicioPorRol(usuario.rol));
    throw new ErrorApi(403, 'Rol distinto');
  }
  if (usuario.ver_como) avisoVerComo(usuario);
  else menuPortales(usuario);
  return usuario;
}

export async function cerrarSesion() {
  try {
    await api('POST', '/api/logout');
  } finally {
    location.href = '/portal/';
  }
}

// ---------------------------------------------------------------- DOM
export function el(etiqueta, atributos = {}, ...hijos) {
  const nodo = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(atributos || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') nodo.className = v;
    else if (k === 'value') nodo.value = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled') nodo[k] = Boolean(v);
    else if (k.startsWith('on') && typeof v === 'function') nodo.addEventListener(k.slice(2), v);
    else nodo.setAttribute(k, v === true ? '' : String(v));
  }
  for (const h of hijos.flat(Infinity)) {
    if (h === null || h === undefined || h === false) continue;
    nodo.append(h instanceof Node ? h : document.createTextNode(String(h)));
  }
  return nodo;
}

let contadorId = 0;
export function nuevoId(prefijo = 'c') {
  contadorId += 1;
  return `${prefijo}-${contadorId}`;
}

// Campo de formulario con la clase .field del sitio.
export function campo(etiqueta, control, { full = false, ayuda = null } = {}) {
  if (!control.id) control.id = nuevoId('f');
  return el('div', { class: full ? 'field full' : 'field' },
    el('label', { for: control.id }, etiqueta), control, ayuda ? el('div', { class: 'hint' }, ayuda) : null);
}

export function selector(nombre, opciones, actual) {
  return el('select', { name: nombre },
    opciones.map(([valor, textoOpcion]) => el('option', { value: valor, selected: String(valor) === String(actual ?? '') }, textoOpcion)));
}

export function leerFormulario(form) {
  const datos = {};
  for (const [k, v] of new FormData(form)) datos[k] = typeof v === 'string' ? v : '';
  return datos;
}

export function mensaje(nodo, textoMensaje, tipo = 'err') {
  nodo.className = `msg ${tipo}`;
  nodo.textContent = textoMensaje || '';
}

export function tabla(columnas, filas, textoVacio = 'Sin datos todavía.') {
  if (!filas.length) return el('p', { class: 'vacio' }, textoVacio);
  return el('div', { class: 'tabla-wrap' },
    el('table', { class: 'tabla' },
      el('thead', {}, el('tr', {}, columnas.map((c) => el('th', { class: c.clase || null }, c.titulo)))),
      el('tbody', {}, filas.map((fila) => el('tr', {}, fila.map((celda, i) => el('td', { class: columnas[i].clase || null }, celda)))))));
}

export function cabecera(titulo, ...extra) {
  return el('div', { class: 'page-head' }, el('h1', {}, titulo), extra.length ? el('div', { class: 'acciones' }, extra) : null);
}

export function tarjeta(etiqueta, valor, { tono = null, detalle = null } = {}) {
  return el('div', { class: 'stat' },
    el('div', { class: 'lab' }, etiqueta),
    el('div', { class: tono ? `val ${tono}` : 'val' }, valor),
    detalle ? el('div', { class: 'det' }, detalle) : null);
}

export function panel(titulo, ...contenido) {
  return el('section', { class: 'panel' }, titulo ? el('h2', {}, titulo) : null, contenido);
}

// ---------------------------------------------------------------- formato
const DECIMALES = { CLP: 0, USD: 2, EUR: 2 };

export function dinero(centimos, moneda = 'CLP') {
  const d = DECIMALES[moneda] ?? 2;
  try {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: moneda, minimumFractionDigits: d, maximumFractionDigits: d })
      .format((centimos || 0) / 100);
  } catch {
    return `${((centimos || 0) / 100).toFixed(d)} ${moneda}`;
  }
}

// [{ moneda, importe }] -> "$ 10.000 · US$ 20,00" (o "—" si está vacío)
export function importes(lista) {
  if (!lista || !lista.length) return dinero(0, 'CLP');
  return lista.map((x) => dinero(x.importe, x.moneda)).join(' · ');
}

// Centésimas -> texto editable ("15000" o "15000.50").
export function aTextoImporte(centimos, moneda = 'CLP') {
  return ((centimos || 0) / 100).toFixed(DECIMALES[moneda] ?? 2);
}

// Texto -> centésimas (o null si no es válido). Misma regla que el servidor.
export function aCentimos(textoImporte, moneda = 'CLP') {
  const m = /^(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(String(textoImporte ?? '').trim());
  if (!m) return null;
  if (m[2] && DECIMALES[moneda] === 0 && /[1-9]/.test(m[2])) return null;
  return Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
}

export function fecha(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '—';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}-${m}-${a}`;
}

export function hoyLocal(diasMas = 0) {
  const d = new Date();
  d.setDate(d.getDate() + diasMas);
  const dos = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

const ESTADOS = {
  activo: 'activo', pausado: 'pausado', cancelado: 'cancelado',
  borrador: 'borrador', pendiente: 'pendiente', pagada: 'pagada', vencida: 'vencida', anulada: 'anulada',
  // casos
  recibido: 'recibido', evaluacion: 'en evaluación', cotizado: 'cotizado', aceptado: 'aceptado', en_desarrollo: 'en desarrollo',
  en_revision: 'en revisión', entregado: 'entregado', cerrado: 'cerrado', rechazado: 'rechazado',
  // devs, entregas, pagos y correo
  postulando: 'postulando', aprobado: 'aprobado', suspendido: 'suspendido', aprobada: 'aprobada', cambios: 'cambios pedidos',
  pagado: 'pagado', sin_solicitar: 'sin solicitar', solicitado: 'solicitado', desactivado: 'desactivado',
};

// Página de inicio de cada rol.
export function inicioPorRol(rol) {
  return { admin: '/portal/admin/', dev: '/portal/dev/', tutor: '/portal/tutor/' }[rol] || '/portal/panel.html';
}
export function etiqueta(estado) {
  const conocido = Object.hasOwn(ESTADOS, estado);
  return el('span', { class: conocido ? `badge ${estado}` : 'badge' }, conocido ? ESTADOS[estado] : String(estado));
}

export const PERIODICIDAD = { unico: 'Pago único', mensual: 'Mensual', anual: 'Anual' };
export const METODOS = {
  transferencia: 'Transferencia', efectivo: 'Efectivo', tarjeta: 'Tarjeta', webpay: 'Webpay',
  mercadopago: 'Mercado Pago', flow: 'Flow', paypal: 'PayPal', otro: 'Otro',
};

export function enlaceFactura(f) {
  return el('a', { href: `/portal/factura.html?id=${encodeURIComponent(f.id)}` }, f.numero_texto);
}

// Muestra un error en la vista; si la sesión caducó, vuelve al login.
export function errorEnVista(vista, e) {
  if (e instanceof ErrorApi && e.estado === 401) {
    location.replace('/portal/');
    return;
  }
  vista.replaceChildren(el('div', { class: 'msg err' }, e.message || 'Error inesperado.'));
}

// Marca como activo el enlace de la barra lateral que coincide con la vista actual.
export function marcarNav(nombre) {
  for (const a of document.querySelectorAll('.sidebar nav a[data-vista]')) {
    a.classList.toggle('active', a.dataset.vista === nombre);
  }
}

export function activarCerrarSesion(usuario) {
  const info = document.getElementById('side-user');
  if (info) info.textContent = usuario.email;
  const boton = document.getElementById('cerrar-sesion');
  if (boton) boton.addEventListener('click', () => cerrarSesion());
}

// Formulario de cambio de contraseña (clientes y admins).
export function formularioClave() {
  const msg = el('div', { class: 'msg izq' });
  const form = el('form', { novalidate: true },
    el('div', { class: 'form-grid' },
      campo('contraseña actual', el('input', { name: 'actual', type: 'password', autocomplete: 'current-password', required: true }), { full: true }),
      campo('nueva contraseña', el('input', { name: 'nueva', type: 'password', autocomplete: 'new-password', minlength: 10, required: true }), { ayuda: 'Mínimo 10 caracteres.' }),
      campo('repite la nueva', el('input', { name: 'nueva2', type: 'password', autocomplete: 'new-password', minlength: 10, required: true }))),
    msg,
    el('button', { class: 'btn primary', type: 'submit' }, 'Cambiar contraseña'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = leerFormulario(form);
    if (d.nueva !== d.nueva2) return mensaje(msg, 'Las contraseñas nuevas no coinciden.');
    try {
      await api('POST', '/api/cuenta/clave', { actual: d.actual, nueva: d.nueva });
      form.reset();
      mensaje(msg, 'Contraseña cambiada. Se han cerrado tus otras sesiones.', 'ok');
    } catch (error) {
      mensaje(msg, error.message);
    }
  });
  return form;
}

// ---------------------------------------------------------------- portal de casos
const PASOS_CASO = [['recibido', 'Recibido'], ['cotizado', 'Cotizado'], ['aceptado', 'Aceptado'], ['en_desarrollo', 'En desarrollo'],
  ['en_revision', 'En revisión'], ['entregado', 'Entregado']];
const ORDEN_CASO = { recibido: 0, evaluacion: 0, cotizado: 1, aceptado: 2, en_desarrollo: 3, en_revision: 4, entregado: 5, cerrado: 5 };

// Línea de etapas de un caso (los estados finales sin entrega se muestran solo como etiqueta).
export function pasosCaso(estado) {
  if (!Object.hasOwn(ORDEN_CASO, estado)) return el('p', {}, etiqueta(estado));
  const actual = ORDEN_CASO[estado];
  return el('ol', { class: 'pasos' }, PASOS_CASO.map(([, texto], i) => el('li', { class: i < actual ? 'hecho' : i === actual ? 'actual' : null }, texto)));
}

export function fechaHora(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' });
}

// Hilo de mensajes con formulario para escribir. enviar(texto) devuelve la lista nueva de mensajes.
export function hiloMensajes(mensajes, { esMio, enviar, vacio = 'Todavía no hay mensajes.', placeholder = 'Escribe un mensaje…' }) {
  const lista = el('div', { class: 'hilo' });
  const pintar = (ms) => {
    lista.replaceChildren(...(ms.length ? ms.map((m) => el('div', { class: esMio(m) ? 'msj mio' : 'msj' },
      el('div', { class: 'quien' }, `${m.autor || '—'} · ${fechaHora(m.creado_en)}`), el('p', {}, m.texto))) : [el('p', { class: 'vacio' }, vacio)]));
    lista.scrollTop = lista.scrollHeight;
  };
  pintar(mensajes);
  const msg = el('div', { class: 'msg izq' });
  const area = el('textarea', { name: 'texto', maxlength: 3000, placeholder, rows: 3 });
  const form = el('form', { novalidate: true }, campo('mensaje', area, { full: true }), msg,
    el('div', { class: 'acciones' }, el('button', { class: 'btn primary sm', type: 'submit' }, 'Enviar')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!area.value.trim()) return mensaje(msg, 'Escribe un mensaje.');
    try {
      pintar(await enviar(area.value));
      area.value = '';
      mensaje(msg, '');
    } catch (error) {
      mensaje(msg, error.message);
    }
  });
  return el('div', {}, lista, form);
}

// Lista de enlaces (uno por línea) como <a> seguros.
export function listaEnlaces(texto) {
  const lineas = String(texto || '').split('\n').filter(Boolean);
  if (!lineas.length) return '—';
  return el('div', {}, lineas.map((u) => el('div', {}, el('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, u))));
}

// Fecha local (dd-mm-aaaa) de una marca de tiempo guardada en UTC.
export function diaLocal(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return fecha(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`;
}

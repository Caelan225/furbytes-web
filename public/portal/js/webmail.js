// Webmail @furbytes.xyz, compartido por el portal de dev y el panel de admin.
// Rutas: #correo[?carpeta=…&q=…], #correo/<id>, #correo/nuevo[?responder=<id>|reenviar=<id>]
import { api, el, campo, mensaje, cabecera, panel, fechaHora } from './comun.js?v=12';

const CARPETAS = [['entrada', 'Recibidos'], ['enviados', 'Enviados'], ['papelera', 'Papelera']];
const MAX_ADJUNTOS = 10 * 1024 * 1024;

const ir = (hash) => { location.hash = hash; };
const boton = (texto, clase, onclick, tipo = 'button') => el('button', { class: `btn ${clase}`, type: tipo, onclick }, texto);
const kb = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

function parametros() {
  const [ruta, q = ''] = location.hash.slice(1).split('?');
  return { partes: ruta.split('/'), p: new URLSearchParams(q) };
}

// Hora si es de hoy; fecha corta si no.
function cuando(iso) {
  const d = new Date(iso);
  const hoy = new Date();
  return d.toDateString() === hoy.toDateString()
    ? d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('es-CL', { day: '2-digit', month: 'short' });
}

export async function vistaCorreo(vista, { sinBuzon = null } = {}) {
  const { partes, p } = parametros();
  if (partes[1] === 'nuevo') return redactar(vista, p);
  if (partes[1]) return leer(vista, partes[1]);
  return bandeja(vista, p, sinBuzon);
}

async function bandeja(vista, p, sinBuzon) {
  const carpeta = CARPETAS.some(([c]) => c === p.get('carpeta')) ? p.get('carpeta') : 'entrada';
  const q = p.get('q') || '';
  const datos = await api('GET', `/api/correo/buzon?${new URLSearchParams({ carpeta, ...(q ? { q } : {}) })}`);
  if (!datos.direccion) {
    vista.replaceChildren(cabecera('Correo'), panel(null,
      el('p', {}, 'Tu cuenta aún no tiene correo @furbytes.xyz activo.'),
      sinBuzon || el('p', { class: 'hint' }, 'Pídelo desde tu perfil; un administrador lo activa.')));
    return;
  }
  const pestañas = el('div', { class: 'correo-carpetas' }, CARPETAS.map(([c, t]) => {
    const n = datos.conteo[c]?.sin_leer;
    return el('a', { href: `#correo?carpeta=${c}`, class: c === carpeta ? 'active' : '' }, t, c === 'entrada' && n ? el('span', { class: 'contador' }, String(n)) : null);
  }));
  const buscar = el('input', { type: 'search', placeholder: 'Buscar…', value: q });
  buscar.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') ir(`#correo?carpeta=${carpeta}${buscar.value.trim() ? `&q=${encodeURIComponent(buscar.value.trim())}` : ''}`);
  });
  const filas = datos.correos.map((c) => el('a', { href: `#correo/${c.id}`, class: `correo-fila${c.leido ? '' : ' sin-leer'}` },
    el('span', { class: 'quien' }, c.origen === 'enviados' ? `Para: ${c.para}` : (c.de_nombre || c.de)),
    el('span', { class: 'asunto' }, el('strong', {}, c.asunto || '(sin asunto)'), c.extracto ? el('span', { class: 'extracto' }, ` — ${c.extracto}`) : null),
    el('span', { class: 'meta' }, c.adjuntos ? '📎 ' : '', cuando(c.fecha))));
  vista.replaceChildren(
    cabecera('Correo', el('span', { class: 'sub' }, datos.direccion), boton('Redactar', 'primary', () => ir('#correo/nuevo'))),
    el('div', { class: 'correo-barra' }, pestañas, buscar),
    panel(null, filas.length ? el('div', { class: 'correo-lista' }, filas)
      : el('p', { class: 'vacio' }, q ? 'Nada coincide con la búsqueda.' : carpeta === 'entrada' ? 'Aún no has recibido correos.' : 'No hay correos aquí.')));
}

async function leer(vista, id) {
  const { correo: c } = await api('GET', `/api/correo/mensajes/${encodeURIComponent(id)}`);
  const volver = `#correo?carpeta=${c.carpeta}`;
  const msg = el('div', { class: 'msg izq' });
  const cuerpo = c.tiene_html
    ? el('iframe', { class: 'correo-html', src: `/api/correo/mensajes/${c.id}/html`, sandbox: 'allow-popups allow-popups-to-escape-sandbox', title: 'Contenido del correo', loading: 'lazy' })
    : el('pre', { class: 'correo-texto' }, c.texto || '(vacío)');
  let verTexto = null;
  if (c.tiene_html && c.texto) {
    verTexto = boton('Ver como texto', 'ghost sm', () => {
      const alterno = cuerpo.tagName === 'IFRAME' ? el('pre', { class: 'correo-texto' }, c.texto) : null;
      if (alterno) { cuerpo.replaceWith(alterno); verTexto.remove(); }
    });
  }
  const acciones = el('div', { class: 'acciones' },
    c.origen === 'entrada' ? boton('Responder', 'primary sm', () => ir(`#correo/nuevo?responder=${c.id}`)) : null,
    boton('Reenviar', 'ghost sm', () => ir(`#correo/nuevo?reenviar=${c.id}`)),
    c.carpeta === 'papelera'
      ? boton('Restaurar', 'ghost sm', async () => { try { await api('PUT', `/api/correo/mensajes/${c.id}`, { carpeta: c.origen }); ir(`#correo?carpeta=${c.origen}`); } catch (e) { mensaje(msg, e.message); } })
      : null,
    boton(c.carpeta === 'papelera' ? 'Borrar definitivamente' : 'Mover a la papelera', 'danger sm', async () => {
      if (c.carpeta === 'papelera' && !confirm('¿Borrar este correo para siempre? No se puede deshacer.')) return;
      try { await api('DELETE', `/api/correo/mensajes/${c.id}`); ir(volver); } catch (e) { mensaje(msg, e.message); }
    }),
    c.origen === 'entrada' ? boton('Marcar como no leído', 'ghost sm', async () => { try { await api('PUT', `/api/correo/mensajes/${c.id}`, { leido: false }); ir(volver); } catch (e) { mensaje(msg, e.message); } }) : null,
    verTexto);
  vista.replaceChildren(
    cabecera(c.asunto || '(sin asunto)', el('a', { href: volver }, '← Volver')),
    panel(null,
      el('dl', { class: 'dl correo-cabecera' },
        el('dt', {}, 'de'), el('dd', {}, c.de_nombre ? `${c.de_nombre} <${c.de}>` : c.de),
        el('dt', {}, 'para'), el('dd', {}, c.para || '—'),
        c.cc ? [el('dt', {}, 'cc'), el('dd', {}, c.cc)] : null,
        el('dt', {}, 'fecha'), el('dd', {}, fechaHora(c.fecha))),
      acciones, msg,
      c.tiene_html ? el('p', { class: 'hint' }, 'Por privacidad, las imágenes remotas y los scripts del correo están bloqueados.') : null,
      cuerpo,
      c.adjuntos.length ? el('div', { class: 'correo-adjuntos' }, el('strong', {}, 'Adjuntos: '),
        c.adjuntos.map((a) => el('a', { href: `/api/correo/mensajes/${c.id}/adjuntos/${a.id}`, download: a.nombre, class: 'adjunto' }, `📎 ${a.nombre} (${kb(a.tamano)})`))) : null));
}

async function redactar(vista, p) {
  const base = p.get('responder') || p.get('reenviar');
  let original = null;
  if (base) original = (await api('GET', `/api/correo/mensajes/${encodeURIComponent(base)}`)).correo;
  const respondiendo = Boolean(p.get('responder') && original);
  const citado = original
    ? `\n\n— El ${fechaHora(original.fecha)}, ${original.de_nombre || original.de} escribió:\n${(original.texto || '').split('\n').map((l) => `> ${l}`).join('\n')}`
    : '';
  const asuntoBase = original ? original.asunto.replace(/^(re|rv|fwd?):\s*/i, '') : '';
  const para = el('input', { name: 'para', placeholder: 'correo@ejemplo.com, otro@ejemplo.com', value: respondiendo ? (original.responder_a || original.de) : '' });
  const cc = el('input', { name: 'cc', placeholder: 'opcional' });
  const asunto = el('input', { name: 'asunto', maxlength: 300, value: original ? `${respondiendo ? 'Re' : 'Fwd'}: ${asuntoBase}` : '' });
  const cuerpo = el('textarea', { name: 'texto', rows: 14 }, citado);
  const archivos = el('input', { type: 'file', multiple: true });
  const msg = el('div', { class: 'msg izq' });
  const enviar = boton('Enviar', 'primary', null, 'submit');
  const form = el('form', { novalidate: true },
    campo('para *', para, { full: true }), campo('cc', cc, { full: true }), campo('asunto', asunto, { full: true }),
    campo('mensaje', cuerpo, { full: true }),
    campo('adjuntos', archivos, { full: true, ayuda: 'Hasta 10 MB en total.' }),
    msg, el('div', { class: 'acciones' }, enviar, boton('Cancelar', 'ghost', () => history.back())));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const lista = [...archivos.files];
    if (lista.reduce((s, f) => s + f.size, 0) > MAX_ADJUNTOS) return mensaje(msg, 'Los adjuntos superan 10 MB.');
    enviar.disabled = true;
    enviar.textContent = 'Enviando…';
    try {
      const adjuntos = await Promise.all(lista.map(async (f) => ({ nombre: f.name, tipo: f.type || 'application/octet-stream', datos: await aBase64(f) })));
      await api('POST', '/api/correo/enviar', {
        para: para.value, cc: cc.value, asunto: asunto.value, texto: cuerpo.value, adjuntos,
        ...(respondiendo ? { responde_a: original.id } : {}),
      });
      ir('#correo?carpeta=enviados');
    } catch (error) {
      mensaje(msg, error.message);
      enviar.disabled = false;
      enviar.textContent = 'Enviar';
    }
  });
  vista.replaceChildren(cabecera(respondiendo ? 'Responder' : original ? 'Reenviar' : 'Nuevo correo', el('a', { href: '#correo' }, '← Correo')), panel(null, form));
  (respondiendo ? cuerpo : para).focus();
  if (respondiendo) cuerpo.setSelectionRange(0, 0);
}

function aBase64(archivo) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error(`No se pudo leer ${archivo.name}.`));
    r.readAsDataURL(archivo);
  });
}

// Contador de no leídos en el enlace "Correo" del menú lateral.
export async function contadorCorreo() {
  try {
    const { sin_leer: n } = await api('GET', '/api/correo/sin-leer');
    const a = document.querySelector('.sidebar a[data-vista="correo"]');
    if (!a) return;
    a.querySelector('.contador')?.remove();
    if (n) a.append(el('span', { class: 'contador' }, String(n)));
  } catch { /* sin buzón: nada que mostrar */ }
}

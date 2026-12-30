// Portal del tutor: autoriza que su hijo/a reciba trabajos y ve sus casos y pagos.
import {
  api, exigirSesion, activarCerrarSesion, el, tabla, cabecera, panel, dinero, fecha, etiqueta, errorEnVista, marcarNav, formularioClave, diaLocal,
} from './comun.js?v=12';

const vista = document.getElementById('vista');

function bloqueDev(d) {
  const msg = el('div', { class: 'msg izq' });
  const cambiar = (acepta) => async () => {
    if (!acepta && !confirm(`¿Retirar la autorización? ${d.alias} dejará de recibir trabajos nuevos.`)) return;
    try {
      await api('POST', `/api/tutor/devs/${d.id}/consentimiento`, { acepta });
      enrutar();
    } catch (error) { msg.textContent = error.message; }
  };
  const autorizacion = d.consentimiento_en
    ? [el('p', {}, `✔ Autorizaste que ${d.nombre || d.alias} reciba trabajos (${diaLocal(d.consentimiento_en)}).`),
      el('button', { class: 'btn ghost sm', type: 'button', onclick: cambiar(false) }, 'Retirar autorización')]
    : [el('p', {}, `${d.nombre || d.alias} necesita tu autorización para recibir trabajos.`),
      el('ul', {},
        el('li', {}, 'Nunca trata directamente con clientes: toda la comunicación pasa por furbytes.'),
        el('li', {}, `Tiene un máximo de ${d.max_casos} caso(s) a la vez y unas ${d.horas_semana} horas por semana.`),
        el('li', {}, 'Puedes ver aquí sus casos y pagos, y retirar la autorización cuando quieras.')),
      el('button', { class: 'btn primary', type: 'button', onclick: cambiar(true) }, 'Dar mi autorización')];
  return panel(`${d.nombre || d.alias} (${d.alias}, ${d.edad} años)`,
    el('p', {}, 'Estado como dev: ', etiqueta(d.estado)), ...autorizacion, msg,
    el('h3', {}, 'Casos'),
    tabla([{ titulo: 'Caso' }, { titulo: 'Estado' }, { titulo: 'Pago', clase: 'num' }],
      d.casos.map((c) => [c.titulo, etiqueta(c.estado), c.pago_dev === null ? '—' : dinero(c.pago_dev, c.moneda)]), 'Sin casos todavía.'),
    el('h3', {}, 'Pagos'),
    tabla([{ titulo: 'Caso' }, { titulo: 'Estado' }, { titulo: 'Fecha' }, { titulo: 'Monto', clase: 'num' }],
      d.pagos.map((p) => [p.caso_titulo || '—', etiqueta(p.estado), diaLocal(p.pagado_en || p.creado_en), dinero(p.monto, p.moneda)]),
      'Sin pagos todavía.'));
}

const vistas = {
  async resumen() {
    const { nombre, devs } = await api('GET', '/api/tutor/resumen');
    vista.replaceChildren(cabecera(nombre ? `Hola, ${nombre}` : 'Portal del tutor'),
      ...(devs.length ? devs.map(bloqueDev) : [panel(null, el('p', { class: 'vacio' }, 'No hay nadie asociado a tu cuenta.'))]));
  },
  async cuenta() {
    vista.replaceChildren(cabecera('Mi cuenta'), panel('Cambiar contraseña', formularioClave()));
  },
};

async function enrutar() {
  const nombre = location.hash.slice(1).split('/')[0];
  const clave = Object.hasOwn(vistas, nombre) ? nombre : 'resumen';
  marcarNav(clave);
  vista.replaceChildren(el('p', { class: 'vacio' }, 'Cargando…'));
  try {
    await vistas[clave]();
  } catch (e) {
    errorEnVista(vista, e);
  }
}

const usuario = await exigirSesion('tutor');
activarCerrarSesion(usuario);
window.addEventListener('hashchange', enrutar);
enrutar();

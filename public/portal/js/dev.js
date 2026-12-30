// Portal de desarrolladores: resumen, casos asignados, entregas, ganancias y perfil (vistas por #hash).
import {
  api, exigirSesion, activarCerrarSesion, el, campo, leerFormulario, mensaje, tabla, cabecera, tarjeta, panel,
  dinero, importes, fecha, etiqueta, errorEnVista, marcarNav, formularioClave, pasosCaso, hiloMensajes, listaEnlaces, fechaHora, diaLocal,
} from './comun.js?v=12';
import { vistaCorreo, contadorCorreo } from './webmail.js?v=1';

const vista = document.getElementById('vista');

function avisoEstado(p) {
  if (p.estado === 'postulando') {
    return el('div', { class: 'aviso' }, el('strong', {}, 'Tu postulación está en revisión. '),
      'Te avisaremos por correo cuando la aprobemos. Mientras, completa tu perfil.');
  }
  if (p.estado === 'rechazado') return el('div', { class: 'aviso' }, 'Por ahora no podemos sumarte al equipo. Gracias por postular.');
  if (p.estado === 'suspendido') return el('div', { class: 'aviso' }, 'Tu cuenta de dev está suspendida. Escríbenos si crees que es un error.');
  if (p.menor && !p.consentimiento_en) {
    return el('div', { class: 'aviso' }, 'Falta la autorización de tu madre, padre o tutor: le enviamos un correo para que la dé desde su cuenta.');
  }
  return null;
}

function tablaCasos(casos, vacio) {
  return tabla(
    [{ titulo: 'Caso' }, { titulo: 'Estado' }, { titulo: 'Entrega estimada' }, { titulo: 'Tu pago', clase: 'num' }],
    casos.map((c) => [el('a', { href: `#caso/${c.id}` }, `#${c.id} · ${c.titulo}`), etiqueta(c.estado),
      c.entrega_estimada ? fecha(c.entrega_estimada) : '—', c.pago_dev === null ? '—' : dinero(c.pago_dev, c.moneda)]),
    vacio);
}

const vistas = {
  async correo() {
    await vistaCorreo(vista);
    contadorCorreo();
  },

  async resumen() {
    const { perfil: p, casos, ganancias } = await api('GET', '/api/dev/resumen');
    const pendiente = ganancias.filter((g) => g.estado === 'pendiente').map((g) => ({ moneda: g.moneda, importe: g.total }));
    const pagado = ganancias.filter((g) => g.estado === 'pagado').map((g) => ({ moneda: g.moneda, importe: g.total }));
    vista.replaceChildren(
      cabecera(`Hola, ${p.alias}`),
      ...[avisoEstado(p)].filter(Boolean),
      el('div', { class: 'stats' },
        tarjeta('Estado', p.estado, { tono: p.estado === 'aprobado' ? 'ok' : 'warn' }),
        tarjeta('Casos activos', `${p.casos_activos} / ${p.max_casos}`),
        tarjeta('Por cobrar', importes(pendiente), { tono: pendiente.length ? 'warn' : null }),
        tarjeta('Cobrado', importes(pagado))),
      panel('Casos en curso', tablaCasos(casos, 'No tienes casos en curso.')));
  },

  async casos() {
    const { casos } = await api('GET', '/api/dev/casos');
    vista.replaceChildren(cabecera('Mis casos'), panel(null, tablaCasos(casos, 'Aún no te hemos asignado casos.')));
  },

  async caso() {
    const id = location.hash.split('/')[1];
    const { caso: c, mensajes, entregas } = await api('GET', `/api/dev/casos/${encodeURIComponent(id)}`);
    const bloques = [cabecera(`#${c.id} · ${c.titulo}`), panel('Estado', pasosCaso(c.estado), el('p', {}, etiqueta(c.estado)))];
    if (c.instrucciones_dev) bloques.push(panel('Instrucciones de furbytes', el('p', { class: 'texto-largo' }, c.instrucciones_dev)));
    bloques.push(panel('El encargo', el('dl', { class: 'dl' },
      el('dt', {}, 'tipo'), el('dd', {}, c.tipo || '—'),
      el('dt', {}, 'entrega estimada'), el('dd', {}, c.entrega_estimada ? fecha(c.entrega_estimada) : '—'),
      el('dt', {}, 'tu pago'), el('dd', {}, c.pago_dev === null ? '—' : dinero(c.pago_dev, c.moneda)),
      el('dt', {}, 'referencias'), el('dd', {}, listaEnlaces(c.enlaces))),
    el('p', { class: 'texto-largo' }, c.descripcion)));

    const filasEntregas = entregas.map((e) => [fechaHora(e.creado_en), etiqueta(e.estado),
      [el('p', { class: 'texto-largo' }, e.nota), e.enlace ? el('a', { href: e.enlace, target: '_blank', rel: 'noopener noreferrer' }, e.enlace) : null],
      e.comentario ? el('p', { class: 'texto-largo' }, e.comentario) : '—']);
    const contenidoEntregas = [tabla([{ titulo: 'Fecha' }, { titulo: 'Estado' }, { titulo: 'Tu nota' }, { titulo: 'Revisión' }], filasEntregas, 'Todavía no has entregado.')];
    if (c.estado === 'en_desarrollo') {
      const msg = el('div', { class: 'msg izq' });
      const form = el('form', { novalidate: true },
        el('div', { class: 'form-grid' },
          campo('qué entregas *', el('textarea', { name: 'nota', rows: 4, maxlength: 3000, placeholder: 'Qué hiciste, cómo probarlo, qué falta…' }), { full: true }),
          campo('enlace', el('input', { name: 'enlace', type: 'url', placeholder: 'https://github.com/…' }), { full: true, ayuda: 'Repositorio, demo o archivo.' })),
        msg, el('div', { class: 'acciones' }, el('button', { class: 'btn primary', type: 'submit' }, 'Enviar a revisión')));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api('POST', `/api/dev/casos/${c.id}/entregas`, leerFormulario(form));
          enrutar();
        } catch (error) { mensaje(msg, error.message); }
      });
      contenidoEntregas.push(el('h3', {}, 'Nueva entrega'), form);
    } else if (c.estado === 'en_revision') {
      contenidoEntregas.push(el('p', { class: 'hint' }, 'Tu entrega está en revisión. Te avisaremos por correo.'));
    }
    bloques.push(panel('Entregas', ...contenidoEntregas));
    bloques.push(panel('Mensajes con furbytes', el('p', { class: 'hint' }, 'Hablas con el equipo de furbytes; nosotros tratamos con el cliente.'),
      hiloMensajes(mensajes, {
        esMio: (m) => m.autor_rol === 'dev',
        enviar: async (texto) => (await api('POST', `/api/dev/casos/${c.id}/mensajes`, { texto })).mensajes,
      })));
    bloques.push(el('p', {}, el('a', { href: '#casos' }, '← Volver a mis casos')));
    vista.replaceChildren(...bloques);
  },

  async ganancias() {
    const { pagos } = await api('GET', '/api/dev/ganancias');
    vista.replaceChildren(cabecera('Ganancias'), panel(null, tabla(
      [{ titulo: 'Caso' }, { titulo: 'Estado' }, { titulo: 'Generado' }, { titulo: 'Pagado' }, { titulo: 'Monto', clase: 'num' }],
      pagos.map((p) => [p.caso_titulo ? `#${p.caso_id} · ${p.caso_titulo}` : '—', etiqueta(p.estado), diaLocal(p.creado_en),
        p.pagado_en ? diaLocal(p.pagado_en) : '—', dinero(p.monto, p.moneda)]),
      'Aún no tienes pagos. Se generan cuando entregamos al cliente un caso tuyo.')));
  },

  async perfil() {
    const { perfil: p, dominio, correos_abiertos: correosAbiertos } = await api('GET', '/api/dev/perfil');
    const msg = el('div', { class: 'msg izq' });
    const form = el('form', { novalidate: true },
      el('div', { class: 'form-grid' },
        campo('alias', el('input', { value: p.alias, readonly: true }), { ayuda: 'Es tu nombre ante los clientes. Para cambiarlo, escríbenos.' }),
        campo('correo personal', el('input', { value: p.email, readonly: true }), { ayuda: 'Los clientes nunca lo ven.' }),
        campo('nombre', el('input', { name: 'nombre', value: p.nombre, maxlength: 120, required: true })),
        campo('teléfono', el('input', { name: 'telefono', value: p.telefono, maxlength: 40 })),
        campo('habilidades *', el('textarea', { name: 'habilidades', rows: 3, maxlength: 1000 }, p.habilidades), { full: true }),
        campo('sobre ti', el('textarea', { name: 'bio', rows: 4, maxlength: 2000 }, p.bio), { full: true }),
        campo('portafolio', el('input', { name: 'portafolio', type: 'url', value: p.portafolio || '' })),
        campo('GitHub', el('input', { name: 'github', type: 'url', value: p.github || '' })),
        campo('disponibilidad', el('input', { name: 'disponibilidad', value: p.disponibilidad, maxlength: 200, placeholder: 'Ej.: tardes y fines de semana' }), { full: true })),
      msg, el('button', { class: 'btn primary', type: 'submit' }, 'Guardar perfil'));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('PUT', '/api/dev/perfil', leerFormulario(form));
        mensaje(msg, 'Perfil guardado.', 'ok');
      } catch (error) { mensaje(msg, error.message); }
    });

    // Correo nombre@furbytes.xyz
    const msgCorreo = el('div', { class: 'msg izq' });
    const correo = [el('p', {}, 'Estado: ', etiqueta(p.correo_estado), p.correo_furbytes ? ` · ${p.correo_furbytes}` : '')];
    if (p.correo_estado === 'activo') {
      correo.push(el('p', { class: 'hint' }, 'Tu correo está activo. Úsalo para tu trabajo con furbytes.'));
    } else if (!correosAbiertos) {
      correo.push(el('p', { class: 'hint' }, 'Las solicitudes de correo están cerradas por ahora.'));
    } else {
      const entrada = el('input', { name: 'alias', value: p.correo_alias || p.alias, maxlength: 32, pattern: '[a-z0-9._-]+' });
      const formCorreo = el('form', { novalidate: true },
        campo(`dirección (@${dominio})`, entrada, { ayuda: 'Minúsculas, números, punto, guion o guion bajo.' }), msgCorreo,
        el('button', { class: 'btn primary sm', type: 'submit' }, p.correo_estado === 'solicitado' ? 'Cambiar solicitud' : 'Solicitar correo'));
      formCorreo.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api('POST', '/api/dev/correo', { alias: entrada.value.trim().toLowerCase() });
          enrutar();
        } catch (error) { mensaje(msgCorreo, error.message); }
      });
      correo.push(el('p', { class: 'hint' }, 'Un administrador activa cada correo a mano. Te avisaremos cuando esté listo.'), formCorreo);
    }

    const extra = [];
    if (p.menor) {
      extra.push(panel('Tutor', el('p', {}, `Tutor: ${p.tutor_email || '—'} · autorización: `,
        p.consentimiento_en ? `dada el ${diaLocal(p.consentimiento_en)}` : 'pendiente'),
      el('p', { class: 'hint' }, `Como menor de edad puedes tener hasta ${p.max_casos} caso(s) activo(s) y nunca tratas directamente con clientes.`)));
    }
    vista.replaceChildren(cabecera('Perfil'), panel('Tus datos', form), panel(`Correo @${dominio}`, ...correo), ...extra,
      panel('Cambiar contraseña', formularioClave()));
  },
};

async function enrutar() {
  const nombre = location.hash.slice(1).split('?')[0].split('/')[0];
  const clave = Object.hasOwn(vistas, nombre) ? nombre : 'resumen';
  marcarNav(clave === 'caso' ? 'casos' : clave);
  vista.replaceChildren(el('p', { class: 'vacio' }, 'Cargando…'));
  try {
    await vistas[clave]();
  } catch (e) {
    errorEnVista(vista, e);
  }
}

const usuario = await exigirSesion('dev');
activarCerrarSesion(usuario);
window.addEventListener('hashchange', enrutar);
enrutar();
contadorCorreo();
setInterval(contadorCorreo, 60_000);

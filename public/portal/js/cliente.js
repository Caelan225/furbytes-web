// Panel del cliente: resumen, servicios, facturas, pagos y perfil (vistas por #hash).
import {
  api, exigirSesion, activarCerrarSesion, el, campo, leerFormulario, mensaje, tabla, cabecera, tarjeta, panel,
  dinero, importes, fecha, etiqueta, enlaceFactura, errorEnVista, marcarNav, PERIODICIDAD, METODOS, formularioClave,
  pasosCaso, hiloMensajes, listaEnlaces, fechaHora, diaLocal,
} from './comun.js?v=11';

const vista = document.getElementById('vista');

function tablaFacturas(facturas, vacio = 'No tienes facturas.') {
  return tabla(
    [{ titulo: 'Número' }, { titulo: 'Emisión' }, { titulo: 'Vence' }, { titulo: 'Estado' }, { titulo: 'Total', clase: 'num' }, { titulo: 'Pendiente', clase: 'num' }],
    facturas.map((f) => [enlaceFactura(f), fecha(f.fecha_emision), fecha(f.fecha_vencimiento), etiqueta(f.estado),
      dinero(f.total, f.moneda), f.saldo ? dinero(f.saldo, f.moneda) : '—']),
    vacio);
}

function tablaServicios(servicios, vacio = 'No tienes servicios contratados.') {
  return tabla(
    [{ titulo: 'Servicio' }, { titulo: 'Periodicidad' }, { titulo: 'Estado' }, { titulo: 'Inicio' }, { titulo: 'Próx. renovación' }, { titulo: 'Precio', clase: 'num' }],
    servicios.map((s) => [
      [el('strong', {}, s.nombre), s.descripcion ? el('span', { class: 'sub' }, s.descripcion) : null],
      PERIODICIDAD[s.periodicidad] || s.periodicidad, etiqueta(s.estado), fecha(s.fecha_inicio),
      s.periodicidad === 'unico' ? '—' : fecha(s.proxima_renovacion), dinero(s.precio, s.moneda),
    ]),
    vacio);
}

const vistas = {
  async resumen() {
    const d = await api('GET', '/api/cliente/resumen');
    vista.replaceChildren(
      cabecera(d.nombre ? `Hola, ${d.nombre}` : 'Resumen'),
      el('div', { class: 'stats' },
        tarjeta('Saldo pendiente', importes(d.saldo), { tono: d.saldo.length ? 'warn' : 'ok' }),
        tarjeta('Próximo vencimiento', d.proxima ? fecha(d.proxima.fecha_vencimiento) : '—', {
          tono: d.proxima?.estado === 'vencida' ? 'bad' : null,
          detalle: d.proxima ? `${d.proxima.numero_texto} · ${dinero(d.proxima.saldo, d.proxima.moneda)}${d.proxima.estado === 'vencida' ? ' · vencida' : ''}` : 'No tienes facturas pendientes',
        }),
        tarjeta('Servicios activos', String(d.servicios_activos.length))),
      panel('Facturas pendientes', tablaFacturas(d.pendientes, 'No tienes facturas pendientes. ¡Todo al día!')),
      panel('Servicios activos', tablaServicios(d.servicios_activos, 'No tienes servicios activos.')));
  },

  async casos() {
    const { casos, abierto } = await api('GET', '/api/cliente/casos');
    const zona = el('div', { class: abierto && location.hash === '#casos/nuevo' ? '' : 'oculto' });
    const msg = el('div', { class: 'msg izq' });
    const form = el('form', { novalidate: true },
      el('div', { class: 'form-grid' },
        campo('título *', el('input', { name: 'titulo', maxlength: 150, required: true, placeholder: 'Ej.: Tienda online para mi negocio' }), { full: true }),
        campo('tipo de proyecto', el('input', { name: 'tipo', maxlength: 80, placeholder: 'Web, app, bot, automatización…' })),
        campo('presupuesto aproximado', el('input', { name: 'presupuesto', maxlength: 80, placeholder: 'Opcional' })),
        campo('fecha límite', el('input', { name: 'plazo', type: 'date' }), { ayuda: 'Opcional.' }),
        campo('descripción *', el('textarea', { name: 'descripcion', maxlength: 5000, rows: 6, required: true,
          placeholder: 'Cuéntanos qué necesitas, para quién es y qué debería hacer.' }), { full: true }),
        campo('enlaces de referencia', el('textarea', { name: 'enlaces', rows: 2, placeholder: 'https://… (uno por línea)' }), { full: true })),
      msg,
      el('div', { class: 'acciones' }, el('button', { class: 'btn primary', type: 'submit' }, 'Enviar caso')));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await api('POST', '/api/cliente/casos', leerFormulario(form));
        location.hash = `#caso/${r.caso.id}`;
      } catch (error) {
        mensaje(msg, error.message);
      }
    });
    zona.append(panel('Nuevo caso', el('p', { class: 'hint' }, 'Lo revisamos y te enviamos una cotización. Tú decides si la aceptas.'), form));
    vista.replaceChildren(
      cabecera('Mis casos', abierto ? el('button', { class: 'btn primary sm', type: 'button', onclick: () => zona.classList.toggle('oculto') }, 'Nuevo caso') : null),
      abierto ? zona : el('div', { class: 'aviso' }, 'Por ahora no estamos recibiendo casos nuevos. Si lo necesitas, escríbenos por correo.'),
      panel(null, tabla(
        [{ titulo: 'Caso' }, { titulo: 'Estado' }, { titulo: 'Enviado' }, { titulo: 'Precio', clase: 'num' }],
        casos.map((c) => [el('a', { href: `#caso/${c.id}` }, `#${c.id} · ${c.titulo}`), etiqueta(c.estado), diaLocal(c.creado_en),
          c.precio === null ? '—' : dinero(c.precio, c.moneda)]),
        'Todavía no has enviado casos. ¿Tienes un proyecto? Envíanoslo con "Nuevo caso".')));
  },

  async caso() {
    const id = location.hash.split('/')[1];
    const { caso: c, mensajes } = await api('GET', `/api/cliente/casos/${encodeURIComponent(id)}`);
    const bloques = [cabecera(`#${c.id} · ${c.titulo}`), panel('Estado', pasosCaso(c.estado), el('p', {}, etiqueta(c.estado)))];
    if (c.estado === 'cotizado') {
      const msg = el('div', { class: 'msg izq' });
      const responder = (acepta) => async () => {
        if (!acepta && !confirm('¿Rechazar la cotización? El caso quedará cancelado.')) return;
        try {
          await api('POST', `/api/cliente/casos/${c.id}/cotizacion`, { acepta });
          enrutar();
        } catch (error) { mensaje(msg, error.message); }
      };
      bloques.push(panel('Cotización',
        el('dl', { class: 'dl' }, el('dt', {}, 'precio'), el('dd', {}, el('strong', {}, dinero(c.precio, c.moneda))),
          el('dt', {}, 'entrega estimada'), el('dd', {}, c.entrega_estimada ? fecha(c.entrega_estimada) : '—')),
        el('p', { class: 'texto-largo' }, c.cotizacion), msg,
        el('div', { class: 'acciones' },
          el('button', { class: 'btn primary', type: 'button', onclick: responder(true) }, 'Aceptar cotización'),
          el('button', { class: 'btn ghost', type: 'button', onclick: responder(false) }, 'Rechazar'))));
    } else if (c.precio !== null) {
      bloques.push(panel('Cotización aceptada', el('dl', { class: 'dl' },
        el('dt', {}, 'precio'), el('dd', {}, dinero(c.precio, c.moneda)),
        el('dt', {}, 'entrega estimada'), el('dd', {}, c.entrega_estimada ? fecha(c.entrega_estimada) : '—')),
        el('p', { class: 'texto-largo' }, c.cotizacion)));
    }
    if (c.estado === 'entregado') {
      bloques.push(panel('Entrega', el('p', { class: 'texto-largo' }, c.mensaje_entrega),
        c.factura_id ? el('p', { class: 'hint' }, 'La factura aparecerá en "Facturas" cuando la emitamos.') : null));
    }
    bloques.push(panel('Tu solicitud', el('dl', { class: 'dl' },
      el('dt', {}, 'tipo'), el('dd', {}, c.tipo || '—'),
      el('dt', {}, 'presupuesto'), el('dd', {}, c.presupuesto || '—'),
      el('dt', {}, 'fecha límite'), el('dd', {}, c.plazo ? fecha(c.plazo) : '—'),
      el('dt', {}, 'enlaces'), el('dd', {}, listaEnlaces(c.enlaces)),
      el('dt', {}, 'enviado'), el('dd', {}, fechaHora(c.creado_en))),
    el('p', { class: 'texto-largo' }, c.descripcion)));
    bloques.push(panel('Mensajes con furbytes', hiloMensajes(mensajes, {
      esMio: (m) => m.autor_rol === 'cliente',
      enviar: async (texto) => (await api('POST', `/api/cliente/casos/${c.id}/mensajes`, { texto })).mensajes,
    })));
    if (['recibido', 'evaluacion', 'cotizado'].includes(c.estado)) {
      bloques.push(el('div', { class: 'acciones' }, el('button', { class: 'btn ghost sm', type: 'button', onclick: async () => {
        if (!confirm('¿Retirar este caso?')) return;
        try { await api('POST', `/api/cliente/casos/${c.id}/cancelar`, {}); enrutar(); } catch (error) { alert(error.message); }
      } }, 'Retirar caso')));
    }
    bloques.push(el('p', {}, el('a', { href: '#casos' }, '← Volver a mis casos')));
    vista.replaceChildren(...bloques);
  },

  async servicios() {
    const d = await api('GET', '/api/cliente/servicios');
    vista.replaceChildren(cabecera('Servicios contratados'), panel(null, tablaServicios(d.servicios)));
  },

  async facturas() {
    const d = await api('GET', '/api/cliente/facturas');
    vista.replaceChildren(cabecera('Facturas'), panel(null, tablaFacturas(d.facturas),
      el('p', { class: 'hint' }, 'Abre una factura para verla completa e imprimirla o guardarla como PDF.')));
  },

  async pagos() {
    const d = await api('GET', '/api/cliente/pagos');
    vista.replaceChildren(cabecera('Pagos'), panel(null, tabla(
      [{ titulo: 'Fecha' }, { titulo: 'Factura' }, { titulo: 'Método' }, { titulo: 'Referencia' }, { titulo: 'Importe', clase: 'num' }],
      d.pagos.map((p) => [fecha(p.fecha), enlaceFactura({ id: p.factura_id, numero_texto: p.numero_texto }), METODOS[p.metodo] || p.metodo,
        [p.referencia || '—', p.nota ? el('span', { class: 'sub' }, p.nota) : null], dinero(p.importe, p.moneda)]),
      'Todavía no hay pagos registrados.')));
  },

  async perfil() {
    const { perfil } = await api('GET', '/api/cliente/perfil');
    const msgDatos = el('div', { class: 'msg izq' });
    const formDatos = el('form', { novalidate: true },
      el('div', { class: 'form-grid' },
        campo('correo', el('input', { type: 'email', value: perfil.email, readonly: true }), { ayuda: 'Para cambiarlo, escríbeme.' }),
        campo('nombre', el('input', { name: 'nombre', value: perfil.nombre, maxlength: 120, required: true, autocomplete: 'name' })),
        campo('empresa', el('input', { name: 'empresa', value: perfil.empresa, maxlength: 120, autocomplete: 'organization' })),
        campo('RUT', el('input', { name: 'rut', value: perfil.rut, maxlength: 20 })),
        campo('teléfono', el('input', { name: 'telefono', value: perfil.telefono, maxlength: 40, autocomplete: 'tel' })),
        campo('dirección', el('input', { name: 'direccion', value: perfil.direccion, maxlength: 300, autocomplete: 'street-address' }))),
      msgDatos,
      el('button', { class: 'btn primary', type: 'submit' }, 'Guardar datos'));
    formDatos.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('PUT', '/api/cliente/perfil', leerFormulario(formDatos));
        mensaje(msgDatos, 'Datos guardados.', 'ok');
      } catch (error) {
        mensaje(msgDatos, error.message);
      }
    });
    vista.replaceChildren(cabecera('Perfil'), panel('Datos de contacto', formDatos), panel('Cambiar contraseña', formularioClave()));
  },
};


async function enrutar() {
  const nombre = location.hash.slice(1).split('/')[0];
  const clave = Object.hasOwn(vistas, nombre) ? nombre : 'resumen';
  marcarNav(clave === 'caso' ? 'casos' : clave);
  vista.replaceChildren(el('p', { class: 'vacio' }, 'Cargando…'));
  try {
    await vistas[clave]();
  } catch (e) {
    errorEnVista(vista, e);
  }
}

const usuario = await exigirSesion('cliente');
activarCerrarSesion(usuario);
window.addEventListener('hashchange', enrutar);
enrutar();

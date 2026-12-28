// Panel del cliente: resumen, servicios, facturas, pagos y perfil (vistas por #hash).
import {
  api, exigirSesion, activarCerrarSesion, el, campo, leerFormulario, mensaje, tabla, cabecera, tarjeta, panel,
  dinero, importes, fecha, etiqueta, enlaceFactura, errorEnVista, marcarNav, PERIODICIDAD, METODOS, formularioClave,
} from './comun.js';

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
  marcarNav(clave);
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

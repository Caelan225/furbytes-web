// Vista de una factura lista para imprimir o guardar como PDF (Ctrl+P en el navegador).
import { api, exigirSesion, activarCerrarSesion, el, tabla, dinero, fecha, etiqueta, errorEnVista, METODOS } from './comun.js?v=11';

const vista = document.getElementById('vista');

function bloque(titulo, ...lineas) {
  return el('div', { class: 'parte' }, el('h3', {}, titulo), el('p', {}, lineas.filter(Boolean).join('\n')));
}

async function iniciar() {
  const usuario = await exigirSesion();
  activarCerrarSesion(usuario);
  const esAdmin = usuario.rol === 'admin';
  const volver = esAdmin ? '/portal/admin/#facturas' : '/portal/panel.html#facturas';
  document.getElementById('volver-nav').setAttribute('href', volver);

  const id = new URLSearchParams(location.search).get('id') || '';
  if (!/^\d{1,15}$/.test(id)) throw new Error('Factura no válida.');
  const { factura: f, emisor } = await api('GET', `/api/${esAdmin ? 'admin' : 'cliente'}/facturas/${id}`);
  document.title = `${f.numero_texto} — furbytes`;

  const barra = el('div', { class: 'barra-factura' },
    el('a', { class: 'btn ghost sm', href: esAdmin ? `/portal/admin/#factura/${f.id}` : volver }, esAdmin ? '← Editar / volver' : '← Volver'),
    el('button', { class: 'btn primary sm', type: 'button', onclick: () => window.print() }, 'Imprimir / guardar PDF'));

  const c = f.cliente;
  const documento = el('article', { class: 'factura' },
    el('div', { class: 'cab' },
      el('div', { class: 'emisor' },
        el('b', {}, emisor.nombre), el('br'),
        [emisor.rut && `RUT ${emisor.rut}`, emisor.direccion, emisor.correo, emisor.web].filter(Boolean).flatMap((x) => [x, el('br')])),
      el('div', { class: 'meta' },
        el('h1', {}, f.estado === 'borrador' ? 'Borrador' : `Factura ${f.numero_texto}`),
        el('div', {}, 'Emisión: ', fecha(f.fecha_emision)),
        el('div', {}, 'Vencimiento: ', fecha(f.fecha_vencimiento)),
        el('div', {}, 'Estado: ', etiqueta(f.estado)))),
    el('div', { class: 'partes' },
      bloque('Cliente', c.empresa || c.nombre, c.empresa ? c.nombre : '', c.rut && `RUT ${c.rut}`, c.direccion, c.email, c.telefono),
      bloque('Moneda', f.moneda)),
    tabla(
      [{ titulo: 'Descripción' }, { titulo: 'Cantidad', clase: 'num' }, { titulo: 'Precio unitario', clase: 'num' }, { titulo: 'Importe', clase: 'num' }],
      f.lineas.map((l) => [l.descripcion, String(l.cantidad).replace('.', ','), dinero(l.precio_unitario, f.moneda), dinero(l.importe, f.moneda)]),
      'Sin líneas.'),
    el('div', { class: 'totales' },
      el('div', { class: 'total' }, el('span', {}, 'Total'), el('span', {}, dinero(f.total, f.moneda))),
      f.pagado ? el('div', {}, el('span', {}, 'Pagado'), el('span', {}, dinero(f.pagado, f.moneda))) : null,
      f.estado === 'pendiente' || f.estado === 'vencida'
        ? el('div', {}, el('span', {}, 'Pendiente'), el('span', {}, dinero(f.saldo, f.moneda))) : null),
    f.notas ? el('div', { class: 'notas' }, f.notas) : null,
    f.pagos.length ? el('div', { class: 'notas' }, el('h3', {}, 'Pagos recibidos'),
      tabla([{ titulo: 'Fecha' }, { titulo: 'Método' }, { titulo: 'Referencia' }, { titulo: 'Importe', clase: 'num' }],
        f.pagos.map((p) => [fecha(p.fecha), METODOS[p.metodo] || p.metodo, p.referencia || '—', dinero(p.importe, f.moneda)]))) : null,
    emisor.nota ? el('p', { class: 'legal' }, emisor.nota) : null);

  vista.replaceChildren(barra, documento);
}

iniciar().catch((e) => errorEnVista(vista, e));

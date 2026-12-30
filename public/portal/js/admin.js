// Panel de administración: clientes, servicios, facturas y pagos (vistas por #hash).
import {
  api, exigirSesion, activarCerrarSesion, el, campo, selector, leerFormulario, mensaje, tabla, cabecera, tarjeta, panel,
  dinero, importes, fecha, hoyLocal, etiqueta, enlaceFactura, errorEnVista, marcarNav, aTextoImporte, aCentimos,
  PERIODICIDAD, METODOS, formularioClave, pasosCaso, hiloMensajes, listaEnlaces, fechaHora, diaLocal,
} from './comun.js?v=12';
import { vistaCorreo, contadorCorreo } from './webmail.js?v=1';

const vista = document.getElementById('vista');
let opciones = null;

const ir = (hash) => { location.hash = hash; };
const enlace = (hash, texto) => el('a', { href: hash }, texto);
const boton = (texto, clase, onclick, tipo = 'button') => el('button', { class: `btn ${clase}`, type: tipo, onclick }, texto);
const nombreCliente = (x) => x.cliente_empresa ? `${x.cliente_nombre} · ${x.cliente_empresa}` : x.cliente_nombre;
const opcionesLista = (lista, etiquetas = {}) => lista.map((v) => [v, etiquetas[v] || v]);

// Ejecuta una acción con mensaje de error/éxito y vuelve a pintar la vista actual.
async function accion(msg, fn, { exito = null, recargar = true } = {}) {
  try {
    await fn();
    if (exito) mensaje(msg, exito, 'ok');
    if (recargar) await enrutar();
  } catch (e) {
    if (msg) mensaje(msg, e.message);
    else alert(e.message);
  }
}

function cajaEnlace(enlaceGenerado, correoEnviado = false) {
  const texto = el('div', { class: 'enlace-generado' }, enlaceGenerado.url);
  const aviso = el('span', { class: 'hint' });
  return el('div', {},
    el('p', { class: 'hint' },
      `${enlaceGenerado.tipo === 'invitacion' ? 'Enlace de invitación' : 'Enlace para restablecer la contraseña'} · de un solo uso · caduca el ${new Date(enlaceGenerado.expira_en).toLocaleString('es-CL')}. ${correoEnviado ? 'También se lo enviamos por correo.' : 'Envíaselo al cliente por un canal de confianza.'}`),
    texto,
    el('div', { class: 'acciones' },
      boton('Copiar enlace', 'ghost sm', async () => {
        try {
          await navigator.clipboard.writeText(enlaceGenerado.url);
          aviso.textContent = 'Copiado.';
        } catch {
          aviso.textContent = 'No se pudo copiar: selecciónalo y cópialo a mano.';
        }
      }),
      aviso));
}

// ===================================================================== resumen
async function vistaResumen() {
  const d = await api('GET', '/api/admin/resumen');
  vista.replaceChildren(
    cabecera('Resumen', boton('Nueva factura', 'primary sm', () => ir('#factura/nueva')), boton('Nuevo cliente', 'ghost sm', () => ir('#clientes/nuevo'))),
    el('div', { class: 'stats' },
      tarjeta('Pendiente de cobro', importes(d.pendiente), { tono: d.pendiente.length ? 'warn' : 'ok', detalle: `${d.facturas_pendientes} factura(s)` }),
      tarjeta('Vencido', importes(d.vencido), { tono: d.facturas_vencidas.length ? 'bad' : 'ok', detalle: `${d.facturas_vencidas.length} factura(s) vencida(s)` }),
      tarjeta('Ingresos del mes', importes(d.ingresos_mes), { tono: 'ok', detalle: `pagos registrados en ${d.hoy.slice(0, 7)}` }),
      tarjeta('Clientes activos', String(d.clientes_activos))),
    panel('Facturas vencidas', tablaFacturas(d.facturas_vencidas, 'No hay facturas vencidas.')),
    panel('Próximos vencimientos', tablaFacturas(d.proximas, 'No hay facturas pendientes.')));
}

function tablaFacturas(facturas, vacio = 'No hay facturas.', { conCliente = true } = {}) {
  const columnas = [{ titulo: 'Número' }, ...(conCliente ? [{ titulo: 'Cliente' }] : []), { titulo: 'Emisión' }, { titulo: 'Vence' },
    { titulo: 'Estado' }, { titulo: 'Total', clase: 'num' }, { titulo: 'Pendiente', clase: 'num' }];
  return tabla(columnas, facturas.map((f) => [
    enlace(`#factura/${f.id}`, f.numero_texto),
    ...(conCliente ? [enlace(`#cliente/${f.cliente_id}`, nombreCliente(f))] : []),
    fecha(f.fecha_emision), fecha(f.fecha_vencimiento), etiqueta(f.estado),
    dinero(f.total, f.moneda), f.saldo ? dinero(f.saldo, f.moneda) : '—',
  ]), vacio);
}

function tablaPagos(pagos, { conCliente = true, borrar = true } = {}) {
  const columnas = [{ titulo: 'Fecha' }, { titulo: 'Factura' }, ...(conCliente ? [{ titulo: 'Cliente' }] : []), { titulo: 'Método' },
    { titulo: 'Referencia / nota' }, { titulo: 'Importe', clase: 'num' }, ...(borrar ? [{ titulo: '' }] : [])];
  return tabla(columnas, pagos.map((p) => [
    fecha(p.fecha), enlace(`#factura/${p.factura_id}`, p.numero_texto),
    ...(conCliente ? [enlace(`#cliente/${p.cliente_id}`, nombreCliente(p))] : []),
    METODOS[p.metodo] || p.metodo, [p.referencia || '—', p.nota ? el('span', { class: 'sub' }, p.nota) : null],
    dinero(p.importe, p.moneda),
    ...(borrar ? [boton('Borrar', 'danger sm', () => {
      if (!confirm('¿Borrar este pago? Si la factura estaba pagada volverá a quedar pendiente.')) return;
      accion(null, () => api('DELETE', `/api/admin/pagos/${p.id}`));
    })] : []),
  ]), 'No hay pagos registrados.');
}

// ===================================================================== clientes
function formCliente(c = {}, {
  alGuardar, textoBoton, etiquetaNotas = 'notas internas (el cliente no las ve)',
  textoActivo = 'Cuenta activa (si la desactivas se cierran sus sesiones y no podrá entrar)', conActivo = Boolean(c.id),
}) {
  const msg = el('div', { class: 'msg izq' });
  const activo = el('input', { type: 'checkbox', name: 'activo', checked: c.activo !== false });
  const form = el('form', { novalidate: true },
    el('div', { class: 'form-grid' },
      campo('correo *', el('input', { name: 'email', type: 'email', value: c.email || '', maxlength: 254, required: true })),
      campo('nombre *', el('input', { name: 'nombre', value: c.nombre || '', maxlength: 120, required: true })),
      campo('empresa', el('input', { name: 'empresa', value: c.empresa || '', maxlength: 120 })),
      campo('RUT', el('input', { name: 'rut', value: c.rut || '', maxlength: 20 })),
      campo('teléfono', el('input', { name: 'telefono', value: c.telefono || '', maxlength: 40 })),
      campo('dirección', el('input', { name: 'direccion', value: c.direccion || '', maxlength: 300 })),
      campo(etiquetaNotas, el('textarea', { name: 'notas_admin', value: c.notas_admin || '', maxlength: 2000 }), { full: true })),
    conActivo ? el('label', { class: 'check' }, activo, textoActivo) : null,
    msg,
    el('button', { class: 'btn primary', type: 'submit' }, textoBoton));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const datos = leerFormulario(form);
    datos.activo = activo.checked;
    try {
      await alGuardar(datos, msg);
    } catch (error) {
      mensaje(msg, error.message);
    }
  });
  return form;
}

async function vistaClientes(sub) {
  const { clientes } = await api('GET', '/api/admin/clientes');
  const zonaNuevo = el('div', { class: sub === 'nuevo' ? '' : 'oculto' });
  zonaNuevo.append(panel('Nuevo cliente',
    el('p', { class: 'hint' }, 'Se crea la cuenta sin contraseña y se genera un enlace de invitación para que el cliente la elija.'),
    formCliente({}, {
      textoBoton: 'Crear cliente',
      alGuardar: async (datos, msg) => {
        const r = await api('POST', '/api/admin/clientes', datos);
        msg.replaceChildren();
        zonaNuevo.replaceChildren(panel(`Cliente creado: ${r.cliente.email}`, cajaEnlace(r.enlace, r.correo_enviado),
          el('div', { class: 'acciones' }, enlace(`#cliente/${r.cliente.id}`, 'Ir a la ficha del cliente →'))));
      },
    })));
  vista.replaceChildren(
    cabecera('Clientes', boton('Nuevo cliente', 'primary sm', () => zonaNuevo.classList.toggle('oculto'))),
    zonaNuevo,
    panel(null, tabla(
      [{ titulo: 'Cliente' }, { titulo: 'Correo' }, { titulo: 'Acceso' }, { titulo: 'Servicios activos', clase: 'num' }, { titulo: 'Facturas pendientes', clase: 'num' }],
      clientes.map((c) => [
        [enlace(`#cliente/${c.id}`, c.nombre || c.email), c.empresa ? el('span', { class: 'sub' }, c.empresa) : null],
        c.email,
        !c.activo ? etiqueta('cancelado') : c.tiene_clave ? etiqueta('activo') : el('span', { class: 'badge pendiente' }, 'invitado'),
        String(c.servicios_activos), String(c.facturas_pendientes),
      ]),
      'Todavía no hay clientes.')));
}

async function vistaCliente(idCliente) {
  const d = await api('GET', `/api/admin/clientes/${idCliente}`);
  const c = d.cliente;
  const msgEnlace = el('div', { class: 'msg izq' });
  const zonaEnlace = el('div');
  const generar = (tipo) => accion(msgEnlace, async () => {
    const r = await api('POST', `/api/admin/clientes/${c.id}/enlace`, { tipo });
    zonaEnlace.replaceChildren(cajaEnlace(r.enlace, r.correo_enviado));
    msgEnlace.textContent = '';
  }, { recargar: false });

  const zonaServicio = el('div');
  const msgBorrar = el('div', { class: 'msg izq' });

  vista.replaceChildren(
    cabecera(c.nombre || c.email,
      boton('Nueva factura', 'primary sm', () => ir(`#factura/nueva/${c.id}`)),
      enlace('#clientes', '← Clientes')),
    el('div', { class: 'stats' },
      tarjeta('Estado', c.activo ? (c.tiene_clave ? 'Activo' : 'Invitado') : 'Desactivado', { tono: c.activo ? 'ok' : 'bad' }),
      tarjeta('Pendiente', importes(sumar(d.facturas.filter((f) => f.saldo > 0))), { tono: 'warn' }),
      tarjeta('Servicios activos', String(d.servicios.filter((s) => s.estado === 'activo').length))),
    panel('Datos del cliente', formCliente(c, {
      textoBoton: 'Guardar cambios',
      alGuardar: async (datos, msg) => {
        await api('PUT', `/api/admin/clientes/${c.id}`, datos);
        mensaje(msg, 'Cambios guardados.', 'ok');
      },
    })),
    panel('Acceso',
      el('p', { class: 'hint' }, c.tiene_clave
        ? 'El cliente ya tiene contraseña. Si la olvidó, genera un enlace de restablecimiento (anula los enlaces anteriores).'
        : 'El cliente todavía no ha elegido contraseña. Genera un enlace de invitación nuevo si el anterior caducó.'),
      el('div', { class: 'acciones' },
        boton('Generar invitación', 'ghost sm', () => generar('invitacion')),
        boton('Generar enlace de restablecimiento', 'ghost sm', () => generar('restablecer'))),
      msgEnlace, zonaEnlace),
    panel('Servicios',
      tablaServiciosAdmin(d.servicios, zonaServicio, c.id),
      el('div', { class: 'acciones' }, boton('Añadir servicio', 'ghost sm', () => zonaServicio.replaceChildren(formServicio(c.id)))),
      zonaServicio),
    panel('Facturas', tablaFacturas(d.facturas, 'Este cliente no tiene facturas.', { conCliente: false })),
    panel('Pagos', tablaPagos(d.pagos, { conCliente: false })),
    panel('Zona peligrosa',
      el('p', { class: 'hint' }, 'Solo se puede borrar un cliente sin facturas emitidas (sus borradores y servicios se borran con él). Si tiene historial, desactívalo.'),
      boton('Borrar cliente', 'danger sm', () => {
        if (!confirm(`¿Borrar definitivamente a ${c.email}? No se puede deshacer.`)) return;
        accion(msgBorrar, async () => {
          await api('DELETE', `/api/admin/clientes/${c.id}`);
          ir('#clientes');
        }, { recargar: false });
      }),
      msgBorrar));
}

function sumar(facturas) {
  const mapa = new Map();
  for (const f of facturas) mapa.set(f.moneda, (mapa.get(f.moneda) || 0) + f.saldo);
  return [...mapa].map(([moneda, importe]) => ({ moneda, importe }));
}

function tablaServiciosAdmin(servicios, zonaServicio, clienteId) {
  return tabla(
    [{ titulo: 'Servicio' }, { titulo: 'Periodicidad' }, { titulo: 'Estado' }, { titulo: 'Inicio' }, { titulo: 'Renovación' }, { titulo: 'Precio', clase: 'num' }, { titulo: '' }],
    servicios.map((s) => [
      [el('strong', {}, s.nombre), s.descripcion ? el('span', { class: 'sub' }, s.descripcion) : null],
      PERIODICIDAD[s.periodicidad] || s.periodicidad, etiqueta(s.estado), fecha(s.fecha_inicio),
      s.periodicidad === 'unico' ? '—' : fecha(s.proxima_renovacion), dinero(s.precio, s.moneda),
      el('div', { class: 'acciones' },
        boton('Editar', 'ghost sm', () => { zonaServicio.replaceChildren(formServicio(clienteId, s)); zonaServicio.scrollIntoView({ behavior: 'smooth' }); }),
        boton('Borrar', 'danger sm', () => {
          if (!confirm(`¿Borrar el servicio "${s.nombre}"? Las facturas que lo mencionan se conservan.`)) return;
          accion(null, () => api('DELETE', `/api/admin/servicios/${s.id}`));
        })),
    ]),
    'Sin servicios.');
}

function formServicio(clienteId, s = {}) {
  const msg = el('div', { class: 'msg izq' });
  const monedaActual = s.moneda || 'CLP';
  const form = el('form', { novalidate: true },
    el('h3', {}, s.id ? `Editar servicio: ${s.nombre}` : 'Nuevo servicio'),
    el('div', { class: 'form-grid' },
      campo('nombre *', el('input', { name: 'nombre', value: s.nombre || '', maxlength: 150, required: true })),
      campo('precio *', el('input', { name: 'precio', value: s.id ? aTextoImporte(s.precio, monedaActual) : '', inputmode: 'decimal', required: true }),
        { ayuda: 'Sin puntos de miles: 15000 o 15000,50' }),
      campo('moneda', selector('moneda', opcionesLista(opciones.monedas), monedaActual)),
      campo('periodicidad', selector('periodicidad', opcionesLista(opciones.periodicidades, PERIODICIDAD), s.periodicidad || 'mensual')),
      campo('estado', selector('estado', opcionesLista(opciones.estados_servicio), s.estado || 'activo')),
      campo('fecha de inicio *', el('input', { name: 'fecha_inicio', type: 'date', value: s.fecha_inicio || hoyLocal(), required: true })),
      campo('próxima renovación', el('input', { name: 'proxima_renovacion', type: 'date', value: s.proxima_renovacion || '' })),
      campo('descripción', el('textarea', { name: 'descripcion', value: s.descripcion || '', maxlength: 2000 }), { full: true })),
    msg,
    el('div', { class: 'acciones' },
      el('button', { class: 'btn primary', type: 'submit' }, s.id ? 'Guardar servicio' : 'Añadir servicio'),
      boton('Cancelar', 'ghost', () => form.closest('.panel').remove())));
  // Servicio nuevo: se puede partir de una plantilla del catálogo (pestaña Catálogo).
  if (!s.id) {
    const plantilla = el('select', {}, el('option', { value: '' }, 'cargando catálogo…'));
    let items = [];
    api('GET', '/api/admin/catalogo?activos=1').then(({ catalogo }) => {
      items = catalogo;
      plantilla.replaceChildren(
        el('option', { value: '' }, items.length ? '— elegir del catálogo —' : '— el catálogo está vacío —'),
        ...[...new Set(items.map((c) => c.grupo))].map((g) => el('optgroup', { label: g || 'Sin grupo' },
          items.filter((c) => c.grupo === g).map((c) => el('option', { value: String(c.id) }, c.nombre)))));
    }).catch(() => plantilla.replaceChildren(el('option', { value: '' }, '— no se pudo cargar el catálogo —')));
    plantilla.addEventListener('change', () => {
      const c = items.find((x) => String(x.id) === plantilla.value);
      if (!c) return;
      form.nombre.value = c.nombre;
      form.descripcion.value = c.descripcion;
      form.periodicidad.value = c.periodicidad;
      form.moneda.value = c.moneda;
      form.precio.value = c.precio === null ? '' : aTextoImporte(c.precio, c.moneda);
      form.precio.focus();
    });
    form.querySelector('.form-grid').prepend(campo('plantilla', plantilla, {
      full: true, ayuda: 'Opcional. Rellena el formulario con un servicio del catálogo; puedes ajustar todo antes de guardar.',
    }));
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const datos = leerFormulario(form);
    accion(msg, () => (s.id
      ? api('PUT', `/api/admin/servicios/${s.id}`, datos)
      : api('POST', '/api/admin/servicios', { ...datos, cliente_id: clienteId })));
  });
  return el('div', { class: 'panel' }, form);
}

// ===================================================================== facturas
async function vistaFacturas() {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const estado = params.get('estado') || '';
  const clienteId = params.get('cliente') || '';
  const consulta = new URLSearchParams();
  if (estado) consulta.set('estado', estado);
  if (clienteId) consulta.set('cliente_id', clienteId);
  const [{ facturas }, { clientes }] = await Promise.all([
    api('GET', `/api/admin/facturas?${consulta}`),
    api('GET', '/api/admin/clientes'),
  ]);
  const filtroEstado = selector('estado', [['', 'Todos'], ...['borrador', 'pendiente', 'vencida', 'pagada', 'anulada'].map((x) => [x, x])], estado);
  const filtroCliente = selector('cliente', [['', 'Todos'], ...clientes.map((c) => [String(c.id), c.nombre || c.email])], clienteId);
  const aplicar = () => {
    const p = new URLSearchParams();
    if (filtroEstado.value) p.set('estado', filtroEstado.value);
    if (filtroCliente.value) p.set('cliente', filtroCliente.value);
    ir(`#facturas${p.toString() ? `?${p}` : ''}`);
  };
  filtroEstado.addEventListener('change', aplicar);
  filtroCliente.addEventListener('change', aplicar);
  vista.replaceChildren(
    cabecera('Facturas', boton('Nueva factura', 'primary sm', () => ir('#factura/nueva'))),
    el('div', { class: 'filtros' }, campo('estado', filtroEstado), campo('cliente', filtroCliente)),
    panel(null, tablaFacturas(facturas)));
}

function filaLinea(l, servicios, monedaActual, alCambiar) {
  const desc = el('input', { value: l.descripcion || '', maxlength: 300, required: true });
  const cant = el('input', { value: l.cantidad != null ? String(l.cantidad) : '1', inputmode: 'decimal' });
  const precio = el('input', { value: l.precio_unitario != null ? aTextoImporte(l.precio_unitario, monedaActual()) : '', inputmode: 'decimal' });
  const serv = el('select');
  const quitar = boton('✕', 'ghost sm', () => { fila.remove(); alCambiar(); });
  quitar.setAttribute('aria-label', 'Quitar línea');
  const fila = el('div', { class: 'linea' }, campo('descripción', desc), campo('cantidad', cant), campo('precio unitario', precio), campo('servicio', serv), quitar);

  fila.actualizarServicios = (lista) => {
    const actual = serv.value || (l.servicio_id ? String(l.servicio_id) : '');
    serv.replaceChildren(el('option', { value: '' }, '— ninguno —'),
      ...lista.map((s) => el('option', { value: String(s.id), selected: String(s.id) === actual }, s.nombre)));
  };
  fila.actualizarServicios(servicios);
  serv.addEventListener('change', () => {
    const s = fila.servicios?.find((x) => String(x.id) === serv.value);
    if (s) {
      if (!desc.value.trim()) desc.value = s.nombre;
      precio.value = aTextoImporte(s.precio, s.moneda);
    }
    alCambiar();
  });
  fila.servicios = servicios;
  cant.addEventListener('input', alCambiar);
  precio.addEventListener('input', alCambiar);
  fila.leer = () => ({ descripcion: desc.value, cantidad: cant.value, precio_unitario: precio.value, servicio_id: serv.value || null });
  fila.importe = () => {
    const c = Number(String(cant.value).trim().replace(',', '.'));
    const p = aCentimos(precio.value, monedaActual());
    return Number.isFinite(c) && p !== null ? Math.round(c * p) : null;
  };
  return fila;
}

async function vistaFactura(arg, arg2) {
  if (arg === 'nueva') return editorFactura(null, arg2 || '');
  const { factura } = await api('GET', `/api/admin/facturas/${arg}`);
  if (factura.estado === 'borrador') return editorFactura(factura);
  return fichaFactura(factura);
}

async function editorFactura(f, clientePreseleccionado = '') {
  const { clientes } = await api('GET', '/api/admin/clientes');
  if (!clientes.length) {
    vista.replaceChildren(cabecera('Nueva factura'), panel(null, el('p', { class: 'vacio' }, 'Primero crea un cliente.'), enlace('#clientes/nuevo', 'Crear cliente →')));
    return;
  }
  const msg = el('div', { class: 'msg izq' });
  const selCliente = selector('cliente_id', clientes.map((c) => [String(c.id), `${c.nombre || c.email}${c.empresa ? ` · ${c.empresa}` : ''}`]),
    f ? f.cliente_id : (clientePreseleccionado || clientes[0].id));
  const selMoneda = selector('moneda', opcionesLista(opciones.monedas), f?.moneda || 'CLP');
  const emision = el('input', { name: 'fecha_emision', type: 'date', value: f?.fecha_emision || hoyLocal() });
  const vencimiento = el('input', { name: 'fecha_vencimiento', type: 'date', value: f?.fecha_vencimiento || hoyLocal(15), required: true });
  const notas = el('textarea', { name: 'notas', value: f?.notas || '', maxlength: 2000, placeholder: 'Datos de transferencia, condiciones… (el cliente las ve)' });
  const lineas = el('div', { class: 'lineas' });
  const total = el('div', { class: 'total-editor' });
  let servicios = [];

  const recalcular = () => {
    let suma = 0;
    let valido = true;
    for (const fila of lineas.children) {
      const i = fila.importe();
      if (i === null) valido = false;
      else suma += i;
    }
    total.textContent = valido ? `Total: ${dinero(suma, selMoneda.value)}` : 'Total: revisa las cantidades y precios';
  };
  const monedaActual = () => selMoneda.value;
  const anadirLinea = (l = {}) => { lineas.append(filaLinea(l, servicios, monedaActual, recalcular)); recalcular(); };

  async function cargarServicios() {
    const r = await api('GET', `/api/admin/servicios?cliente_id=${encodeURIComponent(selCliente.value)}`);
    servicios = r.servicios.filter((s) => s.estado !== 'cancelado');
    for (const fila of lineas.children) { fila.servicios = servicios; fila.actualizarServicios(servicios); }
  }
  selCliente.addEventListener('change', () => cargarServicios().catch((e) => mensaje(msg, e.message)));
  selMoneda.addEventListener('change', recalcular);

  await cargarServicios();
  (f?.lineas?.length ? f.lineas : [{}]).forEach(anadirLinea);

  const guardar = async (emitir) => {
    const cuerpo = {
      cliente_id: selCliente.value, moneda: selMoneda.value, fecha_emision: emision.value, fecha_vencimiento: vencimiento.value,
      notas: notas.value, lineas: [...lineas.children].map((fila) => fila.leer()), emitir,
    };
    if (emitir && !confirm('Al emitir se asigna el número correlativo y el cliente podrá verla. ¿Continuar?')) return;
    try {
      const r = f ? await api('PUT', `/api/admin/facturas/${f.id}`, cuerpo) : await api('POST', '/api/admin/facturas', cuerpo);
      if (location.hash === `#factura/${r.factura.id}`) await enrutar();
      else ir(`#factura/${r.factura.id}`);
    } catch (e) {
      mensaje(msg, e.message);
    }
  };

  vista.replaceChildren(
    cabecera(f ? 'Editar borrador' : 'Nueva factura', enlace('#facturas', '← Facturas')),
    panel(null,
      el('p', { class: 'hint' }, 'Los borradores no tienen número ni los ve el cliente. Al emitir se asigna el siguiente número correlativo.'),
      el('div', { class: 'form-grid' },
        campo('cliente', selCliente), campo('moneda', selMoneda),
        campo('fecha de emisión', emision), campo('vencimiento', vencimiento)),
      el('h3', {}, 'Líneas'),
      lineas,
      boton('+ Añadir línea', 'ghost sm', () => anadirLinea()),
      total,
      campo('notas', notas, { full: true }),
      msg,
      el('div', { class: 'acciones' },
        boton('Guardar borrador', 'ghost', () => guardar(false)),
        boton('Guardar y emitir', 'primary', () => guardar(true)),
        f ? el('a', { class: 'btn ghost', href: `/portal/factura.html?id=${f.id}` }, 'Vista previa') : null,
        f ? boton('Borrar borrador', 'danger', () => {
          if (!confirm('¿Borrar este borrador?')) return;
          accion(msg, async () => { await api('DELETE', `/api/admin/facturas/${f.id}`); ir('#facturas'); }, { recargar: false });
        }) : null)));
}

function fichaFactura(f) {
  const pendiente = f.estado === 'pendiente' || f.estado === 'vencida';
  const msg = el('div', { class: 'msg izq' });
  const bloques = [
    cabecera(`Factura ${f.numero_texto}`,
      el('a', { class: 'btn ghost sm', href: `/portal/factura.html?id=${f.id}` }, 'Ver / imprimir'),
      enlace('#facturas', '← Facturas')),
    el('div', { class: 'stats' },
      tarjeta('Estado', etiqueta(f.estado)),
      tarjeta('Cliente', nombreCliente(f), { detalle: f.cliente_email }),
      tarjeta('Total', dinero(f.total, f.moneda), { detalle: `emitida el ${fecha(f.fecha_emision)}` }),
      tarjeta('Pendiente', dinero(f.saldo, f.moneda), { tono: f.estado === 'vencida' ? 'bad' : f.saldo ? 'warn' : 'ok', detalle: `vence el ${fecha(f.fecha_vencimiento)}` })),
    panel('Líneas', tabla(
      [{ titulo: 'Descripción' }, { titulo: 'Cantidad', clase: 'num' }, { titulo: 'Precio', clase: 'num' }, { titulo: 'Importe', clase: 'num' }],
      f.lineas.map((l) => [l.descripcion, String(l.cantidad).replace('.', ','), dinero(l.precio_unitario, f.moneda), dinero(l.importe, f.moneda)]))),
  ];

  if (pendiente) {
    // Registrar un pago (parcial o total) o marcar como pagada por el saldo.
    const formPago = el('form', { novalidate: true },
      el('div', { class: 'form-grid' },
        campo(`importe (${f.moneda})`, el('input', { name: 'importe', value: aTextoImporte(f.saldo, f.moneda), inputmode: 'decimal' })),
        campo('fecha', el('input', { name: 'fecha', type: 'date', value: hoyLocal() })),
        campo('método', selector('metodo', opcionesLista(opciones.metodos_pago, METODOS), 'transferencia')),
        campo('referencia', el('input', { name: 'referencia', maxlength: 120, placeholder: 'Nº de operación, comprobante…' })),
        campo('nota (visible para el cliente)', el('textarea', { name: 'nota', maxlength: 500 }), { full: true })),
      el('div', { class: 'acciones' },
        el('button', { class: 'btn primary', type: 'submit' }, 'Registrar pago'),
        boton('Marcar como pagada (por el saldo)', 'ghost', () => {
          const d = leerFormulario(formPago);
          accion(msg, () => api('POST', `/api/admin/facturas/${f.id}/pagada`, { fecha: d.fecha, metodo: d.metodo, referencia: d.referencia, nota: d.nota }));
        })));
    formPago.addEventListener('submit', (e) => {
      e.preventDefault();
      accion(msg, () => api('POST', '/api/admin/pagos', { ...leerFormulario(formPago), factura_id: f.id }));
    });
    bloques.push(panel('Registrar pago', formPago, msg));

    const msgEdicion = el('div', { class: 'msg izq' });
    const formEdicion = el('form', { novalidate: true },
      el('div', { class: 'form-grid' },
        campo('vencimiento', el('input', { name: 'fecha_vencimiento', type: 'date', value: f.fecha_vencimiento })),
        campo('notas', el('textarea', { name: 'notas', value: f.notas, maxlength: 2000 }), { full: true })),
      msgEdicion,
      el('div', { class: 'acciones' },
        el('button', { class: 'btn ghost', type: 'submit' }, 'Guardar cambios'),
        boton('Anular factura', 'danger', () => {
          if (!confirm('¿Anular esta factura? Conserva su número pero deja de contar como pendiente.')) return;
          accion(msgEdicion, () => api('POST', `/api/admin/facturas/${f.id}/anular`));
        })));
    formEdicion.addEventListener('submit', (e) => {
      e.preventDefault();
      accion(msgEdicion, () => api('PUT', `/api/admin/facturas/${f.id}`, leerFormulario(formEdicion)));
    });
    bloques.push(panel('Vencimiento y notas', el('p', { class: 'hint' }, 'Una factura emitida solo admite cambios de vencimiento y notas. Para corregir importes, anúlala y emite otra.'), formEdicion));
  } else if (f.notas) {
    bloques.push(panel('Notas', el('p', { class: 'notas' }, f.notas)));
  }

  bloques.push(panel('Pagos de esta factura', tablaPagos(
    f.pagos.map((p) => ({ ...p, factura_id: f.id, numero_texto: f.numero_texto, moneda: f.moneda })), { conCliente: false })));
  vista.replaceChildren(...bloques);
}

// ===================================================================== pagos y cuenta
async function vistaPagos() {
  const { pagos } = await api('GET', '/api/admin/pagos');
  vista.replaceChildren(cabecera('Pagos'),
    panel(null, el('p', { class: 'hint' }, 'Para registrar un pago, abre la factura correspondiente.'), tablaPagos(pagos)));
}

// ===================================================================== cuentas de administrador
// ===================================================================== catálogo de servicios
async function vistaCatalogo() {
  const { catalogo } = await api('GET', '/api/admin/catalogo');
  const zona = el('div');
  const abrir = (item = {}) => { zona.replaceChildren(formCatalogo(item, catalogo)); zona.scrollIntoView({ behavior: 'smooth' }); };

  const grupos = [...new Set(catalogo.map((c) => c.grupo))];
  const bloques = grupos.map((g) => panel(g || 'Sin grupo', el('div', { class: 'tabla-catalogo' }, tabla(
    [{ titulo: 'Servicio' }, { titulo: 'Periodicidad' }, { titulo: 'Precio sugerido', clase: 'num' }, { titulo: '' }],
    catalogo.filter((c) => c.grupo === g).map((c) => [
      [c.nombre, c.activo ? null : [' ', el('span', { class: 'badge pendiente' }, 'oculto')],
        c.descripcion ? el('span', { class: 'sub' }, c.descripcion) : null],
      PERIODICIDAD[c.periodicidad] || c.periodicidad,
      c.precio === null ? '—' : dinero(c.precio, c.moneda),
      el('div', { class: 'acciones' },
        boton('Editar', 'ghost sm', () => abrir(c)),
        boton('Duplicar', 'ghost sm', () => abrir({ ...c, id: undefined, nombre: `${c.nombre} (copia)` })),
        boton('Borrar', 'ghost sm', () => {
          if (!confirm(`¿Borrar "${c.nombre}" del catálogo? Los servicios ya asignados a clientes no cambian.`)) return;
          accion(null, () => api('DELETE', `/api/admin/catalogo/${c.id}`));
        })),
    ])))));

  vista.replaceChildren(
    cabecera('Catálogo de servicios', boton('Nuevo servicio', 'primary sm', () => abrir())),
    el('p', { class: 'hint' }, 'Plantillas para añadir servicios a tus clientes. Los ocultos no aparecen al elegir plantilla.'),
    zona,
    ...(bloques.length ? bloques : [panel(null, el('p', { class: 'vacio' }, 'El catálogo está vacío.'))]));
}

function formCatalogo(c, catalogo) {
  const msg = el('div', { class: 'msg izq' });
  const monedaActual = c.moneda || 'CLP';
  const listaGrupos = el('datalist', { id: 'grupos-catalogo' },
    [...new Set(catalogo.map((x) => x.grupo).filter(Boolean))].map((g) => el('option', { value: g })));
  const form = el('form', { novalidate: true },
    el('h3', {}, c.id ? `Editar: ${c.nombre}` : 'Nuevo servicio del catálogo'),
    el('div', { class: 'form-grid' },
      campo('nombre *', el('input', { name: 'nombre', value: c.nombre || '', maxlength: 150, required: true })),
      campo('grupo', el('input', { name: 'grupo', value: c.grupo || '', maxlength: 80, list: 'grupos-catalogo' }),
        { ayuda: 'Elige uno existente o escribe uno nuevo.' }),
      campo('periodicidad', selector('periodicidad', opcionesLista(opciones.periodicidades, PERIODICIDAD), c.periodicidad || 'unico')),
      campo('precio sugerido', el('input', {
        name: 'precio', value: c.precio === null || c.precio === undefined ? '' : aTextoImporte(c.precio, monedaActual), inputmode: 'decimal',
      }), { ayuda: 'Opcional. Sin puntos de miles: 15000 o 15000,50' }),
      campo('moneda', selector('moneda', opcionesLista(opciones.monedas), monedaActual)),
      campo('visible al elegir plantilla', selector('activo', [['si', 'Sí'], ['no', 'No (oculto)']], c.activo === false ? 'no' : 'si')),
      campo('descripción', el('textarea', { name: 'descripcion', value: c.descripcion || '', maxlength: 2000 }), { full: true })),
    listaGrupos,
    msg,
    el('div', { class: 'acciones' },
      el('button', { class: 'btn primary', type: 'submit' }, c.id ? 'Guardar cambios' : 'Añadir al catálogo'),
      boton('Cancelar', 'ghost', () => form.closest('.panel').remove())));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const datos = leerFormulario(form);
    datos.activo = datos.activo === 'si';
    accion(msg, () => (c.id ? api('PUT', `/api/admin/catalogo/${c.id}`, datos) : api('POST', '/api/admin/catalogo', datos)));
  });
  return el('div', { class: 'panel' }, form);
}

// ===================================================================== control total de cuentas (admin principal)
const ROLES_UI = [['admin', 'Administrador'], ['cliente', 'Cliente'], ['dev', 'Dev'], ['tutor', 'Tutor']];
const NOMBRE_ROL = Object.fromEntries(ROLES_UI);

function estadoAcceso(u) {
  if (!u.activo) return el('span', { class: 'badge cancelado' }, 'desactivada');
  if (!u.tiene_clave) return el('span', { class: 'badge pendiente' }, 'invitada');
  if (!u.verificado) return el('span', { class: 'badge pendiente' }, 'sin confirmar');
  return el('span', { class: 'badge activo' }, 'activa');
}

// Campos extra para cuentas de dev (alias y nacimiento), visibles solo si el rol elegido es dev.
function camposDev(selRol, { mostrar = true, checkDev = null } = {}) {
  const caja = el('div', { class: 'form-grid' },
    campo('alias del dev *', el('input', { name: 'alias', maxlength: 30 })),
    campo('fecha de nacimiento *', el('input', { name: 'fecha_nacimiento', type: 'date' })),
    campo('estado del dev', selector('estado_dev', [['aprobado', 'aprobado'], ['postulando', 'postulando']], 'aprobado')));
  const actualizar = () => caja.classList.toggle('oculto', !(mostrar && (selRol.value === 'dev' || checkDev?.checked)));
  selRol.addEventListener('change', actualizar);
  checkDev?.addEventListener('change', actualizar);
  actualizar();
  return caja;
}

function casillasRoles(selRol, actuales, tieneFichaDev) {
  const casillas = Object.fromEntries(['cliente', 'dev', 'tutor'].map((r) => [r, el('input', { type: 'checkbox', value: r, checked: actuales.includes(r) })]));
  const textoDev = el('span', {});
  const etiquetas = Object.fromEntries(Object.entries(casillas).map(([r, c]) => [r, el('label', { class: 'check' }, c, r === 'dev' ? textoDev : ` ${NOMBRE_ROL[r]}`)]));
  const ayuda = el('p', { class: 'hint' });
  const caja = el('div', {}, el('div', { class: 'roles-extra' }, Object.values(etiquetas)), ayuda);
  const actualizar = () => {
    const principal = selRol.value;
    const admin = principal === 'admin';
    for (const [r, l] of Object.entries(etiquetas)) l.classList.toggle('oculto', r === principal || (admin && (r !== 'dev' || tieneFichaDev)));
    textoDev.textContent = admin ? ' Crear su ficha de dev (alias y correo @furbytes.xyz)' : ' Dev';
    ayuda.textContent = admin ? 'Un administrador ya entra a todos los portales (cliente, dev y tutor).' : 'Roles extra además del principal: podrá entrar a cada uno de esos portales.';
  };
  selRol.addEventListener('change', actualizar);
  actualizar();
  return {
    caja, checkDev: casillas.dev,
    valor: () => Object.entries(casillas).filter(([r, c]) => c.checked && !etiquetas[r].classList.contains('oculto')).map(([r]) => r),
  };
}

async function vistaCuentas() {
  const { soy_principal: soyPrincipal, principal } = await api('GET', '/api/admin/principal');
  if (!soyPrincipal) return vistaCuentasAdmins(principal);
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const rol = params.get('rol') || '';
  const q = params.get('q') || '';
  const { usuarios, conteo } = await api('GET', `/api/admin/usuarios?${new URLSearchParams({ ...(rol ? { rol } : {}), ...(q ? { q } : {}) })}`);

  const selFiltro = selector('rol', [['', `Todas (${Object.values(conteo).reduce((a, b) => a + b, 0)})`], ...ROLES_UI.map(([v, t]) => [v, `${t} (${conteo[v] || 0})`])], rol);
  const buscar = el('input', { type: 'search', placeholder: 'Buscar nombre, correo, alias…', value: q });
  const filtrar = () => {
    const p = new URLSearchParams();
    if (selFiltro.value) p.set('rol', selFiltro.value);
    if (buscar.value.trim()) p.set('q', buscar.value.trim());
    ir(`#cuentas${p.toString() ? `?${p}` : ''}`);
  };
  selFiltro.addEventListener('change', filtrar);
  buscar.addEventListener('keydown', (e) => { if (e.key === 'Enter') filtrar(); });

  // Alta completa
  const zona = el('div');
  const msg = el('div', { class: 'msg izq' });
  const selRol = selector('rol', ROLES_UI, 'cliente');
  const rolesAlta = casillasRoles(selRol, [], false);
  const form = el('form', { novalidate: true, autocomplete: 'off' },
    el('div', { class: 'form-grid' },
      campo('rol *', selRol),
      campo('nombre *', el('input', { name: 'nombre', maxlength: 120 })),
      campo('correo *', el('input', { name: 'email', type: 'email', maxlength: 254 })),
      campo('empresa', el('input', { name: 'empresa', maxlength: 120 })),
      campo('teléfono', el('input', { name: 'telefono', maxlength: 40 })),
      campo('contraseña', el('input', { name: 'password', type: 'password', autocomplete: 'new-password', minlength: 10 }),
        { ayuda: 'Opcional. Si la pones, la cuenta queda lista y confirmada. Si la dejas vacía, se genera un enlace de invitación.' })),
    campo('roles adicionales', rolesAlta.caja, { full: true }),
    camposDev(selRol, { checkDev: rolesAlta.checkDev }),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'enviar_correo', checked: true }), ' Enviar la invitación por correo (si no pones contraseña)'),
    msg,
    el('div', { class: 'acciones' }, boton('Crear cuenta', 'primary', null, 'submit')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = leerFormulario(form);
    d.enviar_correo = form.enviar_correo.checked;
    d.roles_extra = rolesAlta.valor();
    if (!d.password) delete d.password;
    try {
      const r = await api('POST', '/api/admin/usuarios', d);
      zona.replaceChildren(panel(`Cuenta creada: ${r.cuenta.email}`,
        r.enlace ? cajaEnlace(r.enlace, r.correo_enviado) : el('p', {}, 'La cuenta ya puede iniciar sesión con la contraseña que pusiste.'),
        el('div', { class: 'acciones' }, boton('Abrir la cuenta', 'primary sm', () => ir(`#usuario/${r.cuenta.id}`)), boton('Volver a la lista', 'ghost sm', () => enrutar()))));
      zona.scrollIntoView({ behavior: 'smooth' });
    } catch (error) { mensaje(msg, error.message); }
  });
  const plegable = el('details', { class: 'panel-plegable' }, el('summary', {}, 'Crear cuenta'), form);

  vista.replaceChildren(
    cabecera('Cuentas', selFiltro, buscar),
    el('p', { class: 'hint' }, 'Eres el administrador principal: controlas todas las cuentas del sitio.'),
    zona, plegable,
    panel(null, tabla(
      [{ titulo: 'Cuenta' }, { titulo: 'Rol' }, { titulo: 'Acceso' }, { titulo: 'Sesiones' }, { titulo: 'Creada' }],
      usuarios.map((u) => [
        [enlace(`#usuario/${u.id}`, u.nombre || u.email), el('span', { class: 'sub' }, u.email),
          u.principal ? el('span', { class: 'sub' }, '★ principal') : null],
        [NOMBRE_ROL[u.rol] || u.rol, u.roles_extra.length ? el('span', { class: 'sub' }, `+ ${u.roles_extra.map((r) => NOMBRE_ROL[r]).join(', ')}`) : null, u.dev_alias ? el('span', { class: 'sub' }, `${u.dev_alias} · ${u.dev_estado}`) : null],
        estadoAcceso(u), String(u.sesiones_activas), diaLocal(u.creado_en)]),
      'No hay cuentas con ese filtro.')));
}

async function vistaUsuario(id) {
  const { cuenta: u } = await api('GET', `/api/admin/usuarios/${encodeURIComponent(id)}`);
  const yo = u.id === usuario.id;
  const ruta = `/api/admin/usuarios/${u.id}`;

  // Datos y configuración
  const msg = el('div', { class: 'msg izq' });
  const selRol = selector('rol', ROLES_UI, u.rol);
  if (yo) selRol.disabled = true;
  const rolesFicha = casillasRoles(selRol, u.roles_extra, Boolean(u.dev));
  const form = el('form', { novalidate: true },
    el('div', { class: 'form-grid' },
      campo('rol', selRol, { ayuda: yo ? 'No puedes cambiar tu propio rol.' : 'Cambiarlo cierra sus sesiones.' }),
      campo('nombre *', el('input', { name: 'nombre', value: u.nombre, maxlength: 120 })),
      campo('correo *', el('input', { name: 'email', type: 'email', value: u.email, maxlength: 254 })),
      campo('empresa', el('input', { name: 'empresa', value: u.empresa, maxlength: 120 })),
      campo('RUT', el('input', { name: 'rut', value: u.rut, maxlength: 20 })),
      campo('teléfono', el('input', { name: 'telefono', value: u.telefono, maxlength: 40 })),
      campo('dirección', el('input', { name: 'direccion', value: u.direccion, maxlength: 300 }), { full: true }),
      campo('notas internas', el('textarea', { name: 'notas_admin', rows: 3, maxlength: 2000 }, u.notas_admin || ''), { full: true })),
    campo('roles adicionales', rolesFicha.caja, { full: true }),
    camposDev(selRol, { mostrar: !u.dev, checkDev: rolesFicha.checkDev }),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'activo', checked: u.activo, disabled: yo }), ' Cuenta activa (desactivarla cierra sus sesiones)'),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'verificado', checked: u.verificado }), ' Correo confirmado'),
    msg, el('div', { class: 'acciones' }, boton('Guardar', 'primary', null, 'submit')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = leerFormulario(form);
    d.rol = selRol.value;
    d.activo = yo ? true : form.activo.checked;
    d.verificado = form.verificado.checked;
    d.roles_extra = rolesFicha.valor();
    if (d.rol !== u.rol && !confirm(`¿Cambiar el rol de ${u.email} de ${NOMBRE_ROL[u.rol]} a ${NOMBRE_ROL[d.rol]}? Se cerrarán sus sesiones.`)) return;
    accion(msg, () => api('PUT', ruta, d), { exito: 'Guardado.' });
  });

  // Acceso
  const msgAcceso = el('div', { class: 'msg izq' });
  const zonaEnlace = el('div');
  const clave = el('input', { type: 'password', autocomplete: 'new-password', minlength: 10, placeholder: 'mínimo 10 caracteres' });
  const acceso = panel('Acceso',
    el('dl', { class: 'dl' },
      el('dt', {}, 'estado'), el('dd', {}, estadoAcceso(u)),
      el('dt', {}, 'contraseña'), el('dd', {}, u.tiene_clave ? 'definida' : 'sin contraseña (invitación pendiente)'),
      el('dt', {}, 'sesiones activas'), el('dd', {}, String(u.sesiones_activas)),
      el('dt', {}, 'último inicio'), el('dd', {}, u.ultima_sesion ? fechaHora(u.ultima_sesion) : '—'),
      el('dt', {}, 'creada'), el('dd', {}, fechaHora(u.creado_en))),
    yo ? el('p', { class: 'hint' }, 'Tu propia contraseña se cambia en "Mi cuenta".') : el('div', {},
      campo('fijar contraseña nueva', clave, { ayuda: 'Se aplica al instante, confirma el correo y cierra todas sus sesiones. Comunícasela por un canal seguro.' }),
      el('div', { class: 'acciones' },
        boton('Fijar contraseña', 'primary sm', () => {
          if (clave.value.length < 10) return mensaje(msgAcceso, 'La contraseña debe tener al menos 10 caracteres.');
          accion(msgAcceso, () => api('POST', `${ruta}/clave`, { password: clave.value }), { exito: 'Contraseña fijada.' });
        }),
        u.activo ? boton(u.tiene_clave ? 'Enlace de restablecimiento' : 'Reenviar invitación', 'ghost sm', async () => {
          try {
            const r = await api('POST', `${ruta}/enlace`, {});
            zonaEnlace.replaceChildren(cajaEnlace(r.enlace, r.correo_enviado));
          } catch (error) { mensaje(msgAcceso, error.message); }
        }) : null,
        u.sesiones_activas ? boton('Cerrar sus sesiones', 'ghost sm', () => accion(msgAcceso, () => api('POST', `${ruta}/cerrar-sesiones`, {}), { exito: 'Sesiones cerradas.' })) : null)),
    msgAcceso, zonaEnlace);

  // Configuración propia del rol
  const relacionado = [];
  if (u.rol === 'cliente') {
    relacionado.push(panel('Como cliente',
      el('p', {}, `${u.resumen.servicios} servicio(s) · ${u.resumen.facturas} factura(s) · ${u.resumen.casos} caso(s)`),
      el('div', { class: 'acciones' }, boton('Abrir ficha de cliente', 'ghost sm', () => ir(`#cliente/${u.id}`)))));
  }
  if (u.dev) {
    relacionado.push(panel('Como dev',
      el('p', {}, `Alias ${u.dev.alias} · `, etiqueta(u.dev.estado), u.dev.correo_alias ? ` · correo ${u.dev.correo_alias}@furbytes.xyz (${u.dev.correo_estado})` : ''),
      el('div', { class: 'acciones' }, boton('Abrir ficha de dev (límites, %, correo)', 'ghost sm', () => ir(`#dev/${u.id}`)))));
  }
  if (u.rol === 'tutor') {
    relacionado.push(panel('Como tutor', u.supervisados.length
      ? el('div', {}, u.supervisados.map((s) => el('div', {}, enlace(`#dev/${s.id}`, s.alias))))
      : el('p', { class: 'vacio' }, 'No supervisa a nadie.')));
  }

  // Zona delicada
  const msgPeligro = el('div', { class: 'msg izq' });
  const peligro = yo ? null : panel('Zona delicada',
    u.rol === 'admin' && u.activo && !u.principal ? el('div', { class: 'acciones' },
      boton('Hacerlo administrador principal', 'ghost sm', () => {
        if (!confirm(`¿Traspasar el rol de administrador principal a ${u.email}? Dejarás de poder controlar las cuentas.`)) return;
        accion(msgPeligro, async () => { await api('PUT', `${ruta}/principal`, {}); ir('#cuentas'); });
      })) : null,
    el('p', { class: 'hint' }, 'Borrar elimina la cuenta y sus datos asociados (servicios, casos, sesiones). Si tiene facturas no se puede: desactívala.'),
    el('div', { class: 'acciones' }, boton('Borrar cuenta', 'danger sm', async () => {
      if (!confirm(`¿Borrar definitivamente la cuenta ${u.email}? No se puede deshacer.`)) return;
      try {
        await api('DELETE', ruta);
        ir('#cuentas');
      } catch (error) { mensaje(msgPeligro, error.message); }
    })), msgPeligro);

  const msgVer = el('div', { class: 'msg izq' });
  const entrarComo = async (escritura) => {
    if (escritura && !confirm(`¿Entrar como ${u.email} con lectura y escritura? Lo que hagas quedará hecho a su nombre (y registrado en Actividad).`)) return;
    try {
      const r = await api('POST', `/api/admin/ver-como/${u.id}`, { escritura });
      location.href = r.destino;
    } catch (error) { mensaje(msgVer, error.message); }
  };
  const verComo = u.rol === 'admin' || !u.activo ? null : panel('Ver su panel',
    el('p', { class: 'hint' }, 'Entra a su portal tal como lo ve esta cuenta. Arriba tendrás un aviso con el modo y el botón para volver a la tuya.'),
    el('div', { class: 'acciones' },
      boton('Ver en solo lectura', 'primary sm', () => entrarComo(false)),
      boton('Entrar con lectura y escritura', 'ghost sm', () => entrarComo(true))),
    msgVer);

  vista.replaceChildren(...[
    cabecera(u.nombre || u.email, enlace('#cuentas', '← Cuentas')),
    u.principal ? el('p', { class: 'hint' }, '★ Administrador principal') : null,
    verComo, panel('Datos y configuración', form), acceso, ...relacionado, peligro,
  ].filter(Boolean));
}

async function vistaCuentasAdmins(principal) {
  const { cuentas } = await api('GET', '/api/admin/cuentas');
  const zona = el('div');
  const msgNuevo = el('div', { class: 'msg izq' });
  const formNuevo = el('form', { novalidate: true },
    el('div', { class: 'form-grid' },
      campo('nombre *', el('input', { name: 'nombre', maxlength: 120, required: true })),
      campo('correo *', el('input', { name: 'email', type: 'email', maxlength: 254, required: true }))),
    msgNuevo,
    el('div', { class: 'acciones' }, el('button', { class: 'btn primary', type: 'submit' }, 'Crear administrador')));
  formNuevo.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('POST', '/api/admin/cuentas', leerFormulario(formNuevo));
      zona.replaceChildren(panel(`Administrador creado: ${r.cuenta.email}`, cajaEnlace(r.enlace, r.correo_enviado),
        el('div', { class: 'acciones' }, boton('Volver a la lista', 'ghost sm', () => enrutar()))));
      zona.scrollIntoView({ behavior: 'smooth' });
    } catch (error) {
      mensaje(msgNuevo, error.message);
    }
  });

  const filas = cuentas.map((a) => [
    [a.nombre || a.email, a.soy_yo ? el('span', { class: 'sub' }, 'tú') : null],
    a.email,
    !a.activo ? etiqueta('cancelado') : a.tiene_clave ? etiqueta('activo') : el('span', { class: 'badge pendiente' }, 'invitado'),
    el('div', { class: 'acciones' },
      boton('Editar', 'ghost sm', () => {
        zona.replaceChildren(panelEditarAdmin(a));
        zona.scrollIntoView({ behavior: 'smooth' });
      }),
      a.activo ? boton(a.tiene_clave ? 'Enlace de restablecimiento' : 'Reenviar invitación', 'ghost sm', async () => {
        try {
          const r = await api('POST', `/api/admin/cuentas/${a.id}/enlace`);
          zona.replaceChildren(panel(`Enlace para ${a.email}`, cajaEnlace(r.enlace, r.correo_enviado)));
          zona.scrollIntoView({ behavior: 'smooth' });
        } catch (error) { alert(error.message); }
      }) : null,
      a.soy_yo ? null : boton(a.activo ? 'Desactivar' : 'Reactivar', 'ghost sm', () => {
        if (a.activo && !confirm(`¿Desactivar a ${a.email}? Se cerrarán sus sesiones y no podrá entrar.`)) return;
        accion(null, () => api('PUT', `/api/admin/cuentas/${a.id}`, { ...a, activo: !a.activo }));
      })),
  ]);

  vista.replaceChildren(
    cabecera('Cuentas de administrador'),
    panel('Administradores', tabla(
      [{ titulo: 'Nombre' }, { titulo: 'Correo' }, { titulo: 'Acceso' }, { titulo: '' }], filas, 'No hay administradores.')),
    zona,
    panel('Añadir administrador',
      el('p', { class: 'hint' }, 'Tendrá acceso completo al panel: clientes, servicios, facturas, pagos y cuentas. Se crea sin contraseña y recibe un enlace de invitación para elegirla.'),
      formNuevo));
}

// Editor de todos los datos de una cuenta de administrador (también la propia).
function panelEditarAdmin(a, { titulo = `Editar: ${a.nombre || a.email}`, conCancelar = true } = {}) {
  const contenedor = panel(titulo,
    a.soy_yo ? el('p', { class: 'hint' }, 'Si cambias tu correo, desde ahora inicias sesión con el nuevo.') : null,
    formCliente(a, {
      textoBoton: 'Guardar cambios',
      etiquetaNotas: 'notas internas',
      textoActivo: 'Cuenta activa (si la desactivas se cierran sus sesiones y no podrá entrar)',
      conActivo: !a.soy_yo,
      alGuardar: async (datos, msg) => {
        if (a.soy_yo) datos.activo = true;
        const r = await api('PUT', `/api/admin/cuentas/${a.id}`, datos);
        mensaje(msg, r.correo_cambiado ? 'Guardado. Los enlaces pendientes enviados al correo anterior ya no sirven.' : 'Guardado.', 'ok');
        if (!a.soy_yo) setTimeout(() => enrutar(), 900);
      },
    }),
    conCancelar ? el('div', { class: 'acciones' }, boton('Cerrar', 'ghost sm', () => contenedor.remove())) : null);
  return contenedor;
}

async function vistaCuenta() {
  const { cuentas } = await api('GET', '/api/admin/cuentas');
  const yo = cuentas.find((c) => c.soy_yo);
  vista.replaceChildren(cabecera('Mi cuenta'),
    yo ? panelEditarAdmin(yo, { titulo: 'Mis datos', conCancelar: false }) : null,
    panel('Cambiar contraseña', formularioClave()));
}

// ===================================================================== casos
const ESTADOS_CASO_UI = ['recibido', 'evaluacion', 'cotizado', 'aceptado', 'en_desarrollo', 'en_revision', 'entregado', 'cerrado', 'rechazado', 'cancelado'];
const ETIQ_CASO = { evaluacion: 'en evaluación', en_desarrollo: 'en desarrollo', en_revision: 'en revisión' };

async function vistaCasos() {
  const filtro = new URLSearchParams(location.hash.split('?')[1] || '').get('estado') || '';
  const { casos, conteo } = await api('GET', `/api/admin/casos${filtro ? `?estado=${encodeURIComponent(filtro)}` : ''}`);
  const sel = selector('estado', [['', 'Todos'], ...ESTADOS_CASO_UI.map((e) => [e, `${ETIQ_CASO[e] || e} (${conteo[e] || 0})`])], filtro);
  sel.addEventListener('change', () => ir(sel.value ? `#casos?estado=${sel.value}` : '#casos'));
  const porAtender = (conteo.recibido || 0) + (conteo.aceptado || 0) + (conteo.en_revision || 0);
  vista.replaceChildren(
    cabecera('Casos', sel),
    el('div', { class: 'stats' },
      tarjeta('Por atender', String(porAtender), { tono: porAtender ? 'warn' : 'ok', detalle: 'recibidos, aceptados sin asignar y entregas por revisar' }),
      tarjeta('En desarrollo', String((conteo.en_desarrollo || 0) + (conteo.en_revision || 0))),
      tarjeta('Entregados', String(conteo.entregado || 0))),
    panel(null, tabla(
      [{ titulo: 'Caso' }, { titulo: 'Cliente' }, { titulo: 'Estado' }, { titulo: 'Asignado' }, { titulo: 'Actualizado' }, { titulo: 'Precio', clase: 'num' }],
      casos.map((c) => [enlace(`#caso/${c.id}`, `#${c.id} · ${c.titulo}`), nombreCliente(c), etiqueta(c.estado),
        c.asignado_a ? (c.asignado_alias || c.asignado_nombre || '—') : '—', diaLocal(c.actualizado_en),
        c.precio === null ? '—' : dinero(c.precio, c.moneda)]),
      'No hay casos todavía. Los clientes los envían desde su portal.')));
}

async function vistaCaso(id) {
  const d = await api('GET', `/api/admin/casos/${encodeURIComponent(id)}`);
  const c = d.caso;
  const enMarcha = ['aceptado', 'en_desarrollo', 'en_revision'].includes(c.estado);
  const bloques = [cabecera(`#${c.id} · ${c.titulo}`, enlace('#casos', '← Casos')),
    panel('Estado', pasosCaso(c.estado), el('p', {}, etiqueta(c.estado),
      c.asignado_a ? ` · asignado a ${c.asignado_alias || c.asignado_nombre}${c.asignado_rol === 'admin' ? ' (furbytes)' : ''}` : ' · sin asignar'))];

  // Solicitud del cliente
  bloques.push(panel('Solicitud', el('dl', { class: 'dl' },
    el('dt', {}, 'cliente'), el('dd', {}, enlace(`#cliente/${c.cliente_id}`, nombreCliente(c)), ` · ${c.cliente_email}`),
    el('dt', {}, 'tipo'), el('dd', {}, c.tipo || '—'),
    el('dt', {}, 'presupuesto'), el('dd', {}, c.presupuesto || '—'),
    el('dt', {}, 'fecha límite'), el('dd', {}, c.plazo ? fecha(c.plazo) : '—'),
    el('dt', {}, 'enlaces'), el('dd', {}, listaEnlaces(c.enlaces)),
    el('dt', {}, 'recibido'), el('dd', {}, fechaHora(c.creado_en))),
  el('p', { class: 'texto-largo' }, c.descripcion)));

  // Cotización
  if (['recibido', 'evaluacion', 'cotizado'].includes(c.estado)) {
    const msg = el('div', { class: 'msg izq' });
    const mon = c.moneda || 'CLP';
    const form = el('form', { novalidate: true },
      el('div', { class: 'form-grid' },
        campo('precio *', el('input', { name: 'precio', inputmode: 'decimal', value: c.precio === null ? '' : aTextoImporte(c.precio, mon) })),
        campo('moneda', selector('moneda', opcionesLista(opciones.monedas), mon)),
        campo('entrega estimada', el('input', { name: 'entrega_estimada', type: 'date', value: c.entrega_estimada || '' })),
        campo('detalle para el cliente *', el('textarea', { name: 'cotizacion', rows: 5, maxlength: 5000 }, c.cotizacion || ''), { full: true })),
      msg, el('div', { class: 'acciones' }, boton(c.estado === 'cotizado' ? 'Actualizar cotización' : 'Enviar cotización', 'primary', null, 'submit')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      accion(msg, () => api('POST', `/api/admin/casos/${c.id}/cotizar`, leerFormulario(form)));
    });
    bloques.push(panel(c.estado === 'cotizado' ? 'Cotización enviada (esperando respuesta del cliente)' : 'Cotizar', form));
  } else if (c.precio !== null) {
    bloques.push(panel('Cotización', el('dl', { class: 'dl' },
      el('dt', {}, 'precio'), el('dd', {}, dinero(c.precio, c.moneda)),
      el('dt', {}, 'entrega estimada'), el('dd', {}, c.entrega_estimada ? fecha(c.entrega_estimada) : '—'),
      el('dt', {}, 'pago al dev'), el('dd', {}, c.pago_dev === null ? '—' : dinero(c.pago_dev, c.moneda))),
    el('p', { class: 'texto-largo' }, c.cotizacion || '')));
  }

  // Asignación
  if (enMarcha) {
    const msg = el('div', { class: 'msg izq' });
    const selQuien = selector('usuario_id', [['', 'Elige…'], ...d.candidatos.map((x) => [String(x.id),
      `${x.tipo === 'admin' ? 'furbytes · ' : ''}${x.nombre}${x.tipo === 'dev' ? ` (${x.activos}/${x.max_casos}${x.menor ? ', menor' : ''})` : ''}${x.disponible ? '' : ` — ${x.motivo}`}`])],
    c.asignado_a ? String(c.asignado_a) : '');
    for (const o of selQuien.options) {
      const x = d.candidatos.find((k) => String(k.id) === o.value);
      if (x && !x.disponible) o.disabled = true;
    }
    const pago = el('input', { name: 'pago_dev', inputmode: 'decimal', value: c.pago_dev === null ? '' : aTextoImporte(c.pago_dev, c.moneda), placeholder: 'Automático según su %' });
    const form = el('form', { novalidate: true },
      el('div', { class: 'form-grid' },
        campo('asignar a', selQuien),
        campo(`pago al dev (${c.moneda})`, pago, { ayuda: 'Vacío: precio × porcentaje del dev. No aplica si lo tomas tú.' }),
        campo('instrucciones para el dev', el('textarea', { name: 'instrucciones_dev', rows: 4, maxlength: 5000 }, c.instrucciones_dev || ''), { full: true })),
      msg, el('div', { class: 'acciones' }, boton(c.asignado_a ? 'Reasignar / guardar' : 'Asignar', 'primary', null, 'submit')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const datos = leerFormulario(form);
      if (!datos.usuario_id) return mensaje(msg, 'Elige a quién asignarlo.');
      accion(msg, () => api('POST', `/api/admin/casos/${c.id}/asignar`, { ...datos, usuario_id: Number(datos.usuario_id) }));
    });
    bloques.push(panel('Asignación', form));
  }

  // Entregas del dev (revisión)
  if (d.entregas.length) {
    bloques.push(panel('Entregas del dev', ...d.entregas.map((e) => {
      const partes = [el('p', {}, etiqueta(e.estado), ` · ${e.dev_alias || '—'} · ${fechaHora(e.creado_en)}`),
        el('p', { class: 'texto-largo' }, e.nota),
        e.enlace ? el('p', {}, el('a', { href: e.enlace, target: '_blank', rel: 'noopener noreferrer' }, e.enlace)) : null,
        e.comentario ? el('p', { class: 'hint' }, `Revisión: ${e.comentario}`) : null];
      if (e.estado === 'pendiente') {
        const msg = el('div', { class: 'msg izq' });
        const coment = el('textarea', { rows: 3, maxlength: 3000, placeholder: 'Comentario (obligatorio si pides cambios)' });
        partes.push(campo('comentario', coment, { full: true }), msg, el('div', { class: 'acciones' },
          boton('Aprobar', 'primary sm', () => accion(msg, () => api('POST', `/api/admin/entregas/${e.id}/revisar`, { aprobar: true, comentario: coment.value }))),
          boton('Pedir cambios', 'ghost sm', () => accion(msg, () => api('POST', `/api/admin/entregas/${e.id}/revisar`, { aprobar: false, comentario: coment.value })))));
      }
      return el('div', { class: 'bloque-entrega' }, ...partes);
    })));
  }

  // Entregar al cliente
  if (enMarcha) {
    const msg = el('div', { class: 'msg izq' });
    const conFactura = el('input', { type: 'checkbox', name: 'crear_factura', checked: c.precio !== null && !c.factura_id });
    const form = el('form', { novalidate: true },
      campo('mensaje de entrega para el cliente *', el('textarea', { name: 'mensaje', rows: 5, maxlength: 5000, placeholder: 'Qué se entrega, enlaces, cómo usarlo…' }), { full: true }),
      el('label', { class: 'check' }, conFactura, ' Crear borrador de factura con el precio del caso'),
      msg, el('div', { class: 'acciones' }, boton('Entregar al cliente', 'primary', null, 'submit')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const datos = leerFormulario(form);
      accion(msg, async () => {
        const r = await api('POST', `/api/admin/casos/${c.id}/entregar`, { mensaje: datos.mensaje, crear_factura: conFactura.checked });
        if (r.factura_id) ir(`#factura/${r.factura_id}`);
      });
    });
    bloques.push(panel('Entregar al cliente', c.asignado_rol === 'dev' ? el('p', { class: 'hint' }, 'Requiere una entrega del dev aprobada. Se genera el pago pendiente al dev.') : null, form));
  } else if (c.estado === 'entregado') {
    bloques.push(panel('Entregado', el('p', { class: 'texto-largo' }, c.mensaje_entrega || ''),
      c.factura_id ? el('p', {}, enlace(`#factura/${c.factura_id}`, 'Ver factura')) : null,
      ...d.pago_dev.map((p) => el('p', { class: 'hint' }, `Pago al dev: ${dinero(p.monto, p.moneda)} · `, etiqueta(p.estado)))));
  }

  // Mensajes
  bloques.push(panel('Mensajes con el cliente', hiloMensajes(d.mensajes_cliente, {
    esMio: (m) => m.autor_rol === 'admin',
    enviar: async (texto) => (await api('POST', `/api/admin/casos/${c.id}/mensajes`, { canal: 'cliente', texto })).mensajes,
  })));
  if (c.asignado_rol === 'dev') {
    bloques.push(panel(`Mensajes con el dev (${c.asignado_alias})`, el('p', { class: 'hint' }, 'El cliente no ve este canal.'), hiloMensajes(d.mensajes_dev, {
      esMio: (m) => m.autor_rol === 'admin',
      enviar: async (texto) => (await api('POST', `/api/admin/casos/${c.id}/mensajes`, { canal: 'dev', texto })).mensajes,
    })));
  }

  // Edición / notas internas
  const msgEd = el('div', { class: 'msg izq' });
  const formEd = el('form', { novalidate: true },
    el('div', { class: 'form-grid' },
      campo('título', el('input', { name: 'titulo', value: c.titulo, maxlength: 150 }), { full: true }),
      campo('tipo', el('input', { name: 'tipo', value: c.tipo, maxlength: 80 })),
      campo('presupuesto', el('input', { name: 'presupuesto', value: c.presupuesto, maxlength: 80 })),
      campo('fecha límite', el('input', { name: 'plazo', type: 'date', value: c.plazo || '' })),
      campo('estado', selector('estado', ESTADOS_CASO_UI.map((e) => [e, ETIQ_CASO[e] || e]), c.estado), { ayuda: 'Cambio manual: úsalo solo para corregir.' }),
      campo('descripción', el('textarea', { name: 'descripcion', rows: 4, maxlength: 5000 }, c.descripcion), { full: true }),
      campo('enlaces', el('textarea', { name: 'enlaces', rows: 2 }, c.enlaces || ''), { full: true }),
      campo('notas internas', el('textarea', { name: 'notas_admin', rows: 3, maxlength: 3000 }, c.notas_admin || ''), { full: true, ayuda: 'Solo las ven los admins.' })),
    msgEd, el('div', { class: 'acciones' }, boton('Guardar', 'primary', null, 'submit')));
  formEd.addEventListener('submit', (e) => {
    e.preventDefault();
    accion(msgEd, () => api('PUT', `/api/admin/casos/${c.id}`, leerFormulario(formEd)));
  });
  bloques.push(el('details', { class: 'panel-plegable' }, el('summary', {}, 'Editar caso y notas internas'), formEd));
  vista.replaceChildren(...bloques);
}

// ===================================================================== devs
async function vistaDevs() {
  const { devs, menores_habilitados: menores } = await api('GET', '/api/admin/devs');
  const n = (e) => devs.filter((x) => x.estado === e).length;
  const correos = devs.filter((x) => x.correo_estado === 'solicitado').length;
  vista.replaceChildren(...[
    cabecera('Devs'),
    menores ? null : el('div', { class: 'aviso' }, 'Las postulaciones de menores de edad están desactivadas (MENORES_HABILITADOS=0) hasta revisar los aspectos legales.'),
    el('div', { class: 'stats' },
      tarjeta('Postulaciones', String(n('postulando')), { tono: n('postulando') ? 'warn' : null }),
      tarjeta('Aprobados', String(n('aprobado'))),
      tarjeta('Correos por activar', String(correos), { tono: correos ? 'warn' : null })),
    panel(null, tabla(
      [{ titulo: 'Dev' }, { titulo: 'Estado' }, { titulo: 'Edad' }, { titulo: 'Casos' }, { titulo: 'Correo @furbytes' }, { titulo: 'Por pagar', clase: 'num' }],
      devs.map((x) => [
        [enlace(`#dev/${x.id}`, x.alias), el('span', { class: 'sub' }, x.nombre)], etiqueta(x.estado),
        `${x.edad}${x.menor ? (x.consentimiento_en ? ' · tutor ✔' : ' · sin autorización') : ''}`,
        `${x.casos_activos}/${x.max_casos}`,
        [etiqueta(x.correo_estado), x.correo_furbytes ? el('span', { class: 'sub' }, x.correo_furbytes) : null],
        x.pago_pendiente.length ? importes(x.pago_pendiente.map((p) => ({ moneda: p.moneda, importe: p.total }))) : '—']),
      'Aún no hay devs. Pueden postular en /portal/postular.html')),
  ].filter(Boolean));
}

async function vistaDev(id) {
  const { dev: x, casos, pagos, dominio, cloudflare } = await api('GET', `/api/admin/devs/${encodeURIComponent(id)}`);
  const msg = el('div', { class: 'msg izq' });
  const form = el('form', { novalidate: true },
    el('div', { class: 'form-grid' },
      campo('alias', el('input', { name: 'alias', value: x.alias, maxlength: 32 })),
      campo('estado', selector('estado', [['postulando', 'postulando'], ['aprobado', 'aprobado'], ['rechazado', 'rechazado'], ['suspendido', 'suspendido']], x.estado)),
      campo('casos activos máximos', el('input', { name: 'max_casos', type: 'number', min: 0, max: 50, value: x.max_casos })),
      campo('horas por semana', el('input', { name: 'horas_semana', type: 'number', min: 0, max: 80, value: x.horas_semana })),
      campo('porcentaje para el dev', el('input', { name: 'porcentaje', type: 'number', min: 0, max: 100, value: x.porcentaje }), { ayuda: 'Del precio del caso; se usa para calcular su pago.' }),
      campo('cuenta', selector('activo', [['true', 'activa'], ['false', 'desactivada']], String(x.activo))),
      campo('notas internas', el('textarea', { name: 'notas_admin', rows: 3, maxlength: 3000 }, x.notas_admin || ''), { full: true })),
    msg, el('div', { class: 'acciones' }, boton('Guardar', 'primary', null, 'submit')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = leerFormulario(form);
    accion(msg, () => api('PUT', `/api/admin/devs/${x.id}`, { ...d, activo: d.activo === 'true', max_casos: Number(d.max_casos), horas_semana: Number(d.horas_semana), porcentaje: Number(d.porcentaje) }), { exito: 'Guardado.' });
  });

  // Correo @furbytes.xyz: automático con Cloudflare (si hay token) o manual
  const msgC = el('div', { class: 'msg izq' });
  const estadoCf = el('div', { class: 'hint' });
  if (cloudflare && x.correo_alias) {
    estadoCf.textContent = 'Consultando Cloudflare…';
    api('GET', `/api/admin/devs/${x.id}/correo/cloudflare`).then((r) => {
      if (r.error) return estadoCf.replaceChildren(el('span', { class: 'err' }, `Cloudflare: ${r.error}`));
      const e = r.estado;
      estadoCf.replaceChildren(el('dl', { class: 'dl' },
        el('dt', {}, 'regla en Cloudflare'), el('dd', {}, e.regla, e.reenvia_a ? ` → ${e.reenvia_a}` : ''),
        el('dt', {}, 'destino'), el('dd', {}, !e.destino_agregado ? 'no agregado' : e.destino_verificado ? 'confirmado ✓' : 'esperando que el dev confirme el correo de Cloudflare')));
    }).catch((e) => { estadoCf.textContent = e.message; });
  }
  const textoAyuda = cloudflare
    ? `Automático: al activar se agrega ${x.email} como destino en Cloudflare (le llega un correo para confirmarlo) y se crea la regla de reenvío. Desactivar apaga la regla y Quitar la borra.`
    : null;
  const aliasC = el('input', { value: x.correo_alias || x.alias, maxlength: 32 });
  const fijar = (estado) => accion(msgC, () => api('PUT', `/api/admin/devs/${x.id}/correo`, { alias: aliasC.value.trim().toLowerCase(), estado }));
  const correo = panel(`Correo @${dominio}`,
    el('p', {}, 'Estado: ', etiqueta(x.correo_estado), x.correo_furbytes ? ` · ${x.correo_furbytes}` : ''),
    textoAyuda ? el('p', { class: 'hint' }, textoAyuda) : el('p', { class: 'hint' }, `Antes de activarla, en Cloudflare → Email Routing de furbytes.xyz: 1) en "Direcciones de destino" agrega ${x.email} (Cloudflare le envía un correo para confirmarla); 2) en "Reglas de enrutamiento" crea ${aliasC.value || x.alias}@${dominio} → ${x.email}. Después pulsa Activar.`),
    estadoCf, campo('dirección', aliasC), msgC,
    el('div', { class: 'acciones' },
      x.correo_estado === 'activo' ? boton('Desactivar', 'ghost sm', () => fijar('desactivado')) : boton('Activar', 'primary sm', () => fijar('activo')),
      x.correo_estado !== 'sin_solicitar' ? boton('Quitar', 'ghost sm', () => fijar('sin_solicitar')) : null));

  vista.replaceChildren(...[
    cabecera(x.alias, enlace('#devs', '← Devs')),
    x.menor ? el('div', { class: 'aviso' }, `Menor de edad (${x.edad} años). Tutor: ${x.tutor_email || '—'}${x.tutor_con_cuenta ? '' : ' (aún no crea su cuenta)'} · autorización: ${x.consentimiento_en ? `dada ${diaLocal(x.consentimiento_en)}` : 'pendiente'}.`) : null,
    panel('Postulación', el('dl', { class: 'dl' },
      el('dt', {}, 'nombre'), el('dd', {}, x.nombre),
      el('dt', {}, 'correo personal'), el('dd', {}, x.email, x.verificado ? '' : ' (sin confirmar)'),
      el('dt', {}, 'edad'), el('dd', {}, `${x.edad} (${fecha(x.fecha_nacimiento)})`),
      el('dt', {}, 'habilidades'), el('dd', { class: 'texto-largo' }, x.habilidades),
      el('dt', {}, 'sobre sí'), el('dd', { class: 'texto-largo' }, x.bio || '—'),
      el('dt', {}, 'portafolio'), el('dd', {}, x.portafolio ? el('a', { href: x.portafolio, target: '_blank', rel: 'noopener noreferrer' }, x.portafolio) : '—'),
      el('dt', {}, 'GitHub'), el('dd', {}, x.github ? el('a', { href: x.github, target: '_blank', rel: 'noopener noreferrer' }, x.github) : '—'),
      el('dt', {}, 'disponibilidad'), el('dd', {}, x.disponibilidad || '—'),
      el('dt', {}, 'postuló'), el('dd', {}, fechaHora(x.creado_en)))),
    panel('Ajustes', form),
    correo,
    panel('Casos', tabla([{ titulo: 'Caso' }, { titulo: 'Estado' }, { titulo: 'Pago', clase: 'num' }],
      casos.map((c) => [enlace(`#caso/${c.id}`, `#${c.id} · ${c.titulo}`), etiqueta(c.estado), c.pago_dev === null ? '—' : dinero(c.pago_dev, c.moneda)]), 'Sin casos.')),
    panel('Pagos', tablaPagosDev(pagos, false)),
  ].filter(Boolean));
}

function tablaPagosDev(pagos, conDev = true) {
  return tabla(
    [...(conDev ? [{ titulo: 'Dev' }] : []), { titulo: 'Caso' }, { titulo: 'Estado' }, { titulo: 'Generado' }, { titulo: 'Monto', clase: 'num' }, { titulo: '' }],
    pagos.map((p) => {
      const msg = el('span', { class: 'hint' });
      const acc = p.estado === 'pendiente'
        ? el('div', { class: 'acciones' }, boton('Marcar pagado', 'primary sm', () => {
          const referencia = prompt('Referencia del pago (opcional, p. ej. n.º de transferencia):', '');
          if (referencia === null) return;
          accion(null, () => api('POST', `/api/admin/pagos-dev/${p.id}/pagar`, { referencia }));
        }), msg)
        : `${p.pagado_en ? diaLocal(p.pagado_en) : ''}${p.referencia ? ` · ${p.referencia}` : ''}`;
      return [...(conDev ? [[enlace(`#dev/${p.dev_id}`, p.dev_alias || p.dev_nombre), p.tutor_email ? el('span', { class: 'sub' }, `vía tutor: ${p.tutor_email}`) : null]] : []),
        p.caso_id ? enlace(`#caso/${p.caso_id}`, `#${p.caso_id} · ${p.caso_titulo}`) : '—', etiqueta(p.estado), diaLocal(p.creado_en),
        dinero(p.monto, p.moneda), acc];
    }),
    'No hay pagos a devs.');
}

async function vistaPagosDev() {
  const { pagos } = await api('GET', '/api/admin/pagos-dev');
  const pend = pagos.filter((p) => p.estado === 'pendiente');
  const total = {};
  for (const p of pend) total[p.moneda] = (total[p.moneda] || 0) + p.monto;
  vista.replaceChildren(
    cabecera('Pagos a devs'),
    el('div', { class: 'stats' }, tarjeta('Por pagar', importes(Object.entries(total).map(([moneda, importe]) => ({ moneda, importe }))), { tono: pend.length ? 'warn' : 'ok' })),
    el('p', { class: 'hint' }, 'Los pagos a menores de edad se hacen a su tutor.'),
    panel(null, tablaPagosDev(pagos)));
}

async function vistaActividad() {
  const { actividad } = await api('GET', '/api/admin/actividad');
  const ref = (a) => {
    if (a.entidad === 'caso') return enlace(`#caso/${a.entidad_id}`, `caso #${a.entidad_id}`);
    if (a.entidad === 'dev') return enlace(`#dev/${a.entidad_id}`, `dev #${a.entidad_id}`);
    return a.entidad ? `${a.entidad} #${a.entidad_id}` : '—';
  };
  vista.replaceChildren(cabecera('Actividad'), panel(null, tabla(
    [{ titulo: 'Cuándo' }, { titulo: 'Quién' }, { titulo: 'Acción' }, { titulo: 'Sobre' }, { titulo: 'Detalle' }],
    actividad.map((a) => [fechaHora(a.creado_en), a.usuario_nombre || a.usuario_email || '—', a.accion.replaceAll('_', ' '), ref(a), a.detalle || '']),
    'Sin actividad todavía.')));
}

// ===================================================================== módulos
// ===================================================================== correo
async function vistaCorreoAdmin() {
  const { partes } = { partes: location.hash.slice(1).split('?')[0].split('/') };
  if (partes[1]) {
    await vistaCorreo(vista);
    return contadorCorreo();
  }
  const cfg = await api('GET', '/api/admin/correo');
  const msg = el('div', { class: 'msg izq' });
  const aliasIn = el('input', { value: cfg.origen === 'admin' ? cfg.buzon : '', maxlength: 32, placeholder: 'tu-nombre' });
  const config = [];
  if (!cfg.cloudflare) {
    config.push(el('p', { class: 'aviso' }, 'Falta CLOUDFLARE_API_TOKEN en el servidor: sin él no se pueden recibir correos en el portal.'));
  } else if (!cfg.worker) {
    config.push(el('div', { class: 'aviso' },
      el('p', {}, 'Para recibir los correos aquí (y no solo reenviarlos), instala el Worker de correo en Cloudflare. Los buzones activos pasarán a entregarse en el portal.'),
      el('p', { class: 'hint' }, 'El token necesita además el permiso "Cuenta → Workers Scripts → Edit".'),
      boton('Instalar Worker de correo', 'primary sm', () => accion(msg, async () => {
        const r = await api('POST', '/api/admin/correo/worker', {});
        if (r.fallos.length) alert(`Worker instalado. No se pudieron mover ${r.fallos.length} buzón(es):\n${r.fallos.join('\n')}`);
      }))));
  }
  config.push(cfg.origen === 'dev'
    ? el('p', { class: 'hint' }, `Usas ${cfg.buzon}@${cfg.dominio}, el correo de tu ficha de dev (se gestiona en Devs).`)
    : el('div', {},
      el('p', { class: 'hint' }, 'Tu buzón de administrador. Puedes usar direcciones como contacto@, soporte@ o tu nombre.'),
      el('div', { class: 'form-grid' }, campo(`dirección (@${cfg.dominio})`, aliasIn)),
      el('div', { class: 'acciones' },
        boton(cfg.buzon ? 'Cambiar dirección' : 'Crear mi buzón', 'primary sm', () => accion(msg, () => api('PUT', '/api/admin/correo/buzon', { alias: aliasIn.value.trim().toLowerCase() }))),
        cfg.origen === 'admin' ? boton('Quitar mi buzón', 'ghost sm', () => {
          if (!confirm('¿Quitar tu buzón? Dejarás de recibir correos en esa dirección (los guardados se mantienen).')) return;
          accion(msg, () => api('DELETE', '/api/admin/correo/buzon'));
        }) : null)));
  const ajustes = el('details', { class: 'panel-plegable', open: !cfg.buzon || (cfg.cloudflare && !cfg.worker) }, el('summary', {}, 'Configuración del correo'), ...config, msg);
  await vistaCorreo(vista, { sinBuzon: el('p', { class: 'hint' }, 'Créalo en "Configuración del correo", arriba.') });
  vista.insertBefore(ajustes, vista.children[1] || null);
  contadorCorreo();
}

async function vistaModulos() {
  const { modulos } = await api('GET', '/api/admin/modulos');
  const filas = modulos.map((m) => {
    const msg = el('span', { class: 'hint' });
    const interruptor = el('input', { type: 'checkbox', class: 'interruptor', checked: m.activo, 'aria-label': m.nombre });
    interruptor.addEventListener('change', async () => {
      const activo = interruptor.checked;
      if (activo && m.aviso && !confirm(`${m.nombre}: ${m.aviso}\n\n¿Activarlo de todas formas?`)) {
        interruptor.checked = false;
        return;
      }
      interruptor.disabled = true;
      try {
        await api('PUT', `/api/admin/modulos/${m.clave}`, { activo });
        estado.replaceChildren(etiqueta(activo ? 'activo' : 'cancelado'));
        estado.firstChild.textContent = activo ? 'activo' : 'apagado';
        mensaje(msg, 'Guardado.', 'ok');
      } catch (e) {
        interruptor.checked = !activo;
        mensaje(msg, e.message);
      } finally {
        interruptor.disabled = false;
      }
    });
    const estado = el('span', {}, etiqueta(m.activo ? 'activo' : 'cancelado'));
    estado.firstChild.textContent = m.activo ? 'activo' : 'apagado';
    return el('div', { class: 'modulo' },
      el('label', { class: 'modulo-control' }, interruptor),
      el('div', { class: 'modulo-texto' },
        el('div', {}, el('strong', {}, m.nombre), ' ', estado),
        el('p', { class: 'hint' }, m.descripcion),
        m.aviso ? el('p', { class: 'hint aviso-texto' }, `⚠ ${m.aviso}`) : null,
        msg));
  });
  vista.replaceChildren(cabecera('Módulos'),
    el('p', { class: 'hint' }, 'Activa o apaga partes del sitio. El cambio es inmediato y queda en el registro de actividad.'),
    panel(null, ...filas));
}

// ===================================================================== enrutado
const vistas = {
  resumen: vistaResumen,
  clientes: vistaClientes,
  cliente: vistaCliente,
  facturas: vistaFacturas,
  factura: vistaFactura,
  pagos: vistaPagos,
  catalogo: vistaCatalogo,
  cuentas: vistaCuentas,
  cuenta: vistaCuenta,
  casos: vistaCasos,
  caso: vistaCaso,
  devs: vistaDevs,
  dev: vistaDev,
  'pagos-dev': vistaPagosDev,
  actividad: vistaActividad,
  modulos: vistaModulos,
  correo: vistaCorreoAdmin,
  usuario: vistaUsuario,
};
const NAV = { cliente: 'clientes', factura: 'facturas', caso: 'casos', dev: 'devs', usuario: 'cuentas' };

async function enrutar() {
  const [ruta] = location.hash.slice(1).split('?');
  const [nombre, arg, arg2] = ruta.split('/');
  const clave = Object.hasOwn(vistas, nombre) ? nombre : 'resumen';
  marcarNav(NAV[clave] || clave);
  try {
    if (!opciones) opciones = await api('GET', '/api/admin/opciones');
    await vistas[clave](arg, arg2);
  } catch (e) {
    errorEnVista(vista, e);
  }
}

const usuario = await exigirSesion('admin');
activarCerrarSesion(usuario);
contadorCorreo();
setInterval(contadorCorreo, 60_000);
window.addEventListener('hashchange', enrutar);
vista.replaceChildren(el('p', { class: 'vacio' }, 'Cargando…'));
enrutar();

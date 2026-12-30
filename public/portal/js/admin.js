// Panel de administración: clientes, servicios, facturas y pagos (vistas por #hash).
import {
  api, exigirSesion, activarCerrarSesion, el, campo, selector, leerFormulario, mensaje, tabla, cabecera, tarjeta, panel,
  dinero, importes, fecha, hoyLocal, etiqueta, enlaceFactura, errorEnVista, marcarNav, aTextoImporte, aCentimos,
  PERIODICIDAD, METODOS, formularioClave,
} from './comun.js';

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

async function vistaCuentas() {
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
};
const NAV = { cliente: 'clientes', factura: 'facturas' };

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
window.addEventListener('hashchange', enrutar);
vista.replaceChildren(el('p', { class: 'vacio' }, 'Cargando…'));
enrutar();

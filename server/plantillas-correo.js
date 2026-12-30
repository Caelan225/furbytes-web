// Plantillas de los correos del portal: texto plano + HTML sencillo con el estilo de la web.
import { MONEDAS, formatearNumero } from './facturas.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function formatearDinero(centimos, moneda = 'CLP') {
  const dec = MONEDAS[moneda] ?? 2;
  const valor = (centimos / 100).toLocaleString('es-CL', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return moneda === 'CLP' ? `$${valor} CLP` : `${valor} ${moneda}`;
}

function fechaLarga(iso) {
  const [a, m, d] = String(iso).split('-').map(Number);
  if (!a || !m || !d) return String(iso ?? '');
  return new Date(Date.UTC(a, m - 1, d)).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

// parrafos: textos planos (se escapan); boton: { texto, url } opcional; nota: texto pequeño al final.
function componer({ asunto, saludo, parrafos, boton = null, nota = null, config }) {
  const web = config.publicUrl;
  const lineas = [saludo, '', ...parrafos.flatMap((p) => [p, ''])];
  if (boton) lineas.push(`${boton.texto}: ${boton.url}`, '');
  if (nota) lineas.push(nota, '');
  lineas.push('—', 'furbytes · desarrollo de software', web);
  const texto = lineas.join('\n');

  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(asunto)}</title></head>
<body style="margin:0;padding:0;background:#0d1117;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#c9d1d9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0d1117;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#161b22;border:1px solid #30363d;border-radius:10px">
<tr><td style="padding:20px 24px;border-bottom:1px solid #30363d;font-family:Consolas,Menlo,monospace;color:#e6edf3;font-size:15px"><span style="color:#3fb950">$</span> ./furbytes</td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.6">
<p style="margin:0 0 16px;color:#e6edf3">${esc(saludo)}</p>
${parrafos.map((p) => `<p style="margin:0 0 16px">${esc(p)}</p>`).join('\n')}
${boton ? `<p style="margin:24px 0"><a href="${esc(boton.url)}" style="display:inline-block;background:#4d94ff;color:#06111f;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:8px">${esc(boton.texto)}</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#8b949e">Si el botón no funciona, copia este enlace en tu navegador:<br><span style="word-break:break-all;color:#58a6ff">${esc(boton.url)}</span></p>` : ''}
${nota ? `<p style="margin:16px 0 0;font-size:13px;color:#8b949e">${esc(nota)}</p>` : ''}
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #30363d;font-size:12px;color:#8b949e">furbytes · desarrollo de software · <a href="${esc(web)}" style="color:#58a6ff">${esc(web.replace(/^https?:\/\//, ''))}</a></td></tr>
</table></td></tr></table></body></html>`;
  return { asunto, texto, html };
}

const hola = (nombre) => (nombre ? `Hola, ${nombre}:` : 'Hola:');

export function correoVerificacion({ nombre, url, horas }, config) {
  return componer({
    config,
    asunto: 'Confirma tu correo · furbytes',
    saludo: hola(nombre),
    parrafos: ['Gracias por crear tu cuenta en furbytes. Para activarla, confirma que este correo es tuyo.'],
    boton: { texto: 'Confirmar mi correo', url },
    nota: `El enlace caduca en ${horas} horas. Si no creaste esta cuenta, ignora este mensaje.`,
  });
}

export function correoRestablecer({ nombre, url, horas }, config) {
  return componer({
    config,
    asunto: 'Restablece tu contraseña · furbytes',
    saludo: hola(nombre),
    parrafos: ['Recibimos una solicitud para restablecer la contraseña de tu cuenta.'],
    boton: { texto: 'Elegir una contraseña nueva', url },
    nota: `El enlace es de un solo uso y caduca en ${horas} horas. Si no lo pediste, ignora este mensaje: tu contraseña no cambia.`,
  });
}

export function correoInvitacion({ nombre, url, horas, admin = false }, config) {
  return componer({
    config,
    asunto: admin ? 'Tu cuenta de administrador en furbytes' : 'Tu cuenta en furbytes',
    saludo: hola(nombre),
    parrafos: [
      admin
        ? 'Te han dado acceso como administrador al panel de furbytes: clientes, servicios, facturas y pagos.'
        : 'Te he creado una cuenta en el portal de furbytes. Ahí puedes ver tus servicios, facturas y pagos.',
      'Para empezar, elige tu contraseña:',
    ],
    boton: { texto: 'Elegir mi contraseña', url },
    nota: `El enlace es de un solo uso y caduca en ${Math.round(horas / 24)} días.`,
  });
}

export function correoFacturaEmitida({ nombre, factura, url }, config) {
  return componer({
    config,
    asunto: `Nueva factura ${formatearNumero(factura.numero)} · furbytes`,
    saludo: hola(nombre),
    parrafos: [
      `Se ha emitido la factura ${formatearNumero(factura.numero)} por ${formatearDinero(factura.total, factura.moneda)}.`,
      `Vence el ${fechaLarga(factura.fecha_vencimiento)}.`,
    ],
    boton: { texto: 'Ver la factura', url },
  });
}

export function correoPago({ nombre, factura, importe, saldo, url }, config) {
  const parrafos = [`Registré un pago de ${formatearDinero(importe, factura.moneda)} en la factura ${formatearNumero(factura.numero)}. ¡Gracias!`];
  parrafos.push(saldo > 0
    ? `Saldo pendiente: ${formatearDinero(saldo, factura.moneda)}.`
    : 'La factura queda pagada por completo.');
  return componer({
    config,
    asunto: `Pago recibido · ${formatearNumero(factura.numero)} · furbytes`,
    saludo: hola(nombre),
    parrafos,
    boton: { texto: 'Ver la factura', url },
  });
}

export function correoRecordatorio({ nombre, factura, saldo, vencida, url }, config) {
  const num = formatearNumero(factura.numero);
  return componer({
    config,
    asunto: vencida ? `Factura vencida ${num} · furbytes` : `Recordatorio: ${num} vence pronto · furbytes`,
    saludo: hola(nombre),
    parrafos: [
      vencida
        ? `La factura ${num} venció el ${fechaLarga(factura.fecha_vencimiento)} y tiene un saldo pendiente de ${formatearDinero(saldo, factura.moneda)}.`
        : `La factura ${num} vence el ${fechaLarga(factura.fecha_vencimiento)}. Saldo pendiente: ${formatearDinero(saldo, factura.moneda)}.`,
      'Si ya la pagaste, ignora este mensaje: el pago puede tardar en registrarse.',
    ],
    boton: { texto: 'Ver la factura', url },
  });
}

// Aviso genérico del portal de casos: un asunto, párrafos y un botón al portal.
export function correoAviso({ nombre, asunto, parrafos, boton = null, nota = null }, config) {
  return componer({ config, asunto: `${asunto} · furbytes`, saludo: hola(nombre), parrafos, boton, nota });
}

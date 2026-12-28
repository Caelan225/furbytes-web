// Envío de correos por SMTP (Resend, Brevo, Proton… cualquiera con SMTP).
// Sin SMTP_HOST/SMTP_PASS el portal funciona igual, pero no envía nada (solo lo anota en el registro).
// Los envíos no bloquean la respuesta HTTP: un fallo del proveedor se registra y no rompe la petición.
import nodemailer from 'nodemailer';

export function crearCorreo(config, { transporte = null } = {}) {
  const smtp = config.smtp;
  const configurado = Boolean(transporte) || Boolean(smtp.host && smtp.pass && smtp.from);
  const tx = transporte ?? (configurado ? nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: { user: smtp.user, pass: smtp.pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  }) : null);

  const enCurso = new Set();

  async function entregar({ para, asunto, texto, html }) {
    if (!tx) {
      console.log(`[correo] SMTP sin configurar: no se envía "${asunto}"`);
      return false;
    }
    try {
      await tx.sendMail({ from: smtp.from || 'furbytes <no-responder@furbytes.xyz>', replyTo: smtp.replyTo || undefined, to: para, subject: asunto, text: texto, html });
      return true;
    } catch (e) {
      // No se registra el destinatario completo para no dejar datos personales en los logs.
      console.error(`[correo] Error al enviar "${asunto}": ${e.message}`);
      return false;
    }
  }

  return {
    configurado,
    // Envía en segundo plano. Devuelve la promesa por si quien llama quiere esperarla.
    enviar(mensaje) {
      const p = entregar(mensaje).finally(() => enCurso.delete(p));
      enCurso.add(p);
      return p;
    },
    // Espera a que terminen los envíos en curso (tests y apagado ordenado).
    async esperar() {
      await Promise.allSettled([...enCurso]);
    },
  };
}

// Transporte de pruebas: guarda los mensajes en memoria.
export function transporteMemoria() {
  const enviados = [];
  return {
    enviados,
    async sendMail(m) {
      enviados.push({ to: m.to, subject: m.subject, text: m.text, html: m.html, from: m.from });
      return { messageId: `prueba-${enviados.length}` };
    },
  };
}

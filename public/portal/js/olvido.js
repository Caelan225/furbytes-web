// "Olvidé mi contraseña": pide un enlace de restablecimiento por correo.
// La respuesta es la misma exista o no la cuenta (no revela qué correos están registrados).
import { api, cargarSesion, mensaje } from './comun.js?v=12';

const form = document.getElementById('form-olvido');
const msg = document.getElementById('msg');
const campos = document.getElementById('campos');
const enviar = document.getElementById('enviar');
const subtitulo = document.getElementById('subtitulo');

try {
  await cargarSesion(); // token CSRF si ya hay una sesión abierta
} catch {
  // Sin conexión: se intenta igualmente al enviar.
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = form.email.value.trim();
  if (!email) return mensaje(msg, 'Escribe tu correo.');
  enviar.disabled = true;
  mensaje(msg, 'Enviando…', 'ok');
  try {
    const r = await api('POST', '/api/clave/olvido', { email });
    if (r.enviado === false) {
      mensaje(msg, 'El envío de correos no está disponible ahora mismo. Escríbeme desde la página de contacto y te envío el enlace.');
      enviar.disabled = false;
      return;
    }
    campos.classList.add('oculto');
    enviar.classList.add('oculto');
    subtitulo.textContent = `Si existe una cuenta con ${email}, te llegará un correo con un enlace para elegir una contraseña nueva. Revisa también la carpeta de spam.`;
    mensaje(msg, 'Listo.', 'ok');
  } catch (error) {
    mensaje(msg, error.message);
    enviar.disabled = false;
  }
});

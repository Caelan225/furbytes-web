// Confirmación del correo desde el enlace enviado al registrarse (#verificacion=TOKEN).
import { api, cargarSesion, mensaje, inicioPorRol } from './comun.js?v=12';

const titulo = document.getElementById('titulo');
const subtitulo = document.getElementById('subtitulo');
const msg = document.getElementById('msg');

const m = /^#verificacion=([A-Za-z0-9_-]{20,100})$/.exec(location.hash);
const token = m ? m[1] : null;
// Se quita el token de la barra de direcciones (sigue en memoria para enviarlo).
if (location.hash) history.replaceState(null, '', location.pathname);

if (!token) {
  titulo.textContent = 'Enlace no válido';
  subtitulo.textContent = 'Inicia sesión con tu correo y contraseña para pedir un enlace nuevo.';
} else {
  try {
    await cargarSesion();
    const r = await api('POST', '/api/verificar', { token });
    titulo.textContent = 'Correo confirmado';
    subtitulo.textContent = 'Tu cuenta ya está activa. Te llevamos a tu panel…';
    mensaje(msg, 'Listo.', 'ok');
    setTimeout(() => location.replace(inicioPorRol(r.usuario.rol)), 1200);
  } catch (error) {
    titulo.textContent = 'No se pudo confirmar';
    subtitulo.textContent = error.message;
  }
}

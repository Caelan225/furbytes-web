// Inicio de sesión. Con ?next=... (lo pone el forward-auth del panel de Coolify), un admin
// vuelve a esa URL; el servidor decide si es un destino permitido.
import { api, cargarSesion, mensaje } from './comun.js';

const form = document.getElementById('form-login');
const msg = document.getElementById('msg');
const reenviar = document.getElementById('reenviar');
const next = new URLSearchParams(location.search).get('next') || '';

function destino(usuario, redireccion) {
  if (redireccion) return redireccion;
  return usuario.rol === 'admin' ? '/portal/admin/' : '/portal/panel.html';
}

try {
  const usuario = await cargarSesion();
  if (usuario && !next) location.replace(destino(usuario, null));
  else if (usuario) mensaje(msg, `Sesión iniciada como ${usuario.email}. Vuelve a entrar para continuar.`, 'ok');
} catch {
  // Sin conexión o error: se muestra el formulario igualmente.
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const boton = form.querySelector('button[type=submit]');
  const email = form.email.value.trim();
  const password = form.password.value;
  if (!email || !password) return mensaje(msg, 'Escribe tu correo y tu contraseña.');
  boton.disabled = true;
  mensaje(msg, 'Comprobando…', 'ok');
  try {
    const r = await api('POST', '/api/login', { email, password, next });
    mensaje(msg, 'Sesión iniciada.', 'ok');
    location.replace(destino(r.usuario, r.redireccion));
  } catch (error) {
    mensaje(msg, error.message);
    form.password.value = '';
    boton.disabled = false;
    reenviar.classList.toggle('oculto', error.estado !== 403);
    reenviar.dataset.email = email;
  }
});

reenviar.addEventListener('click', async () => {
  reenviar.disabled = true;
  try {
    await api('POST', '/api/registro/reenviar', { email: reenviar.dataset.email || form.email.value.trim() });
    mensaje(msg, 'Si la cuenta está pendiente de confirmar, te llegará un enlace nuevo en unos minutos.', 'ok');
    reenviar.classList.add('oculto');
  } catch (error) {
    mensaje(msg, error.message);
  } finally {
    reenviar.disabled = false;
  }
});

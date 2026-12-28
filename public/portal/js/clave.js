// Elegir contraseña desde un enlace de invitación (#invitacion=TOKEN) o de restablecimiento (#restablecer=TOKEN).
import { api, cargarSesion, mensaje } from './comun.js';

const form = document.getElementById('form-clave');
const msg = document.getElementById('msg');
const titulo = document.getElementById('titulo');
const subtitulo = document.getElementById('subtitulo');
const campos = document.getElementById('campos');
const enviar = document.getElementById('enviar');

const m = /^#(invitacion|restablecer)=([A-Za-z0-9_-]{20,100})$/.exec(location.hash);
const token = m ? m[2] : null;
// Se quita el token de la barra de direcciones (sigue en memoria para enviarlo).
if (location.hash) history.replaceState(null, '', location.pathname);

async function iniciar() {
  if (!token) {
    subtitulo.textContent = 'El enlace no es válido. Pide uno nuevo.';
    return;
  }
  try {
    await cargarSesion(); // obtiene el token CSRF si ya hay otra sesión abierta
    const r = await api('POST', '/api/clave/token', { token });
    titulo.textContent = r.tipo === 'invitacion' ? 'Bienvenido: elige tu contraseña' : 'Restablece tu contraseña';
    subtitulo.textContent = 'Después podrás entrar al área de clientes con tu correo y esta contraseña.';
    form.querySelector('#email').value = r.email;
    campos.classList.remove('oculto');
    enviar.classList.remove('oculto');
  } catch (e) {
    subtitulo.textContent = e.message;
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const password = form.password.value;
  if (password.length < 10) return mensaje(msg, 'La contraseña debe tener al menos 10 caracteres.');
  if (password !== form.password2.value) return mensaje(msg, 'Las contraseñas no coinciden.');
  enviar.disabled = true;
  try {
    await api('POST', '/api/clave/establecer', { token, password });
    campos.classList.add('oculto');
    enviar.classList.add('oculto');
    subtitulo.textContent = 'Contraseña guardada.';
    mensaje(msg, 'Listo. Ya puedes iniciar sesión.', 'ok');
  } catch (error) {
    mensaje(msg, error.message);
    enviar.disabled = false;
  }
});

iniciar();

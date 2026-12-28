// Registro público de clientes: crea la cuenta y deja la sesión iniciada.
import { api, cargarSesion, mensaje } from './comun.js';

const form = document.getElementById('form-registro');
const msg = document.getElementById('msg');

try {
  const usuario = await cargarSesion();
  if (usuario) location.replace(usuario.rol === 'admin' ? '/portal/admin/' : '/portal/panel.html');
  const { abierto } = await api('GET', '/api/registro');
  if (!abierto) {
    mensaje(msg, 'El registro está cerrado por ahora. Escríbeme y te creo una cuenta.');
    form.querySelector('button[type=submit]').disabled = true;
  }
} catch {
  // Sin conexión o error: se muestra el formulario igualmente.
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const boton = form.querySelector('button[type=submit]');
  const nombre = form.nombre.value.trim();
  const email = form.email.value.trim();
  const password = form.password.value;
  if (!nombre || !email || !password) return mensaje(msg, 'Completa nombre, correo y contraseña.');
  if (password.length < 10) return mensaje(msg, 'La contraseña debe tener al menos 10 caracteres.');
  if (password !== form.password2.value) return mensaje(msg, 'Las contraseñas no coinciden.');
  boton.disabled = true;
  mensaje(msg, 'Creando cuenta…', 'ok');
  try {
    const r = await api('POST', '/api/registro', { nombre, email, password });
    if (r.verificar) {
      for (const campo of form.querySelectorAll('.field')) campo.classList.add('oculto');
      boton.classList.add('oculto');
      mensaje(msg, `Cuenta creada. Te enviamos un correo a ${r.email} con un enlace para confirmarla (revisa también spam). Después podrás iniciar sesión.`, 'ok');
      return;
    }
    mensaje(msg, 'Cuenta creada.', 'ok');
    location.replace('/portal/panel.html');
  } catch (error) {
    mensaje(msg, error.message);
    boton.disabled = false;
  }
});

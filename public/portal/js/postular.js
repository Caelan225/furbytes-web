// Postulación pública de desarrolladores.
import { api, cargarSesion, mensaje, inicioPorRol } from './comun.js?v=11';

const form = document.getElementById('form-postular');
const msg = document.getElementById('msg');
const campoTutor = document.getElementById('campo-tutor');
let config = { abierta: true, menores: false, edad_minima: 15 };

function edad(iso) {
  if (!iso) return null;
  const [a, m, d] = iso.split('-').map(Number);
  const hoy = new Date();
  let e = hoy.getFullYear() - a;
  if (hoy.getMonth() + 1 < m || (hoy.getMonth() + 1 === m && hoy.getDate() < d)) e -= 1;
  return e;
}

form.fecha_nacimiento.addEventListener('change', () => {
  const e = edad(form.fecha_nacimiento.value);
  campoTutor.classList.toggle('oculto', !(config.menores && e !== null && e < 18));
  if (e !== null && e < 18 && !config.menores) mensaje(msg, 'Por ahora solo aceptamos postulaciones de mayores de 18 años. ¡Pronto abriremos para menores!');
  else mensaje(msg, '');
});

try {
  const usuario = await cargarSesion();
  if (usuario) location.replace(inicioPorRol(usuario.rol));
  config = await api('GET', '/api/postulacion');
  if (!config.abierta) {
    mensaje(msg, 'Las postulaciones están cerradas por ahora.');
    form.querySelector('button[type=submit]').disabled = true;
  }
} catch {
  // Sin conexión: se muestra el formulario igualmente.
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const boton = form.querySelector('button[type=submit]');
  const datos = Object.fromEntries(new FormData(form));
  if (datos.password !== datos.password2) return mensaje(msg, 'Las contraseñas no coinciden.');
  if ((datos.password || '').length < 10) return mensaje(msg, 'La contraseña debe tener al menos 10 caracteres.');
  if (!form.acepta.checked) return mensaje(msg, 'Debes aceptar las condiciones para postular.');
  delete datos.password2;
  datos.acepta = true;
  datos.alias = (datos.alias || '').trim();
  boton.disabled = true;
  mensaje(msg, 'Enviando…', 'ok');
  try {
    const r = await api('POST', '/api/postulacion', datos);
    if (r.verificar) {
      for (const c of form.querySelectorAll('.field, label.check')) c.classList.add('oculto');
      boton.classList.add('oculto');
      mensaje(msg, `¡Postulación enviada! Te enviamos un correo a ${r.email} para confirmarlo (revisa spam). Después podrás entrar a tu portal de dev.${r.menor ? ' También escribimos a tu tutor para pedir su autorización.' : ''}`, 'ok');
      return;
    }
    location.replace('/portal/dev/');
  } catch (error) {
    mensaje(msg, error.message);
    boton.disabled = false;
  }
});

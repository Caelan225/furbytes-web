// Alta de administradores: script "npm run crear-admin" y variables ADMIN_EMAIL/ADMIN_PASSWORD.
import { hashClave } from './seguridad.js';
import { email as validarEmail, claveNueva } from './validar.js';
import { AHORA_SQL } from './db.js';

// Crea un admin o, si el correo ya es de un admin, le cambia la contraseña y cierra sus sesiones.
export async function crearOActualizarAdmin(db, correo, clave) {
  const email = validarEmail(correo);
  claveNueva(clave);
  const hash = await hashClave(clave);
  const existente = db.prepare('SELECT id, rol FROM usuarios WHERE email = ?').get(email);
  if (existente && existente.rol !== 'admin') {
    throw new Error('Ese correo pertenece a una cuenta de cliente. Usa otro correo para el administrador.');
  }
  if (existente) {
    db.prepare(`UPDATE usuarios SET clave_hash = ?, activo = 1, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(hash, existente.id);
    db.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(existente.id);
    return { email, creado: false };
  }
  db.prepare(`INSERT INTO usuarios (email, clave_hash, rol, nombre) VALUES (?, ?, 'admin', 'Administrador')`).run(email, hash);
  return { email, creado: true };
}

// Solo en el primer arranque: si no existe ningún admin y están ADMIN_EMAIL y ADMIN_PASSWORD.
export async function asegurarAdminInicial(db, config) {
  const hayAdmin = db.prepare(`SELECT 1 AS si FROM usuarios WHERE rol = 'admin' LIMIT 1`).get();
  if (hayAdmin) return false;
  if (!config.adminEmail || !config.adminPassword) {
    console.warn('[portal] No hay ningún administrador. Crea uno con "npm run crear-admin -- correo" o con ADMIN_EMAIL y ADMIN_PASSWORD.');
    return false;
  }
  try {
    const r = await crearOActualizarAdmin(db, config.adminEmail, config.adminPassword);
    console.log(`[portal] Administrador inicial creado: ${r.email}. Ya puedes borrar ADMIN_PASSWORD de las variables de entorno.`);
    return true;
  } catch (e) {
    console.error(`[portal] No se pudo crear el administrador inicial: ${e.message}`);
    return false;
  }
}

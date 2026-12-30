// Administrador principal: el único que controla todas las cuentas (crear, cambiar rol, fijar contraseñas,
// gestionar a otros admins). Se guarda en ajustes; si nunca se fijó, es el admin de ADMIN_EMAIL o, si no
// existe, el admin activo más antiguo.
import { AHORA_SQL } from './db.js';
import { ErrorHttp } from './validar.js';

const CLAVE = 'admin_principal';

export function adminPrincipalId(db, config) {
  const fila = db.prepare('SELECT valor FROM ajustes WHERE clave = ?').get(CLAVE);
  if (fila) {
    const u = db.prepare(`SELECT id FROM usuarios WHERE id = ? AND rol = 'admin' AND activo = 1`).get(Number(fila.valor));
    if (u) return u.id;
  }
  if (config.adminEmail) {
    const u = db.prepare(`SELECT id FROM usuarios WHERE email = ? AND rol = 'admin' AND activo = 1`).get(config.adminEmail.toLowerCase());
    if (u) return u.id;
  }
  return db.prepare(`SELECT id FROM usuarios WHERE rol = 'admin' AND activo = 1 ORDER BY id LIMIT 1`).get()?.id ?? null;
}

export function esPrincipal(db, config, usuarioId) {
  return adminPrincipalId(db, config) === usuarioId;
}

export function exigirPrincipal(db, config, req) {
  if (!esPrincipal(db, config, req.usuario.id)) {
    throw new ErrorHttp(403, 'Solo el administrador principal puede hacer esto.');
  }
}

export function fijarPrincipal(db, usuarioId) {
  db.prepare(`INSERT INTO ajustes (clave, valor) VALUES (?, ?)
    ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = ${AHORA_SQL}`).run(CLAVE, String(usuarioId));
}

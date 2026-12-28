// Inicio y cierre de sesión, enlaces de invitación/restablecimiento y cambio de contraseña.
import express from 'express';
import { hashClave, verificarClave, tokenAleatorio, ipCliente } from '../seguridad.js';
import { crearSesion, borrarSesion, borrarSesionesDe, opcionesCookie, requiereSesion, validarNext } from '../sesiones.js';
import { ErrorHttp, claveNueva, texto, email as validarEmail } from '../validar.js';
import { usuarioPublico, enlaceVigente } from '../repositorio.js';
import { transaccion, AHORA_SQL } from '../db.js';

const ENLACE_NO_VALIDO = 'El enlace no es válido, ya se usó o ha caducado. Pide uno nuevo.';

export function rutasAuth({ db, config, limites }) {
  const r = express.Router();
  // Hash de una contraseña aleatoria: se verifica contra él cuando el correo no existe,
  // para que la respuesta tarde lo mismo y no revele qué correos están registrados.
  const hashFalso = hashClave(tokenAleatorio());

  function demasiados(res, limitador, clave) {
    res.set('Retry-After', String(limitador.segundosRestantes(clave)));
    return new ErrorHttp(429, 'Demasiados intentos. Espera unos minutos y vuelve a probar.');
  }

  r.get('/sesion', (req, res) => {
    if (!req.usuario) return res.json({ usuario: null });
    res.json({ usuario: req.usuario, csrf: req.sesion.csrf });
  });

  r.post('/login', async (req, res) => {
    const b = req.body ?? {};
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    const clave = typeof b.password === 'string' ? b.password : '';
    if (!email || !clave || email.length > 254 || clave.length > 200) {
      throw new ErrorHttp(400, 'Escribe tu correo y tu contraseña.');
    }
    const ip = ipCliente(req, config);
    if (limites.loginIp.bloqueado(ip)) throw demasiados(res, limites.loginIp, ip);
    if (limites.loginEmail.bloqueado(email)) throw demasiados(res, limites.loginEmail, email);

    const u = db.prepare('SELECT id, email, rol, nombre, clave_hash, activo FROM usuarios WHERE email = ?').get(email);
    const correcta = await verificarClave(clave, u?.clave_hash || await hashFalso);
    if (!u || !u.clave_hash || !correcta || u.activo !== 1) {
      limites.loginIp.fallo(ip);
      limites.loginEmail.fallo(email);
      throw new ErrorHttp(401, 'Correo o contraseña incorrectos.');
    }
    limites.loginEmail.limpiar(email);

    // Regenerar la sesión: se descarta la anterior (si la había) y se crea una nueva.
    if (req.sesion) borrarSesion(db, req.sesion.id);
    const { token, csrf } = crearSesion(db, config, u.id, req);
    res.cookie(config.cookieNombre, token, { ...opcionesCookie(config), maxAge: config.sesionHoras * 3_600_000 });
    // Solo un admin vuelve a "next" (p. ej. el panel de Coolify protegido con forward-auth).
    const redireccion = u.rol === 'admin' ? validarNext(b.next, config) : null;
    res.json({ usuario: usuarioPublico(u), csrf, redireccion });
  });

  // Registro público: crea una cuenta de cliente y deja la sesión iniciada.
  r.get('/registro', (req, res) => res.json({ abierto: config.registroAbierto }));

  r.post('/registro', async (req, res) => {
    if (!config.registroAbierto) throw new ErrorHttp(403, 'El registro está cerrado. Escríbeme y te creo una cuenta.');
    const ip = ipCliente(req, config);
    if (limites.registroIp.bloqueado(ip)) throw demasiados(res, limites.registroIp, ip);
    // Cada intento cuenta, salga bien o mal: limita la creación masiva de cuentas.
    limites.registroIp.fallo(ip);
    const b = req.body ?? {};
    const nombre = texto(b.nombre, 'Nombre', { max: 120, requerido: true });
    const correo = validarEmail(b.email);
    const clave = claveNueva(b.password);
    const hash = await hashClave(clave);
    let id;
    try {
      id = Number(db.prepare("INSERT INTO usuarios (email, rol, nombre, clave_hash) VALUES (?, 'cliente', ?, ?)")
        .run(correo, nombre, hash).lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/i.test(String(e?.message))) throw new ErrorHttp(409, 'Ya existe una cuenta con ese correo. Inicia sesión.');
      throw e;
    }
    if (req.sesion) borrarSesion(db, req.sesion.id);
    const { token, csrf } = crearSesion(db, config, id, req);
    res.cookie(config.cookieNombre, token, { ...opcionesCookie(config), maxAge: config.sesionHoras * 3_600_000 });
    const u = db.prepare('SELECT id, email, rol, nombre FROM usuarios WHERE id = ?').get(id);
    res.status(201).json({ usuario: usuarioPublico(u), csrf });
  });

  r.post('/logout', (req, res) => {
    if (req.sesion) borrarSesion(db, req.sesion.id);
    res.clearCookie(config.cookieNombre, opcionesCookie(config));
    res.json({ ok: true });
  });

  // Comprueba un enlace de invitación o restablecimiento (el token va en el cuerpo, no en la URL).
  r.post('/clave/token', (req, res) => {
    const ip = ipCliente(req, config);
    if (limites.enlaces.bloqueado(ip)) throw demasiados(res, limites.enlaces, ip);
    const enlace = enlaceVigente(db, req.body?.token);
    if (!enlace || enlace.activo !== 1) {
      limites.enlaces.fallo(ip);
      throw new ErrorHttp(400, ENLACE_NO_VALIDO);
    }
    res.json({ tipo: enlace.tipo, email: enlace.email });
  });

  r.post('/clave/establecer', async (req, res) => {
    const ip = ipCliente(req, config);
    if (limites.enlaces.bloqueado(ip)) throw demasiados(res, limites.enlaces, ip);
    const token = req.body?.token;
    const clave = claveNueva(req.body?.password);
    if (!enlaceVigente(db, token)) {
      limites.enlaces.fallo(ip);
      throw new ErrorHttp(400, ENLACE_NO_VALIDO);
    }
    const hash = await hashClave(clave);
    transaccion(db, () => {
      // Se vuelve a comprobar dentro de la transacción: el enlace es de un solo uso.
      const enlace = enlaceVigente(db, token);
      if (!enlace || enlace.activo !== 1) throw new ErrorHttp(400, ENLACE_NO_VALIDO);
      db.prepare(`UPDATE usuarios SET clave_hash = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(hash, enlace.usuario_id);
      db.prepare('UPDATE enlaces SET usado_en = ? WHERE usuario_id = ? AND usado_en IS NULL').run(Date.now(), enlace.usuario_id);
      borrarSesionesDe(db, enlace.usuario_id);
    });
    res.json({ ok: true });
  });

  // Cambio de contraseña con sesión iniciada (clientes y admins). Cierra las demás sesiones.
  r.post('/cuenta/clave', requiereSesion, async (req, res) => {
    const actual = typeof req.body?.actual === 'string' ? req.body.actual : '';
    const nueva = claveNueva(req.body?.nueva);
    const clave = `u:${req.usuario.id}`;
    if (limites.claveActual.bloqueado(clave)) throw demasiados(res, limites.claveActual, clave);
    const u = db.prepare('SELECT clave_hash FROM usuarios WHERE id = ?').get(req.usuario.id);
    if (!actual || actual.length > 200 || !(await verificarClave(actual, u?.clave_hash))) {
      limites.claveActual.fallo(clave);
      throw new ErrorHttp(400, 'La contraseña actual no es correcta.');
    }
    limites.claveActual.limpiar(clave);
    const hash = await hashClave(nueva);
    db.prepare(`UPDATE usuarios SET clave_hash = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(hash, req.usuario.id);
    borrarSesionesDe(db, req.usuario.id, { excepto: req.sesion.id });
    res.json({ ok: true });
  });

  return r;
}

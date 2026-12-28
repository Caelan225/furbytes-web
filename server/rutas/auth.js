// Inicio y cierre de sesión, enlaces de invitación/restablecimiento y cambio de contraseña.
import express from 'express';
import { hashClave, verificarClave, tokenAleatorio, ipCliente } from '../seguridad.js';
import { crearSesion, borrarSesion, borrarSesionesDe, opcionesCookie, requiereSesion, validarNext } from '../sesiones.js';
import { ErrorHttp, claveNueva, texto, email as validarEmail } from '../validar.js';
import { usuarioPublico, enlaceVigente, crearEnlace } from '../repositorio.js';
import { correoVerificacion, correoRestablecer } from '../plantillas-correo.js';
import { transaccion, AHORA_SQL } from '../db.js';

const ENLACE_NO_VALIDO = 'El enlace no es válido, ya se usó o ha caducado. Pide uno nuevo.';

export function rutasAuth({ db, config, limites, correo }) {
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

    const u = db.prepare('SELECT id, email, rol, nombre, clave_hash, activo, verificado FROM usuarios WHERE email = ?').get(email);
    const correcta = await verificarClave(clave, u?.clave_hash || await hashFalso);
    if (!u || !u.clave_hash || !correcta || u.activo !== 1) {
      limites.loginIp.fallo(ip);
      limites.loginEmail.fallo(email);
      throw new ErrorHttp(401, 'Correo o contraseña incorrectos.');
    }
    limites.loginEmail.limpiar(email);
    if (u.verificado !== 1) {
      throw new ErrorHttp(403, 'Confirma tu correo antes de entrar: te enviamos un enlace al registrarte.');
    }

    // Regenerar la sesión: se descarta la anterior (si la había) y se crea una nueva.
    if (req.sesion) borrarSesion(db, req.sesion.id);
    const { token, csrf } = crearSesion(db, config, u.id, req);
    res.cookie(config.cookieNombre, token, { ...opcionesCookie(config), maxAge: config.sesionHoras * 3_600_000 });
    // Solo un admin vuelve a "next" (p. ej. el panel de Coolify protegido con forward-auth).
    const redireccion = u.rol === 'admin' ? validarNext(b.next, config) : null;
    res.json({ usuario: usuarioPublico(u), csrf, redireccion });
  });

  function iniciarSesion(req, res, usuarioId) {
    if (req.sesion) borrarSesion(db, req.sesion.id);
    const { token, csrf } = crearSesion(db, config, usuarioId, req);
    res.cookie(config.cookieNombre, token, { ...opcionesCookie(config), maxAge: config.sesionHoras * 3_600_000 });
    return csrf;
  }

  function enviarVerificacion(req, u) {
    const enlace = crearEnlace(db, config, req, u.id, 'verificacion');
    correo.enviar({ para: u.email, ...(correoVerificacion({ nombre: u.nombre, url: enlace.url, horas: enlace.horas }, config)) });
  }

  // Registro público de clientes. Con correo configurado, la cuenta queda pendiente hasta que se
  // confirma el correo con el enlace enviado; sin correo, se activa y se inicia sesión al momento.
  r.get('/registro', (req, res) => res.json({ abierto: config.registroAbierto, verificacion: correo.configurado }));

  r.post('/registro', async (req, res) => {
    if (!config.registroAbierto) throw new ErrorHttp(403, 'El registro está cerrado. Escríbeme y te creo una cuenta.');
    const ip = ipCliente(req, config);
    if (limites.registroIp.bloqueado(ip)) throw demasiados(res, limites.registroIp, ip);
    // Cada intento cuenta, salga bien o mal: limita la creación masiva de cuentas.
    limites.registroIp.fallo(ip);
    const b = req.body ?? {};
    const nombre = texto(b.nombre, 'Nombre', { max: 120, requerido: true });
    const email = validarEmail(b.email);
    const clave = claveNueva(b.password);
    const hash = await hashClave(clave);
    const verificar = correo.configurado;

    const existente = db.prepare('SELECT id, verificado FROM usuarios WHERE email = ?').get(email);
    let id;
    if (existente && existente.verificado === 1) {
      throw new ErrorHttp(409, 'Ya existe una cuenta con ese correo. Inicia sesión o recupera tu contraseña.');
    } else if (existente) {
      // Cuenta registrada que nunca se confirmó: se reemplazan sus datos y se manda un enlace nuevo.
      // Así nadie puede "ocupar" un correo ajeno registrándolo sin confirmarlo.
      id = existente.id;
      db.prepare(`UPDATE usuarios SET nombre = ?, clave_hash = ?, actualizado_en = ${AHORA_SQL} WHERE id = ? AND verificado = 0`).run(nombre, hash, id);
    } else {
      id = Number(db.prepare("INSERT INTO usuarios (email, rol, nombre, clave_hash, verificado) VALUES (?, 'cliente', ?, ?, ?)")
        .run(email, nombre, hash, verificar ? 0 : 1).lastInsertRowid);
    }

    if (verificar) {
      enviarVerificacion(req, { id, email, nombre });
      return res.status(201).json({ verificar: true, email });
    }
    const csrf = iniciarSesion(req, res, id);
    const u = db.prepare('SELECT id, email, rol, nombre FROM usuarios WHERE id = ?').get(id);
    res.status(201).json({ usuario: usuarioPublico(u), csrf });
  });

  // Reenvía el enlace de verificación. Responde igual exista o no la cuenta.
  r.post('/registro/reenviar', (req, res) => {
    const ip = ipCliente(req, config);
    if (limites.correoIp.bloqueado(ip)) throw demasiados(res, limites.correoIp, ip);
    limites.correoIp.fallo(ip);
    const email = validarEmail(req.body?.email);
    const u = db.prepare('SELECT id, email, nombre, verificado, activo FROM usuarios WHERE email = ?').get(email);
    if (u && u.verificado === 0 && u.activo === 1 && correo.configurado) enviarVerificacion(req, u);
    res.json({ ok: true });
  });

  // Confirma el correo con el token del enlace y deja la sesión iniciada.
  r.post('/verificar', (req, res) => {
    const ip = ipCliente(req, config);
    if (limites.enlaces.bloqueado(ip)) throw demasiados(res, limites.enlaces, ip);
    const usuarioId = transaccion(db, () => {
      const enlace = enlaceVigente(db, req.body?.token);
      if (!enlace || enlace.tipo !== 'verificacion' || enlace.activo !== 1) return null;
      db.prepare(`UPDATE usuarios SET verificado = 1, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(enlace.usuario_id);
      db.prepare('UPDATE enlaces SET usado_en = ? WHERE usuario_id = ? AND usado_en IS NULL').run(Date.now(), enlace.usuario_id);
      return enlace.usuario_id;
    });
    if (!usuarioId) {
      limites.enlaces.fallo(ip);
      throw new ErrorHttp(400, 'El enlace no es válido, ya se usó o ha caducado. Inicia sesión para pedir otro.');
    }
    const csrf = iniciarSesion(req, res, usuarioId);
    const u = db.prepare('SELECT id, email, rol, nombre FROM usuarios WHERE id = ?').get(usuarioId);
    res.json({ usuario: usuarioPublico(u), csrf });
  });

  // "Olvidé mi contraseña": envía un enlace de restablecimiento. Responde igual exista o no la cuenta.
  r.post('/clave/olvido', (req, res) => {
    const ip = ipCliente(req, config);
    if (limites.correoIp.bloqueado(ip)) throw demasiados(res, limites.correoIp, ip);
    limites.correoIp.fallo(ip);
    const email = validarEmail(req.body?.email);
    if (!limites.correoEmail.bloqueado(email)) {
      limites.correoEmail.fallo(email);
      const u = db.prepare('SELECT id, email, nombre, activo FROM usuarios WHERE email = ?').get(email);
      if (u && u.activo === 1 && correo.configurado) {
        const enlace = crearEnlace(db, config, req, u.id, 'restablecer');
        correo.enviar({ para: u.email, ...(correoRestablecer({ nombre: u.nombre, url: enlace.url, horas: enlace.horas }, config)) });
      }
    }
    res.json({ ok: true, enviado: correo.configurado });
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
    if (!enlace || enlace.tipo === 'verificacion' || enlace.activo !== 1) {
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
    if (enlaceVigente(db, token)?.tipo === 'verificacion' || !enlaceVigente(db, token)) {
      limites.enlaces.fallo(ip);
      throw new ErrorHttp(400, ENLACE_NO_VALIDO);
    }
    const hash = await hashClave(clave);
    transaccion(db, () => {
      // Se vuelve a comprobar dentro de la transacción: el enlace es de un solo uso.
      const enlace = enlaceVigente(db, token);
      if (!enlace || enlace.tipo === 'verificacion' || enlace.activo !== 1) throw new ErrorHttp(400, ENLACE_NO_VALIDO);
      // El enlace llegó al correo del usuario: también confirma que el correo es suyo.
      db.prepare(`UPDATE usuarios SET clave_hash = ?, verificado = 1, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(hash, enlace.usuario_id);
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

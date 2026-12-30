// Inicio y cierre de sesión, enlaces de invitación/restablecimiento y cambio de contraseña.
import express from 'express';
import { hashClave, verificarClave, tokenAleatorio, ipCliente } from '../seguridad.js';
import { crearSesion, borrarSesion, borrarSesionesDe, opcionesCookie, requiereSesion, validarNext } from '../sesiones.js';
import { ErrorHttp, claveNueva, texto, fecha, email as validarEmail } from '../validar.js';
import { usuarioPublico, enlaceVigente, crearEnlace } from '../repositorio.js';
import { correoVerificacion, correoRestablecer, correoAviso } from '../plantillas-correo.js';
import { hoyISO } from '../facturas.js';
import { aliasDev, edad, registrar, correosAdmins, avisar, urlOpcional } from '../casos.js';
import { transaccion, AHORA_SQL } from '../db.js';
import { moduloActivo, estadoModulos } from '../modulos.js';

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
    const verComo = req.suplantador ? { admin: req.suplantador.nombre || req.suplantador.email, escritura: req.suplantador.escritura } : null;
    res.json({ usuario: req.usuario, csrf: req.sesion.csrf, ver_como: verComo });
  });

  r.put('/ver-como/modo', (req, res) => {
    if (!req.suplantador) throw new ErrorHttp(409, 'No estás viendo otra cuenta.');
    const escritura = req.body?.escritura === true;
    db.prepare('UPDATE sesiones SET como_escritura = ? WHERE id = ?').run(escritura ? 1 : 0, req.sesion.id);
    registrar(db, req.suplantador.id, 'ver_como_modo', { entidad: 'usuario', id: req.usuario.id, detalle: escritura ? 'lectura y escritura' : 'solo lectura' });
    res.json({ escritura });
  });

  r.post('/ver-como/salir', (req, res) => {
    if (!req.suplantador) throw new ErrorHttp(409, 'No estás viendo otra cuenta.');
    db.prepare('UPDATE sesiones SET como_usuario_id = NULL, como_escritura = 0 WHERE id = ?').run(req.sesion.id);
    res.json({ destino: `/portal/admin/#usuario/${req.usuario.id}` });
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
  r.get('/modulos', (req, res) => res.json({ modulos: estadoModulos(db, config) }));

  r.get('/registro', (req, res) => res.json({ abierto: moduloActivo(db, config, 'registro'), verificacion: correo.configurado }));

  r.post('/registro', async (req, res) => {
    if (!moduloActivo(db, config, 'registro')) throw new ErrorHttp(403, 'El registro está cerrado. Escríbeme y te creo una cuenta.');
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


  // ---------------------------------------------------------------- postulación de desarrolladores
  // Cuenta con rol "dev" en estado "postulando": entra al portal de devs, pero no recibe casos hasta
  // que un admin la aprueba. Los menores de edad solo pueden postular si el módulo "menores" está activo,
  // y entonces necesitan un tutor, que recibe una invitación para crear su cuenta y dar su autorización.
  r.get('/postulacion', (req, res) => res.json({
    abierta: moduloActivo(db, config, 'postulacion'), menores: moduloActivo(db, config, 'menores'), edad_minima: config.edadMinima,
    verificacion: correo.configurado,
  }));

  r.post('/postulacion', async (req, res) => {
    if (!moduloActivo(db, config, 'postulacion')) throw new ErrorHttp(403, 'Las postulaciones están cerradas por ahora.');
    const ip = ipCliente(req, config);
    if (limites.registroIp.bloqueado(ip)) throw demasiados(res, limites.registroIp, ip);
    limites.registroIp.fallo(ip);
    const b = req.body ?? {};
    if (b.acepta !== true) throw new ErrorHttp(400, 'Debes aceptar las condiciones para postular.');
    const d = {
      nombre: texto(b.nombre, 'Nombre', { max: 120, requerido: true }),
      email: validarEmail(b.email),
      alias: aliasDev(b.alias),
      nacimiento: fecha(b.fecha_nacimiento, 'Fecha de nacimiento', { requerido: true }),
      habilidades: texto(b.habilidades, 'Habilidades', { max: 1000, requerido: true, multilinea: true }),
      bio: texto(b.bio, 'Sobre ti', { max: 2000, multilinea: true }),
      portafolio: urlOpcional(b.portafolio, 'Portafolio'),
      github: urlOpcional(b.github, 'GitHub'),
      disponibilidad: texto(b.disponibilidad, 'Disponibilidad', { max: 200 }),
    };
    const clave = claveNueva(b.password);
    const años = edad(d.nacimiento, hoyISO(config.zona));
    if (años < 0 || años > 100) throw new ErrorHttp(400, 'Fecha de nacimiento: revisa la fecha.');
    const menor = años < 18;
    if (menor && !moduloActivo(db, config, 'menores')) {
      throw new ErrorHttp(400, 'Por ahora solo aceptamos postulaciones de mayores de 18 años. ¡Pronto abriremos para menores!');
    }
    if (años < config.edadMinima) throw new ErrorHttp(400, `Debes tener al menos ${config.edadMinima} años para postular.`);
    let tutorEmail = null;
    if (menor) {
      tutorEmail = validarEmail(b.tutor_email, 'Correo de tu madre, padre o tutor');
      if (tutorEmail === d.email) throw new ErrorHttp(400, 'El correo del tutor debe ser distinto del tuyo.');
    }
    const hash = await hashClave(clave);
    const verificar = correo.configurado;

    const resultado = transaccion(db, () => {
      const existente = db.prepare('SELECT id, rol, verificado FROM usuarios WHERE email = ?').get(d.email);
      if (existente && (existente.verificado === 1 || existente.rol !== 'dev')) {
        throw new ErrorHttp(409, 'Ya existe una cuenta con ese correo. Inicia sesión o usa otro correo.');
      }
      const otroAlias = db.prepare('SELECT usuario_id FROM devs WHERE alias = ?').get(d.alias);
      if (otroAlias && otroAlias.usuario_id !== existente?.id) throw new ErrorHttp(409, 'Ese alias ya está en uso. Elige otro.');

      let tutorId = null;
      let tutorNuevo = false;
      if (tutorEmail) {
        const t = db.prepare('SELECT id, rol FROM usuarios WHERE email = ?').get(tutorEmail);
        if (t && t.rol !== 'tutor') throw new ErrorHttp(409, 'El correo del tutor ya tiene otro tipo de cuenta. Usa otro correo.');
        if (t) tutorId = t.id;
        else {
          tutorId = Number(db.prepare(`INSERT INTO usuarios (email, rol, nombre, verificado) VALUES (?, 'tutor', '', 0)`).run(tutorEmail).lastInsertRowid);
          tutorNuevo = true;
        }
      }

      let id;
      if (existente) {
        // Postulación que nunca se confirmó: se reemplaza.
        id = existente.id;
        db.prepare(`UPDATE usuarios SET nombre = ?, clave_hash = ?, actualizado_en = ${AHORA_SQL} WHERE id = ?`).run(d.nombre, hash, id);
        db.prepare('DELETE FROM devs WHERE usuario_id = ?').run(id);
      } else {
        id = Number(db.prepare(`INSERT INTO usuarios (email, rol, nombre, clave_hash, verificado) VALUES (?, 'dev', ?, ?, ?)`)
          .run(d.email, d.nombre, hash, verificar ? 0 : 1).lastInsertRowid);
      }
      db.prepare(`INSERT INTO devs (usuario_id, alias, habilidades, bio, portafolio, github, disponibilidad, fecha_nacimiento, tutor_id, max_casos)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, d.alias, d.habilidades, d.bio, d.portafolio, d.github, d.disponibilidad, d.nacimiento, tutorId, menor ? 1 : 2);
      registrar(db, id, 'postulacion_dev', { entidad: 'dev', id, detalle: `${d.alias}${menor ? ' (menor de edad)' : ''}` });
      return { id, tutorId, tutorNuevo };
    });

    if (resultado.tutorId) {
      const ruta = resultado.tutorNuevo ? crearEnlace(db, config, req, resultado.tutorId, 'invitacion').url : `${config.publicUrl}/portal/`;
      if (correo.configurado) {
        correo.enviar({ para: tutorEmail, ...correoAviso({
          asunto: 'Autorización para que tu hijo/a trabaje con furbytes',
          parrafos: [
            `${d.nombre} (${años} años) postuló como desarrollador/a en furbytes e indicó este correo como el de su madre, padre o tutor.`,
            'furbytes recibe proyectos de clientes y los asigna a desarrolladores. Los menores de edad nunca tratan directamente con clientes: toda la comunicación pasa por nosotros.',
            'Para que pueda recibir trabajos necesitamos tu autorización. Desde tu cuenta podrás darla o retirarla cuando quieras y ver sus proyectos y pagos.',
          ],
          boton: { texto: resultado.tutorNuevo ? 'Crear mi cuenta de tutor' : 'Entrar a mi cuenta', url: ruta },
          nota: 'Si no conoces a esta persona, ignora este mensaje: sin tu autorización no se le asignará ningún trabajo.',
        }, config) });
      }
    }
    avisar({ correo, config }, correosAdmins(db), {
      asunto: `Nueva postulación de dev: ${d.alias}`,
      parrafos: [`${d.nombre} (${años} años${menor ? ', menor de edad' : ''}) postuló como dev.`, `Habilidades: ${d.habilidades.slice(0, 300)}`],
      ruta: `/portal/admin/#dev/${resultado.id}`, boton: 'Revisar postulación',
    });

    if (verificar) {
      enviarVerificacion(req, { id: resultado.id, email: d.email, nombre: d.nombre });
      return res.status(201).json({ verificar: true, email: d.email, menor });
    }
    const csrf = iniciarSesion(req, res, resultado.id);
    const u = db.prepare('SELECT id, email, rol, nombre FROM usuarios WHERE id = ?').get(resultado.id);
    res.status(201).json({ usuario: usuarioPublico(u), csrf, menor });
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

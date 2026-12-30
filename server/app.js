// Aplicación Express: sitio estático + API del portal. crearApp() no abre puertos ni
// lee el entorno, así se puede usar tal cual en los tests.
import express from 'express';
import path from 'node:path';
import { cabecerasSeguridad } from './seguridad.js';
import { middlewareSesion, protegerCsrf, requiereRol, requiereSesion, forwardAuth } from './sesiones.js';
import { Limitador } from './limitador.js';
import { ErrorHttp } from './validar.js';
import { rutasAuth } from './rutas/auth.js';
import { rutasCliente } from './rutas/cliente.js';
import { rutasAdmin } from './rutas/admin.js';
import { rutasClienteCasos } from './rutas/cliente-casos.js';
import { rutasDev, rutasTutor } from './rutas/dev.js';
import { rutasAdminCasos } from './rutas/admin-casos.js';
import { rutasAdminUsuarios } from './rutas/admin-usuarios.js';
import { crearCorreo } from './correo.js';
import { crearCloudflare } from './cloudflare.js';
import { rutaEntrante, rutasCorreo } from './buzon.js';
import { rutasAdminCorreo } from './rutas/admin-correo.js';
import { revisarVencimientos } from './avisos.js';
import { registrar } from './casos.js';

const DIR_PUBLICO = path.join(import.meta.dirname, '..', 'public');

export function crearApp({ db, config, correo = crearCorreo(config), cloudflare = crearCloudflare(config) }) {
  const app = express();
  app.disable('x-powered-by');
  // Detrás de Cloudflare Tunnel + Traefik: req.ip se toma de X-Forwarded-For.
  app.set('trust proxy', config.trustProxy);

  const limites = {
    loginIp: new Limitador(config.limites.loginIp),
    loginEmail: new Limitador(config.limites.loginEmail),
    enlaces: new Limitador(config.limites.enlaces),
    claveActual: new Limitador(config.limites.claveActual),
    registroIp: new Limitador(config.limites.registroIp),
    correoIp: new Limitador(config.limites.correoIp),
    correoEmail: new Limitador(config.limites.correoEmail),
  };

  // Limpieza periódica de sesiones caducadas y contadores de intentos.
  const limpieza = setInterval(() => {
    try {
      db.prepare('DELETE FROM sesiones WHERE expira_en < ?').run(Date.now());
      db.prepare('DELETE FROM enlaces WHERE expira_en < ?').run(Date.now() - 30 * 86_400_000);
    } catch (e) {
      console.error('[portal] Error en la limpieza periódica:', e.message);
    }
    for (const l of Object.values(limites)) l.purgar();
  }, 10 * 60_000);
  limpieza.unref();
  // Recordatorios de vencimiento: se revisan cada hora (cada factura recibe cada aviso una sola vez).
  const recordatorios = setInterval(() => {
    if (!correo.configurado) return;
    try {
      revisarVencimientos({ db, config, correo });
    } catch (e) {
      console.error('[portal] Error al revisar vencimientos:', e.message);
    }
  }, 60 * 60_000);
  recordatorios.unref();
  app.locals.correo = correo;
  app.locals.detener = () => {
    clearInterval(limpieza);
    clearInterval(recordatorios);
  };

  app.use(cabecerasSeguridad(config));

  // Healthcheck para Coolify: comprueba también que la base de datos responde.
  app.get('/healthz', (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      db.prepare('SELECT 1 AS ok').get();
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  // La sesión solo se lee donde hace falta (no en cada CSS o imagen).
  app.use(['/api', '/portal/admin', '/portal/api'], middlewareSesion(db, config));

  // Forward-auth de Traefik para proteger el panel de Coolify (GET, sin CSRF ni límite de intentos).
  app.get('/portal/api/forward-auth', forwardAuth(config));

  // Correos entrantes desde el Worker de Cloudflare (autenticado con un secreto; sin sesión ni CSRF).
  app.post('/api/correo/entrante', ...rutaEntrante({ db }));

  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(protegerCsrf(config));
  api.use('/correo/enviar', express.json({ limit: '15mb' }));
  api.use(express.json({ limit: '100kb' }));
  // "Ver como": en solo lectura se rechaza cualquier cambio; con escritura, cada cambio queda en Actividad
  // a nombre del admin que lo hizo.
  api.use((req, res, next) => {
    if (!req.suplantador || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.path.startsWith('/ver-como/') || req.path === '/logout') return next();
    if (!req.suplantador.escritura) {
      throw new ErrorHttp(403, 'Estás viendo esta cuenta en solo lectura. Cambia a lectura y escritura para hacer cambios.');
    }
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      registrar(db, req.suplantador.id, 'accion_como', { entidad: 'usuario', id: req.usuario.id, detalle: `${req.method} ${req.originalUrl}`.slice(0, 300) });
    });
    next();
  });
  api.use(rutasAuth({ db, config, limites, correo }));
  api.use('/cliente', requiereRol('cliente'), rutasCliente({ db, config }), rutasClienteCasos({ db, config, correo }));
  api.use('/dev', requiereRol('dev'), rutasDev({ db, config, correo }));
  api.use('/tutor', requiereRol('tutor'), rutasTutor({ db, config, correo }));
  api.use('/admin', requiereRol('admin'), rutasAdmin({ db, config, correo }), rutasAdminCasos({ db, config, correo, cloudflare }), rutasAdminUsuarios({ db, config, correo }), rutasAdminCorreo({ db, config, cloudflare }));
  api.use('/correo', requiereSesion, rutasCorreo({ db, correo }));
  api.use((req, res) => res.status(404).json({ error: 'No encontrado.' }));
  app.use('/api', api);

  // Las páginas del panel de admin solo se sirven a admins (los datos ya están protegidos en la API).
  app.use('/portal/admin', (req, res, next) => {
    if (req.usuario?.rol === 'admin') return next();
    res.redirect(302, '/portal/');
  });

  app.use(express.static(DIR_PUBLICO, {
    index: ['index.html'],
    dotfiles: 'ignore',
    setHeaders(res, ruta) {
      // HTML, JS y CSS se revalidan siempre (ETag): así un módulo nuevo nunca convive con uno viejo en caché.
      if (/\.(html|js|mjs|css)$/.test(ruta)) res.setHeader('Cache-Control', 'no-cache');
      else if (ruta.endsWith('.asc')) res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      else res.setHeader('Cache-Control', 'public, max-age=3600');
    },
  }));

  app.use((req, res) => {
    res.status(404).type('text/plain; charset=utf-8').send('404 — página no encontrada');
  });

  // Manejador de errores: mensajes de validación al cliente; el resto, genérico y al registro.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    let estado = 500;
    let mensaje = 'Error interno del servidor.';
    if (err instanceof ErrorHttp) {
      estado = err.estado;
      mensaje = err.message;
    } else if (err?.type === 'entity.parse.failed') {
      estado = 400;
      mensaje = 'El cuerpo de la petición no es JSON válido.';
    } else if (err?.type === 'entity.too.large') {
      estado = 413;
      mensaje = 'La petición es demasiado grande.';
    } else if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) {
      estado = err.status;
      mensaje = 'Petición no válida.';
    } else {
      console.error('[portal]', err);
    }
    if (req.originalUrl.startsWith('/api')) return res.status(estado).json({ error: mensaje });
    res.status(estado).type('text/plain; charset=utf-8').send(mensaje);
  });

  return app;
}

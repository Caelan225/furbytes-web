// Utilidades para los tests: app con base de datos en memoria y un cliente HTTP con cookies.
import { crearApp } from '../server/app.js';
import { abrirDb } from '../server/db.js';
import { leerConfig } from '../server/config.js';
import { hashClave } from '../server/seguridad.js';
import { crearCloudflare } from '../server/cloudflare.js';

export const CLAVE = 'una-clave-de-prueba-larga';

export async function montar(env = {}, { correo, fetchCloudflare } = {}) {
  const config = leerConfig({ COOKIE_SECURE: 'false', DB_PATH: ':memory:', PUBLIC_URL: 'https://www.furbytes.xyz', ...env });
  const db = abrirDb(':memory:');
  const extra = {};
  if (correo) extra.correo = correo;
  if (fetchCloudflare) extra.cloudflare = crearCloudflare(config, { fetch: fetchCloudflare });
  const app = crearApp({ db, config, ...extra });
  const servidor = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  return {
    db, config, base,
    nuevoCliente: () => new ClienteHttp(base),
    async crearUsuario({ email, rol = 'cliente', nombre = 'Prueba', clave = CLAVE, activo = 1 }) {
      const hash = clave ? await hashClave(clave) : null;
      const r = db.prepare('INSERT INTO usuarios (email, clave_hash, rol, nombre, activo) VALUES (?, ?, ?, ?, ?)').run(email, hash, rol, nombre, activo);
      return Number(r.lastInsertRowid);
    },
    async cerrar() {
      app.locals.detener();
      servidor.closeAllConnections();
      await new Promise((resolve) => servidor.close(resolve));
      db.close();
    },
  };
}

export class ClienteHttp {
  constructor(base) {
    this.base = base;
    this.cookies = new Map();
    this.csrf = null;
  }

  cabeceraCookie() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  guardarCookies(res) {
    for (const linea of res.headers.getSetCookie()) {
      const [par] = linea.split(';');
      const i = par.indexOf('=');
      const nombre = par.slice(0, i).trim();
      const valor = par.slice(i + 1).trim();
      if (!valor || /expires=Thu, 01 Jan 1970/i.test(linea)) this.cookies.delete(nombre);
      else this.cookies.set(nombre, valor);
    }
  }

  // opciones: csrf (enviar el token, por defecto sí), cabeceras extra, cuerpo crudo y tipo de contenido.
  async pedir(metodo, ruta, cuerpo, { csrf = true, cabeceras = {}, crudo = null, tipo = 'application/json', redirect = 'manual' } = {}) {
    const headers = { ...cabeceras };
    if (this.cookies.size) headers.Cookie = this.cabeceraCookie();
    let body;
    if (metodo !== 'GET' && metodo !== 'HEAD') {
      body = crudo ?? JSON.stringify(cuerpo ?? {});
      if (tipo) headers['Content-Type'] = tipo;
      if (csrf && this.csrf) headers['X-CSRF-Token'] = this.csrf;
    }
    const res = await fetch(this.base + ruta, { method: metodo, headers, body, redirect });
    this.guardarCookies(res);
    const textoRespuesta = await res.text();
    let datos = null;
    try { datos = JSON.parse(textoRespuesta); } catch { datos = textoRespuesta; }
    if (datos && typeof datos === 'object' && typeof datos.csrf === 'string') this.csrf = datos.csrf;
    return { estado: res.status, datos, res };
  }

  get(ruta, opciones) { return this.pedir('GET', ruta, null, opciones); }
  post(ruta, cuerpo, opciones) { return this.pedir('POST', ruta, cuerpo, opciones); }
  put(ruta, cuerpo, opciones) { return this.pedir('PUT', ruta, cuerpo, opciones); }
  delete(ruta, opciones) { return this.pedir('DELETE', ruta, {}, opciones); }

  login(email, password = CLAVE, extra = {}) {
    return this.post('/api/login', { email, password, ...extra });
  }
}

// Crea una factura emitida para un cliente usando la API de admin.
export async function crearFactura(admin, clienteId, { emitir = true, precio = '10000', vence = '2099-12-31', moneda = 'CLP', emision } = {}) {
  const r = await admin.post('/api/admin/facturas', {
    cliente_id: clienteId, moneda, fecha_emision: emision, fecha_vencimiento: vence, emitir,
    lineas: [{ descripcion: 'Desarrollo', cantidad: '1', precio_unitario: precio }],
  });
  if (r.estado !== 201) throw new Error(`No se pudo crear la factura: ${r.estado} ${JSON.stringify(r.datos)}`);
  return r.datos.factura;
}

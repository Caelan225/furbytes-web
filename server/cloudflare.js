// Email Routing de Cloudflare: crea, apaga y borra los reenvíos alias@furbytes.xyz → correo personal del dev.
// Necesita CLOUDFLARE_API_TOKEN con permisos de Email Routing (direcciones de la cuenta y reglas de la zona).
// Sin token no hace nada y el panel sigue con la activación manual.
import { ErrorHttp } from './validar.js';

const API = 'https://api.cloudflare.com/client/v4';
const PREFIJO_REGLA = 'furbytes dev: ';

// Worker de Email Routing: pasa cada correo crudo al portal. Si el portal lo rechaza, Cloudflare devuelve
// el correo al remitente con el motivo.
export const CODIGO_WORKER = `export default {
  async email(message, env) {
    const crudo = await new Response(message.raw).arrayBuffer();
    let res;
    try {
      res = await fetch(env.DESTINO, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.SECRETO, 'Content-Type': 'message/rfc822', 'X-Para': message.to, 'X-De': message.from },
        body: crudo,
      });
    } catch (e) {
      throw new Error('furbytes no está disponible; inténtalo más tarde');
    }
    if (res.status === 404) return message.setReject('Esta dirección no existe');
    if (res.status === 413) return message.setReject('El mensaje es demasiado grande');
    if (!res.ok) throw new Error('furbytes no pudo recibir el mensaje (' + res.status + ')');
  },
};
`;

export function crearCloudflare(config, { fetch: f = globalThis.fetch } = {}) {
  const token = config.cloudflare.token;
  const cuenta = config.cloudflare.cuentaId;
  let zona = config.cloudflare.zonaId || null;

  async function llamar(metodo, ruta, cuerpo) {
    let res;
    try {
      res = await f(`${API}${ruta}`, {
        method: metodo,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ErrorHttp(502, 'No se pudo conectar con Cloudflare. Inténtalo de nuevo en un momento.');
    }
    const datos = await res.json().catch(() => ({}));
    if (!res.ok || datos.success === false) {
      const detalle = (datos.errors || []).map((e) => e.message).filter(Boolean).join('; ') || `HTTP ${res.status}`;
      const sinPermiso = res.status === 401 || res.status === 403;
      throw new ErrorHttp(502, sinPermiso
        ? `Cloudflare rechazó el token (revisa sus permisos de Email Routing): ${detalle}`
        : `Cloudflare respondió con un error: ${detalle}`);
    }
    return datos.result;
  }

  async function zonaId() {
    if (zona) return zona;
    const zonas = await llamar('GET', `/zones?name=${encodeURIComponent(config.cloudflare.dominio)}`);
    if (!zonas?.length) throw new ErrorHttp(502, `Cloudflare no encontró la zona ${config.cloudflare.dominio} (el token necesita "Zona → Leer" o fija CLOUDFLARE_ZONE_ID).`);
    zona = zonas[0].id;
    return zona;
  }

  const direccion = (alias) => `${alias}@${config.cloudflare.dominio}`.toLowerCase();

  async function buscarDestino(email) {
    const lista = await llamar('GET', `/accounts/${cuenta}/email/routing/addresses?per_page=50`);
    return (lista || []).find((d) => d.email.toLowerCase() === email.toLowerCase()) || null;
  }

  async function buscarRegla(alias) {
    const z = await zonaId();
    const reglas = await llamar('GET', `/zones/${z}/email/routing/rules?per_page=50`);
    const a = direccion(alias);
    return (reglas || []).find((r) => (r.matchers || []).some((m) => m.type === 'literal' && m.field === 'to' && String(m.value).toLowerCase() === a)) || null;
  }

  const idRegla = (r) => r.id || r.tag;

  return {
    configurado: Boolean(token && cuenta),

    // Deja el reenvío funcionando: agrega el destino (Cloudflare le manda un correo para confirmarlo) y
    // crea o actualiza la regla. Devuelve si el destino ya está confirmado.
    // Con worker: el correo llega al buzón del portal (no hace falta confirmar ningún destino).
    async activar(alias, destino, { worker = null } = {}) {
      let d = null;
      if (!worker) {
        d = await buscarDestino(destino);
        if (!d) d = await llamar('POST', `/accounts/${cuenta}/email/routing/addresses`, { email: destino });
      }
      const z = await zonaId();
      const cuerpo = {
        name: `${PREFIJO_REGLA}${alias}`, enabled: true,
        matchers: [{ type: 'literal', field: 'to', value: direccion(alias) }],
        actions: [worker ? { type: 'worker', value: [worker] } : { type: 'forward', value: [destino] }],
      };
      const r = await buscarRegla(alias);
      if (r) await llamar('PUT', `/zones/${z}/email/routing/rules/${idRegla(r)}`, cuerpo);
      else await llamar('POST', `/zones/${z}/email/routing/rules`, cuerpo);
      return { destino_verificado: worker ? true : Boolean(d?.verified) };
    },

    // Sube (o actualiza) el Worker que entrega los correos al portal.
    async instalarWorker(nombre, { destino, secreto }) {
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify({
        main_module: 'worker.js',
        compatibility_date: '2025-01-01',
        bindings: [
          { type: 'plain_text', name: 'DESTINO', text: destino },
          { type: 'secret_text', name: 'SECRETO', text: secreto },
        ],
      })], { type: 'application/json' }));
      form.append('worker.js', new Blob([CODIGO_WORKER], { type: 'application/javascript+module' }), 'worker.js');
      let res;
      try {
        res = await f(`${API}/accounts/${cuenta}/workers/scripts/${nombre}`, {
          method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: form, signal: AbortSignal.timeout(30_000),
        });
      } catch {
        throw new ErrorHttp(502, 'No se pudo conectar con Cloudflare. Inténtalo de nuevo en un momento.');
      }
      const datos = await res.json().catch(() => ({}));
      if (!res.ok || datos.success === false) {
        const detalle = (datos.errors || []).map((e) => e.message).filter(Boolean).join('; ') || `HTTP ${res.status}`;
        throw new ErrorHttp(502, res.status === 401 || res.status === 403
          ? `Cloudflare rechazó el token (necesita "Cuenta → Workers Scripts → Edit"): ${detalle}`
          : `Cloudflare no aceptó el Worker: ${detalle}`);
      }
    },

    async desactivar(alias) {
      const r = await buscarRegla(alias);
      if (!r) return;
      const z = await zonaId();
      await llamar('PUT', `/zones/${z}/email/routing/rules/${idRegla(r)}`, { name: r.name, matchers: r.matchers, actions: r.actions, enabled: false });
    },

    async quitar(alias) {
      const r = await buscarRegla(alias);
      if (!r) return;
      const z = await zonaId();
      await llamar('DELETE', `/zones/${z}/email/routing/rules/${idRegla(r)}`);
    },

    // Estado real en Cloudflare, para mostrarlo en la ficha del dev.
    async estado(alias, destino) {
      const [r, d] = await Promise.all([buscarRegla(alias), buscarDestino(destino)]);
      const accion = (r?.actions || [])[0];
      const alWorker = accion?.type === 'worker';
      return {
        regla: r ? (r.enabled ? 'activa' : 'desactivada') : 'no existe',
        al_buzon: alWorker,
        reenvia_a: alWorker ? 'buzón del portal' : ((accion?.type === 'forward' && accion.value) || []).join(', ') || null,
        destino_agregado: Boolean(d),
        destino_verificado: Boolean(d?.verified),
      };
    },
  };
}

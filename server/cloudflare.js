// Email Routing de Cloudflare: crea, apaga y borra los reenvíos alias@furbytes.xyz → correo personal del dev.
// Necesita CLOUDFLARE_API_TOKEN con permisos de Email Routing (direcciones de la cuenta y reglas de la zona).
// Sin token no hace nada y el panel sigue con la activación manual.
import { ErrorHttp } from './validar.js';

const API = 'https://api.cloudflare.com/client/v4';
const PREFIJO_REGLA = 'furbytes dev: ';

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
    async activar(alias, destino) {
      let d = await buscarDestino(destino);
      if (!d) d = await llamar('POST', `/accounts/${cuenta}/email/routing/addresses`, { email: destino });
      const z = await zonaId();
      const cuerpo = {
        name: `${PREFIJO_REGLA}${alias}`, enabled: true,
        matchers: [{ type: 'literal', field: 'to', value: direccion(alias) }],
        actions: [{ type: 'forward', value: [destino] }],
      };
      const r = await buscarRegla(alias);
      if (r) await llamar('PUT', `/zones/${z}/email/routing/rules/${idRegla(r)}`, cuerpo);
      else await llamar('POST', `/zones/${z}/email/routing/rules`, cuerpo);
      return { destino_verificado: Boolean(d?.verified) };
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
      const reenvio = (r?.actions || []).find((a) => a.type === 'forward')?.value || [];
      return {
        regla: r ? (r.enabled ? 'activa' : 'desactivada') : 'no existe',
        reenvia_a: reenvio.join(', ') || null,
        destino_agregado: Boolean(d),
        destino_verificado: Boolean(d?.verified),
      };
    },
  };
}

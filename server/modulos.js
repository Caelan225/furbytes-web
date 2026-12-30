// Módulos que un admin activa o desactiva desde el panel. Si nunca se tocaron, valen lo que diga la
// configuración (variables de entorno); al cambiarlos se guardan en la tabla ajustes.
import { AHORA_SQL } from './db.js';
import { ErrorHttp } from './validar.js';

export const MODULOS = [
  {
    clave: 'registro', nombre: 'Registro de clientes',
    descripcion: 'Cualquiera puede crear una cuenta de cliente desde la web. Apagado, solo tú creas cuentas desde el panel.',
    defecto: (c) => c.registroAbierto,
  },
  {
    clave: 'casos', nombre: 'Casos de clientes',
    descripcion: 'Los clientes envían casos nuevos desde su portal. Apagado, siguen viendo los que ya tienen, pero no pueden enviar más.',
    defecto: () => true,
  },
  {
    clave: 'postulacion', nombre: 'Postulaciones de devs',
    descripcion: 'La página /portal/postular.html acepta postulaciones nuevas de desarrolladores.',
    defecto: (c) => c.postulacionAbierta,
  },
  {
    clave: 'correos_dev', nombre: 'Correos @furbytes.xyz',
    descripcion: 'Los devs pueden pedir su dirección @furbytes.xyz desde su perfil. Las que ya activaste siguen igual.',
    defecto: () => true,
  },
  {
    clave: 'menores', nombre: 'Devs menores de edad',
    descripcion: 'Los menores pueden postular (con autorización de un tutor) y recibir casos. Apagado, no pueden postular ni recibir casos nuevos.',
    aviso: 'Actívalo solo después de revisar los aspectos legales.',
    defecto: (c) => c.menoresHabilitados,
  },
];
const POR_CLAVE = new Map(MODULOS.map((m) => [m.clave, m]));

export function moduloActivo(db, config, clave) {
  const m = POR_CLAVE.get(clave);
  if (!m) throw new Error(`Módulo desconocido: ${clave}`);
  const fila = db.prepare('SELECT valor FROM ajustes WHERE clave = ?').get(`modulo.${clave}`);
  return fila ? fila.valor === '1' : Boolean(m.defecto(config));
}

export function estadoModulos(db, config) {
  return Object.fromEntries(MODULOS.map((m) => [m.clave, moduloActivo(db, config, m.clave)]));
}

export function listaModulos(db, config) {
  return MODULOS.map((m) => {
    const fila = db.prepare('SELECT valor, actualizado_en FROM ajustes WHERE clave = ?').get(`modulo.${m.clave}`);
    return {
      clave: m.clave, nombre: m.nombre, descripcion: m.descripcion, aviso: m.aviso || null,
      activo: fila ? fila.valor === '1' : Boolean(m.defecto(config)), cambiado_en: fila?.actualizado_en || null,
    };
  });
}

export function fijarModulo(db, clave, activo) {
  if (!POR_CLAVE.has(clave)) throw new ErrorHttp(404, 'Módulo no encontrado.');
  db.prepare(`INSERT INTO ajustes (clave, valor) VALUES (?, ?)
    ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = ${AHORA_SQL}`).run(`modulo.${clave}`, activo ? '1' : '0');
}

// Corta una petición si el módulo está apagado.
export function exigirModulo(db, config, clave, textoError) {
  if (!moduloActivo(db, config, clave)) throw new ErrorHttp(403, textoError);
}

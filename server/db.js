// Base de datos SQLite con el módulo integrado node:sqlite (sin dependencias nativas).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const AHORA = `(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;

// Cada migración se aplica una vez; PRAGMA user_version guarda la última aplicada.
// Importes en centésimas de la moneda (CLP 15.000 => 1500000) para no usar decimales flotantes.
const MIGRACIONES = [
  `
  CREATE TABLE usuarios (
    id             INTEGER PRIMARY KEY,
    email          TEXT NOT NULL UNIQUE COLLATE NOCASE,
    clave_hash     TEXT,
    rol            TEXT NOT NULL CHECK (rol IN ('admin','cliente')),
    nombre         TEXT NOT NULL DEFAULT '',
    empresa        TEXT NOT NULL DEFAULT '',
    rut            TEXT NOT NULL DEFAULT '',
    telefono       TEXT NOT NULL DEFAULT '',
    direccion      TEXT NOT NULL DEFAULT '',
    notas_admin    TEXT NOT NULL DEFAULT '',
    activo         INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0,1)),
    creado_en      TEXT NOT NULL DEFAULT ${AHORA},
    actualizado_en TEXT NOT NULL DEFAULT ${AHORA}
  );

  CREATE TABLE sesiones (
    id         TEXT PRIMARY KEY,           -- SHA-256 del token de la cookie (el token no se guarda)
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    csrf       TEXT NOT NULL,
    creada_en  INTEGER NOT NULL,           -- epoch en ms
    expira_en  INTEGER NOT NULL,
    ip         TEXT NOT NULL DEFAULT '',
    agente     TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX sesiones_usuario ON sesiones(usuario_id);
  CREATE INDEX sesiones_expira ON sesiones(expira_en);

  -- Enlaces de un solo uso: invitación (primera contraseña) y restablecimiento.
  CREATE TABLE enlaces (
    id         INTEGER PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    tipo       TEXT NOT NULL CHECK (tipo IN ('invitacion','restablecer')),
    token_hash TEXT NOT NULL UNIQUE,
    expira_en  INTEGER NOT NULL,
    usado_en   INTEGER,
    creado_en  INTEGER NOT NULL
  );
  CREATE INDEX enlaces_usuario ON enlaces(usuario_id);

  CREATE TABLE servicios (
    id                 INTEGER PRIMARY KEY,
    cliente_id         INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    nombre             TEXT NOT NULL,
    descripcion        TEXT NOT NULL DEFAULT '',
    precio             INTEGER NOT NULL CHECK (precio >= 0),
    moneda             TEXT NOT NULL DEFAULT 'CLP',
    periodicidad       TEXT NOT NULL CHECK (periodicidad IN ('unico','mensual','anual')),
    estado             TEXT NOT NULL CHECK (estado IN ('activo','pausado','cancelado')),
    fecha_inicio       TEXT NOT NULL,
    proxima_renovacion TEXT,
    creado_en          TEXT NOT NULL DEFAULT ${AHORA},
    actualizado_en     TEXT NOT NULL DEFAULT ${AHORA}
  );
  CREATE INDEX servicios_cliente ON servicios(cliente_id);

  -- "vencida" no se guarda: se calcula (pendiente con vencimiento pasado).
  -- El número correlativo se asigna al emitir; los borradores no tienen número.
  CREATE TABLE facturas (
    id                INTEGER PRIMARY KEY,
    numero            INTEGER UNIQUE,
    cliente_id        INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    fecha_emision     TEXT NOT NULL,
    fecha_vencimiento TEXT NOT NULL,
    moneda            TEXT NOT NULL DEFAULT 'CLP',
    estado            TEXT NOT NULL CHECK (estado IN ('borrador','pendiente','pagada','anulada')),
    notas             TEXT NOT NULL DEFAULT '',
    total             INTEGER NOT NULL DEFAULT 0,
    pagada_en         TEXT,
    creado_en         TEXT NOT NULL DEFAULT ${AHORA},
    actualizado_en    TEXT NOT NULL DEFAULT ${AHORA}
  );
  CREATE INDEX facturas_cliente ON facturas(cliente_id);

  CREATE TABLE factura_lineas (
    id              INTEGER PRIMARY KEY,
    factura_id      INTEGER NOT NULL REFERENCES facturas(id) ON DELETE CASCADE,
    orden           INTEGER NOT NULL,
    descripcion     TEXT NOT NULL,
    cantidad        REAL NOT NULL CHECK (cantidad > 0),
    precio_unitario INTEGER NOT NULL CHECK (precio_unitario >= 0),
    importe         INTEGER NOT NULL,
    servicio_id     INTEGER REFERENCES servicios(id) ON DELETE SET NULL
  );
  CREATE INDEX lineas_factura ON factura_lineas(factura_id);

  CREATE TABLE pagos (
    id         INTEGER PRIMARY KEY,
    factura_id INTEGER NOT NULL REFERENCES facturas(id) ON DELETE RESTRICT,
    importe    INTEGER NOT NULL CHECK (importe > 0),
    fecha      TEXT NOT NULL,
    metodo     TEXT NOT NULL,
    referencia TEXT NOT NULL DEFAULT '',
    nota       TEXT NOT NULL DEFAULT '',
    creado_en  TEXT NOT NULL DEFAULT ${AHORA}
  );
  CREATE INDEX pagos_factura ON pagos(factura_id);
  `,
  // 2: verificación de correo, enlaces de verificación y control de recordatorios de facturas.
  `
  ALTER TABLE usuarios ADD COLUMN verificado INTEGER NOT NULL DEFAULT 1 CHECK (verificado IN (0,1));

  CREATE TABLE enlaces_nuevo (
    id         INTEGER PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    tipo       TEXT NOT NULL CHECK (tipo IN ('invitacion','restablecer','verificacion')),
    token_hash TEXT NOT NULL UNIQUE,
    expira_en  INTEGER NOT NULL,
    usado_en   INTEGER,
    creado_en  INTEGER NOT NULL
  );
  INSERT INTO enlaces_nuevo SELECT id, usuario_id, tipo, token_hash, expira_en, usado_en, creado_en FROM enlaces;
  DROP TABLE enlaces;
  ALTER TABLE enlaces_nuevo RENAME TO enlaces;
  CREATE INDEX enlaces_usuario ON enlaces(usuario_id);

  ALTER TABLE facturas ADD COLUMN aviso_previo_en TEXT;
  ALTER TABLE facturas ADD COLUMN aviso_vencida_en TEXT;
  `,
  // 3: catálogo de servicios (plantillas que el admin gestiona y usa al crear servicios de clientes).
  `
  CREATE TABLE catalogo (
    id             INTEGER PRIMARY KEY,
    grupo          TEXT NOT NULL DEFAULT '',
    nombre         TEXT NOT NULL,
    descripcion    TEXT NOT NULL DEFAULT '',
    periodicidad   TEXT NOT NULL CHECK (periodicidad IN ('unico','mensual','anual')),
    precio         INTEGER CHECK (precio IS NULL OR precio >= 0),
    moneda         TEXT NOT NULL DEFAULT 'CLP',
    activo         INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0,1)),
    orden          INTEGER NOT NULL DEFAULT 0,
    creado_en      TEXT NOT NULL DEFAULT ${AHORA},
    actualizado_en TEXT NOT NULL DEFAULT ${AHORA}
  );
  INSERT INTO catalogo (grupo, nombre, descripcion, periodicidad, orden) VALUES
    ('Lanzamiento', 'Marca personal', 'Logotipo, paleta de colores y estilo de comunicación.', 'unico', 10),
    ('Lanzamiento', 'Sitio web profesional', 'Presentación, servicios, preguntas frecuentes y contacto. Adaptado a celulares y optimizado para búsquedas locales.', 'unico', 20),
    ('Lanzamiento', 'Perfiles externos', 'Configuración de Google Business, Instagram y directorios del rubro.', 'unico', 30),
    ('Lanzamiento', 'Agenda en línea con pagos', 'Registro de clientes, reserva según disponibilidad y pago al reservar (Mercado Pago o Flow, con Webpay).', 'unico', 40),
    ('Lanzamiento', 'Recordatorios automáticos', 'Recordatorios de citas por correo y WhatsApp.', 'unico', 50),
    ('Lanzamiento', 'Videollamadas integradas', 'Enlace de Google Meet generado automáticamente para cada cita.', 'unico', 60),
    ('Atención al cliente', 'Portal de clientes', 'Citas, reagendamiento y consentimiento informado digital.', 'unico', 70),
    ('Atención al cliente', 'Formularios y cuestionarios', 'Ficha de ingreso y cuestionarios previos a la cita.', 'unico', 80),
    ('Atención al cliente', 'Packs y planes', 'Venta de packs de sesiones o servicios y sesión de evaluación inicial.', 'unico', 90),
    ('Atención al cliente', 'Material de apoyo', 'Sección con material para clientes entre sesiones.', 'unico', 100),
    ('Gestión', 'Fichas y notas privadas cifradas', 'Fichas y notas de acceso exclusivo del profesional, cifradas.', 'unico', 110),
    ('Gestión', 'Panel de gestión', 'Clientes, citas, ingresos y asistencia en un solo lugar.', 'unico', 120),
    ('Gestión', 'Boletas de honorarios', 'Recordatorio de emisión y acceso directo al SII.', 'unico', 130),
    ('Difusión', 'Blog con artículos iniciales', 'Blog integrado con 4 artículos iniciales.', 'unico', 140),
    ('Difusión', 'Kit para redes sociales', 'Plantillas y plan de contenido del primer mes.', 'unico', 150),
    ('Mantención', 'Alojamiento y mantención', 'Alojamiento en el servidor de Furbytes, actualizaciones, respaldos, soporte y ajustes menores.', 'mensual', 160);
  `,
];

export function abrirDb(ruta) {
  const enMemoria = ruta === ':memory:';
  if (!enMemoria) fs.mkdirSync(path.dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (!enMemoria) db.exec('PRAGMA journal_mode = WAL;');
  migrar(db);
  return db;
}

function migrar(db) {
  const actual = Number(db.prepare('PRAGMA user_version').get().user_version);
  for (let v = actual; v < MIGRACIONES.length; v++) {
    transaccion(db, () => {
      db.exec(MIGRACIONES[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

// Transacción síncrona. Admite anidación (las internas se unen a la externa).
const profundidad = new WeakMap();
export function transaccion(db, fn) {
  const nivel = profundidad.get(db) || 0;
  if (nivel > 0) {
    profundidad.set(db, nivel + 1);
    try {
      return fn();
    } finally {
      profundidad.set(db, nivel);
    }
  }
  db.exec('BEGIN IMMEDIATE');
  profundidad.set(db, 1);
  try {
    const resultado = fn();
    db.exec('COMMIT');
    return resultado;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    profundidad.set(db, 0);
  }
}

export const AHORA_SQL = AHORA;

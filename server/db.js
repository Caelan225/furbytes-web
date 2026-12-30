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
  // 4: portal de casos con desarrolladores. Roles nuevos (dev, tutor), perfiles de dev, casos,
  // mensajes, entregas, pagos a devs y registro de actividad. Se reconstruye "usuarios" para
  // ampliar el CHECK del rol: se ejecuta con las claves foráneas desactivadas (ver migrar()).
  { sinFk: true, sql: `
  CREATE TABLE usuarios_nuevo (
    id             INTEGER PRIMARY KEY,
    email          TEXT NOT NULL UNIQUE COLLATE NOCASE,
    clave_hash     TEXT,
    rol            TEXT NOT NULL CHECK (rol IN ('admin','cliente','dev','tutor')),
    nombre         TEXT NOT NULL DEFAULT '',
    empresa        TEXT NOT NULL DEFAULT '',
    rut            TEXT NOT NULL DEFAULT '',
    telefono       TEXT NOT NULL DEFAULT '',
    direccion      TEXT NOT NULL DEFAULT '',
    notas_admin    TEXT NOT NULL DEFAULT '',
    activo         INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0,1)),
    creado_en      TEXT NOT NULL DEFAULT ${AHORA},
    actualizado_en TEXT NOT NULL DEFAULT ${AHORA},
    verificado     INTEGER NOT NULL DEFAULT 1 CHECK (verificado IN (0,1))
  );
  INSERT INTO usuarios_nuevo (id, email, clave_hash, rol, nombre, empresa, rut, telefono, direccion, notas_admin, activo, creado_en, actualizado_en, verificado)
    SELECT id, email, clave_hash, rol, nombre, empresa, rut, telefono, direccion, notas_admin, activo, creado_en, actualizado_en, verificado FROM usuarios;
  DROP TABLE usuarios;
  ALTER TABLE usuarios_nuevo RENAME TO usuarios;

  CREATE TABLE devs (
    usuario_id       INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
    alias            TEXT NOT NULL UNIQUE COLLATE NOCASE,
    habilidades      TEXT NOT NULL DEFAULT '',
    bio              TEXT NOT NULL DEFAULT '',
    portafolio       TEXT NOT NULL DEFAULT '',
    github           TEXT NOT NULL DEFAULT '',
    disponibilidad   TEXT NOT NULL DEFAULT '',
    fecha_nacimiento TEXT NOT NULL,
    estado           TEXT NOT NULL DEFAULT 'postulando' CHECK (estado IN ('postulando','aprobado','rechazado','suspendido')),
    tutor_id         INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    consentimiento_en TEXT,
    max_casos        INTEGER NOT NULL DEFAULT 2 CHECK (max_casos >= 0),
    horas_semana     INTEGER NOT NULL DEFAULT 10 CHECK (horas_semana >= 0),
    porcentaje       INTEGER NOT NULL DEFAULT 70 CHECK (porcentaje BETWEEN 0 AND 100),
    correo_alias     TEXT UNIQUE COLLATE NOCASE,
    correo_estado    TEXT NOT NULL DEFAULT 'sin_solicitar' CHECK (correo_estado IN ('sin_solicitar','solicitado','activo','desactivado')),
    notas_admin      TEXT NOT NULL DEFAULT '',
    creado_en        TEXT NOT NULL DEFAULT ${AHORA},
    actualizado_en   TEXT NOT NULL DEFAULT ${AHORA}
  );
  CREATE INDEX devs_tutor ON devs(tutor_id);

  CREATE TABLE casos (
    id                INTEGER PRIMARY KEY,
    cliente_id        INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    titulo            TEXT NOT NULL,
    descripcion       TEXT NOT NULL,
    tipo              TEXT NOT NULL DEFAULT '',
    presupuesto       TEXT NOT NULL DEFAULT '',
    plazo             TEXT,
    enlaces           TEXT NOT NULL DEFAULT '',
    estado            TEXT NOT NULL DEFAULT 'recibido' CHECK (estado IN
                        ('recibido','evaluacion','cotizado','aceptado','en_desarrollo','en_revision','entregado','cerrado','rechazado','cancelado')),
    asignado_a        INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    precio            INTEGER CHECK (precio IS NULL OR precio >= 0),
    moneda            TEXT NOT NULL DEFAULT 'CLP',
    pago_dev          INTEGER CHECK (pago_dev IS NULL OR pago_dev >= 0),
    cotizacion        TEXT NOT NULL DEFAULT '',
    entrega_estimada  TEXT,
    instrucciones_dev TEXT NOT NULL DEFAULT '',
    mensaje_entrega   TEXT NOT NULL DEFAULT '',
    factura_id        INTEGER REFERENCES facturas(id) ON DELETE SET NULL,
    notas_admin       TEXT NOT NULL DEFAULT '',
    creado_en         TEXT NOT NULL DEFAULT ${AHORA},
    actualizado_en    TEXT NOT NULL DEFAULT ${AHORA}
  );
  CREATE INDEX casos_cliente ON casos(cliente_id);
  CREATE INDEX casos_asignado ON casos(asignado_a);

  -- canal "cliente": cliente <-> furbytes; canal "dev": dev <-> furbytes. Cliente y dev nunca se ven.
  CREATE TABLE caso_mensajes (
    id        INTEGER PRIMARY KEY,
    caso_id   INTEGER NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    autor_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    canal     TEXT NOT NULL CHECK (canal IN ('cliente','dev')),
    texto     TEXT NOT NULL,
    creado_en TEXT NOT NULL DEFAULT ${AHORA}
  );
  CREATE INDEX caso_mensajes_caso ON caso_mensajes(caso_id, canal);

  CREATE TABLE caso_entregas (
    id          INTEGER PRIMARY KEY,
    caso_id     INTEGER NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    dev_id      INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    nota        TEXT NOT NULL DEFAULT '',
    enlace      TEXT NOT NULL DEFAULT '',
    estado      TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','aprobada','cambios')),
    comentario  TEXT NOT NULL DEFAULT '',
    creado_en   TEXT NOT NULL DEFAULT ${AHORA},
    revisado_en TEXT
  );
  CREATE INDEX caso_entregas_caso ON caso_entregas(caso_id);

  CREATE TABLE pagos_dev (
    id         INTEGER PRIMARY KEY,
    dev_id     INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    caso_id    INTEGER REFERENCES casos(id) ON DELETE SET NULL,
    monto      INTEGER NOT NULL CHECK (monto >= 0),
    moneda     TEXT NOT NULL DEFAULT 'CLP',
    estado     TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','pagado')),
    referencia TEXT NOT NULL DEFAULT '',
    pagado_en  TEXT,
    creado_en  TEXT NOT NULL DEFAULT ${AHORA}
  );
  CREATE INDEX pagos_dev_dev ON pagos_dev(dev_id);

  CREATE TABLE actividad (
    id         INTEGER PRIMARY KEY,
    usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    accion     TEXT NOT NULL,
    entidad    TEXT NOT NULL DEFAULT '',
    entidad_id INTEGER,
    detalle    TEXT NOT NULL DEFAULT '',
    creado_en  TEXT NOT NULL DEFAULT ${AHORA}
  );
  CREATE INDEX actividad_fecha ON actividad(creado_en);
  ` },
  // 5: ajustes editables desde el panel (módulos activables).
  `CREATE TABLE ajustes (
    clave          TEXT PRIMARY KEY,
    valor          TEXT NOT NULL,
    actualizado_en TEXT NOT NULL DEFAULT ${AHORA}
  );`,
  // 6: roles adicionales (una cuenta puede ser, por ejemplo, cliente y dev a la vez).
  `CREATE TABLE usuario_roles (
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    rol        TEXT NOT NULL CHECK (rol IN ('cliente', 'dev', 'tutor')),
    PRIMARY KEY (usuario_id, rol)
  );
  -- 'Ver como': un admin entra al panel de otra cuenta, en solo lectura o con escritura.
  ALTER TABLE sesiones ADD COLUMN como_usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL;
  ALTER TABLE sesiones ADD COLUMN como_escritura INTEGER NOT NULL DEFAULT 0;`,
  // 7: webmail de los correos @furbytes.xyz (recibidos vía Worker de Cloudflare, enviados vía Resend).
  `CREATE TABLE correos (
    id             INTEGER PRIMARY KEY,
    usuario_id     INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    carpeta        TEXT NOT NULL DEFAULT 'entrada' CHECK (carpeta IN ('entrada', 'enviados', 'papelera')),
    origen         TEXT NOT NULL DEFAULT 'entrada' CHECK (origen IN ('entrada', 'enviados')),
    de             TEXT NOT NULL DEFAULT '',
    de_nombre      TEXT NOT NULL DEFAULT '',
    para           TEXT NOT NULL DEFAULT '',
    cc             TEXT NOT NULL DEFAULT '',
    responder_a    TEXT NOT NULL DEFAULT '',
    asunto         TEXT NOT NULL DEFAULT '',
    texto          TEXT NOT NULL DEFAULT '',
    html           TEXT,
    message_id     TEXT,
    en_respuesta_a TEXT,
    referencias    TEXT NOT NULL DEFAULT '',
    leido          INTEGER NOT NULL DEFAULT 0,
    tamano         INTEGER NOT NULL DEFAULT 0,
    fecha          TEXT NOT NULL DEFAULT ${AHORA}
  );
  CREATE INDEX correos_buzon ON correos (usuario_id, carpeta, fecha DESC);
  CREATE TABLE correo_adjuntos (
    id        INTEGER PRIMARY KEY,
    correo_id INTEGER NOT NULL REFERENCES correos(id) ON DELETE CASCADE,
    nombre    TEXT NOT NULL DEFAULT 'adjunto',
    tipo      TEXT NOT NULL DEFAULT 'application/octet-stream',
    tamano    INTEGER NOT NULL DEFAULT 0,
    cid       TEXT,
    datos     BLOB NOT NULL
  );
  CREATE INDEX correo_adjuntos_correo ON correo_adjuntos (correo_id);
  -- Buzón de los admins (el de los devs vive en devs.correo_alias).
  CREATE TABLE buzones (
    usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
    alias      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    creado_en  TEXT NOT NULL DEFAULT ${AHORA}
  );`,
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

// Una migración puede ser texto SQL o { sinFk: true, sql }: las que reconstruyen una tabla referenciada
// por otras se ejecutan con las claves foráneas desactivadas (si no, DROP TABLE borraría en cascada)
// y se comprueba la integridad antes de confirmar.
function migrar(db) {
  const actual = Number(db.prepare('PRAGMA user_version').get().user_version);
  for (let v = actual; v < MIGRACIONES.length; v++) {
    const m = typeof MIGRACIONES[v] === 'string' ? { sql: MIGRACIONES[v] } : MIGRACIONES[v];
    if (m.sinFk) db.exec('PRAGMA foreign_keys = OFF;');
    try {
      transaccion(db, () => {
        db.exec(m.sql);
        if (m.sinFk) {
          const rotas = db.prepare('PRAGMA foreign_key_check').all();
          if (rotas.length) throw new Error(`Migración : claves foráneas rotas ().`);
        }
        db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    } finally {
      if (m.sinFk) db.exec('PRAGMA foreign_keys = ON;');
    }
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

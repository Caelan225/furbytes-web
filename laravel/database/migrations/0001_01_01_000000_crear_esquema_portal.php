<?php

// Esquema del portal. Replica la versión 7 del esquema de la app Node (server/db.js), con los mismos
// nombres de tablas y columnas, para que la importación de producción sea una copia 1:1 que conserva
// los IDs (ver app/Console/Commands/ImportarNode.php). Cambios respecto a Node:
//   - "sesiones" y "enlaces" se sustituyen por las tablas estándar de Laravel (sessions,
//     password_reset_tokens); la verificación de correo usa URL firmadas.
//   - usuarios.remember_token (recordar sesión de Laravel).
// Importes en centésimas de la moneda (CLP 15.000 => 1500000). Fechas en texto ISO-8601 UTC.

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $ahora = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";

        DB::unprepared(<<<SQL
        CREATE TABLE usuarios (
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
          creado_en      TEXT NOT NULL DEFAULT $ahora,
          actualizado_en TEXT NOT NULL DEFAULT $ahora,
          verificado     INTEGER NOT NULL DEFAULT 1 CHECK (verificado IN (0,1)),
          remember_token TEXT
        );

        CREATE TABLE usuario_roles (
          usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
          rol        TEXT NOT NULL CHECK (rol IN ('cliente', 'dev', 'tutor')),
          PRIMARY KEY (usuario_id, rol)
        );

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
          creado_en          TEXT NOT NULL DEFAULT $ahora,
          actualizado_en     TEXT NOT NULL DEFAULT $ahora
        );
        CREATE INDEX servicios_cliente ON servicios(cliente_id);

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
          creado_en         TEXT NOT NULL DEFAULT $ahora,
          actualizado_en    TEXT NOT NULL DEFAULT $ahora,
          aviso_previo_en   TEXT,
          aviso_vencida_en  TEXT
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
          creado_en  TEXT NOT NULL DEFAULT $ahora
        );
        CREATE INDEX pagos_factura ON pagos(factura_id);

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
          creado_en      TEXT NOT NULL DEFAULT $ahora,
          actualizado_en TEXT NOT NULL DEFAULT $ahora,
          publico        INTEGER NOT NULL DEFAULT 0 CHECK (publico IN (0,1)),
          mostrar_precio INTEGER NOT NULL DEFAULT 0 CHECK (mostrar_precio IN (0,1))
        );

        CREATE TABLE devs (
          usuario_id        INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
          alias             TEXT NOT NULL UNIQUE COLLATE NOCASE,
          habilidades       TEXT NOT NULL DEFAULT '',
          bio               TEXT NOT NULL DEFAULT '',
          portafolio        TEXT NOT NULL DEFAULT '',
          github            TEXT NOT NULL DEFAULT '',
          disponibilidad    TEXT NOT NULL DEFAULT '',
          fecha_nacimiento  TEXT NOT NULL,
          estado            TEXT NOT NULL DEFAULT 'postulando' CHECK (estado IN ('postulando','aprobado','rechazado','suspendido')),
          tutor_id          INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
          consentimiento_en TEXT,
          max_casos         INTEGER NOT NULL DEFAULT 2 CHECK (max_casos >= 0),
          horas_semana      INTEGER NOT NULL DEFAULT 10 CHECK (horas_semana >= 0),
          porcentaje        INTEGER NOT NULL DEFAULT 70 CHECK (porcentaje BETWEEN 0 AND 100),
          correo_alias      TEXT UNIQUE COLLATE NOCASE,
          correo_estado     TEXT NOT NULL DEFAULT 'sin_solicitar' CHECK (correo_estado IN ('sin_solicitar','solicitado','activo','desactivado')),
          notas_admin       TEXT NOT NULL DEFAULT '',
          creado_en         TEXT NOT NULL DEFAULT $ahora,
          actualizado_en    TEXT NOT NULL DEFAULT $ahora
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
          creado_en         TEXT NOT NULL DEFAULT $ahora,
          actualizado_en    TEXT NOT NULL DEFAULT $ahora
        );
        CREATE INDEX casos_cliente ON casos(cliente_id);
        CREATE INDEX casos_asignado ON casos(asignado_a);

        CREATE TABLE caso_mensajes (
          id        INTEGER PRIMARY KEY,
          caso_id   INTEGER NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
          autor_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
          canal     TEXT NOT NULL CHECK (canal IN ('cliente','dev')),
          texto     TEXT NOT NULL,
          creado_en TEXT NOT NULL DEFAULT $ahora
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
          creado_en   TEXT NOT NULL DEFAULT $ahora,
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
          creado_en  TEXT NOT NULL DEFAULT $ahora
        );
        CREATE INDEX pagos_dev_dev ON pagos_dev(dev_id);

        CREATE TABLE actividad (
          id         INTEGER PRIMARY KEY,
          usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
          accion     TEXT NOT NULL,
          entidad    TEXT NOT NULL DEFAULT '',
          entidad_id INTEGER,
          detalle    TEXT NOT NULL DEFAULT '',
          creado_en  TEXT NOT NULL DEFAULT $ahora
        );
        CREATE INDEX actividad_fecha ON actividad(creado_en);

        CREATE TABLE ajustes (
          clave          TEXT PRIMARY KEY,
          valor          TEXT NOT NULL,
          actualizado_en TEXT NOT NULL DEFAULT $ahora
        );

        CREATE TABLE correos (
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
          fecha          TEXT NOT NULL DEFAULT $ahora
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

        CREATE TABLE buzones (
          usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
          alias      TEXT NOT NULL UNIQUE COLLATE NOCASE,
          creado_en  TEXT NOT NULL DEFAULT $ahora
        );
        SQL);

        // Tablas estándar de Laravel.
        Schema::create('password_reset_tokens', function (Blueprint $table) {
            $table->string('email')->primary();
            $table->string('token');
            $table->timestamp('created_at')->nullable();
        });

        Schema::create('sessions', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->foreignId('user_id')->nullable()->index();
            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->longText('payload');
            $table->integer('last_activity')->index();
        });
    }

    public function down(): void
    {
        foreach (['sessions', 'password_reset_tokens', 'buzones', 'correo_adjuntos', 'correos', 'ajustes', 'actividad',
            'pagos_dev', 'caso_entregas', 'caso_mensajes', 'casos', 'devs', 'catalogo', 'pagos', 'factura_lineas',
            'facturas', 'servicios', 'usuario_roles', 'usuarios'] as $tabla) {
            Schema::dropIfExists($tabla);
        }
    }
};

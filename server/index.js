// Punto de entrada: lee la configuración, abre la base de datos y arranca el servidor.
import { leerConfig } from './config.js';
import { abrirDb } from './db.js';
import { crearApp } from './app.js';
import { asegurarAdminInicial } from './usuarios.js';

const config = leerConfig();

let db;
try {
  db = abrirDb(config.rutaDb);
} catch (e) {
  console.error(`[portal] No se pudo abrir la base de datos en ${config.rutaDb}: ${e.message}`);
  console.error('[portal] Comprueba que el volumen persistente está montado en DATA_DIR y que el usuario "node" puede escribir en él.');
  process.exit(1);
}

await asegurarAdminInicial(db, config);

const app = crearApp({ db, config });
const servidor = app.listen(config.puerto, () => {
  console.log(`[portal] Escuchando en el puerto ${config.puerto} · base de datos: ${config.rutaDb}`);
  if (!config.cookieSegura) console.warn('[portal] AVISO: cookies sin Secure (COOKIE_SECURE=false). Úsalo solo en desarrollo.');
});

function apagar(senal) {
  console.log(`[portal] ${senal} recibido, cerrando…`);
  app.locals.detener();
  servidor.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => apagar('SIGTERM'));
process.on('SIGINT', () => apagar('SIGINT'));

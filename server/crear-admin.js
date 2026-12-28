// Crea un administrador o cambia la contraseña de uno existente.
// Uso:  npm run crear-admin -- correo@ejemplo.com
// La contraseña se pide por teclado (sin mostrarla) o se toma de ADMIN_PASSWORD.
import readline from 'node:readline';
import { leerConfig } from './config.js';
import { abrirDb } from './db.js';
import { crearOActualizarAdmin } from './usuarios.js';

function preguntar(pregunta, oculta) {
  return new Promise((resolve) => {
    const interactivo = Boolean(process.stdin.isTTY);
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: interactivo });
    let silenciar = false;
    if (oculta && interactivo) {
      // Mientras se escribe la contraseña no se repite nada en pantalla.
      rl._writeToOutput = (s) => { if (!silenciar) rl.output.write(s); };
    }
    rl.question(pregunta, (respuesta) => {
      rl.close();
      if (oculta && interactivo) process.stdout.write('\n');
      resolve(respuesta);
    });
    silenciar = true;
  });
}

const correo = process.argv[2];
if (!correo) {
  console.error('Uso: npm run crear-admin -- correo@ejemplo.com');
  process.exit(1);
}

let clave = process.env.ADMIN_PASSWORD;
if (!clave) {
  clave = await preguntar('Contraseña (mínimo 10 caracteres): ', true);
  const repetida = await preguntar('Repite la contraseña: ', true);
  if (clave !== repetida) {
    console.error('Las contraseñas no coinciden.');
    process.exit(1);
  }
}

const config = leerConfig();
const db = abrirDb(config.rutaDb);
try {
  const r = await crearOActualizarAdmin(db, correo, clave);
  console.log(r.creado ? `Administrador creado: ${r.email}` : `Contraseña actualizada para el administrador ${r.email} (sus sesiones se han cerrado).`);
} catch (e) {
  console.error(`No se pudo crear el administrador: ${e.message}`);
  process.exitCode = 1;
} finally {
  db.close();
}

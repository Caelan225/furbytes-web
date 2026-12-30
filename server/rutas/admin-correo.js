// Configuración del correo @furbytes.xyz desde el panel: Worker de Cloudflare (buzones en el portal)
// y el buzón propio de cada admin.
import express from 'express';
import { ErrorHttp } from '../validar.js';
import { aliasCorreo, registrar, DOMINIO_CORREO_DEV } from '../casos.js';
import { buzonDe, aliasLibre, workerInstalado, fijarAjuste, secretoEntrante, NOMBRE_WORKER } from '../buzon.js';
import { transaccion } from '../db.js';

export function rutasAdminCorreo({ db, config, cloudflare }) {
  const r = express.Router();

  const miBuzonAdmin = (id) => db.prepare('SELECT alias FROM buzones WHERE usuario_id = ?').get(id)?.alias ?? null;

  r.get('/correo', (req, res) => {
    const devAlias = db.prepare(`SELECT correo_alias FROM devs WHERE usuario_id = ? AND correo_estado = 'activo'`).get(req.usuario.id)?.correo_alias ?? null;
    res.json({
      cloudflare: cloudflare.configurado,
      worker: workerInstalado(db),
      dominio: DOMINIO_CORREO_DEV,
      buzon: buzonDe(db, req.usuario.id),
      origen: devAlias ? 'dev' : (miBuzonAdmin(req.usuario.id) ? 'admin' : null),
      buzones_activos: db.prepare(`SELECT COUNT(*) AS n FROM devs WHERE correo_estado = 'activo'`).get().n
        + db.prepare('SELECT COUNT(*) AS n FROM buzones').get().n,
    });
  });

  // Instala o actualiza el Worker y pasa todos los buzones activos a entregarse en el portal.
  r.post('/correo/worker', async (req, res) => {
    if (!cloudflare.configurado) throw new ErrorHttp(409, 'Falta CLOUDFLARE_API_TOKEN en el servidor.');
    const secreto = secretoEntrante(db);
    await cloudflare.instalarWorker(NOMBRE_WORKER, { destino: `${config.publicUrl}/api/correo/entrante`, secreto });
    fijarAjuste(db, 'correo.worker', '1');
    const buzones = [
      ...db.prepare(`SELECT d.correo_alias AS alias, u.email FROM devs d JOIN usuarios u ON u.id = d.usuario_id WHERE d.correo_estado = 'activo' AND d.correo_alias IS NOT NULL`).all(),
      ...db.prepare('SELECT b.alias, u.email FROM buzones b JOIN usuarios u ON u.id = b.usuario_id').all(),
    ];
    const fallos = [];
    for (const b of buzones) {
      try { await cloudflare.activar(b.alias, b.email, { worker: NOMBRE_WORKER }); } catch (e) { fallos.push(`${b.alias}: ${e.message}`); }
    }
    registrar(db, req.usuario.id, 'correo_worker', { detalle: `buzones: ${buzones.length}${fallos.length ? `, fallos: ${fallos.length}` : ''}` });
    res.json({ ok: true, buzones: buzones.length, fallos });
  });

  // Buzón propio del admin (si no usa el de su ficha de dev).
  r.put('/correo/buzon', async (req, res) => {
    // Los admins pueden usar direcciones reservadas (contacto@, soporte@, facturas@…).
    const alias = aliasCorreo(req.body?.alias, 'Correo @furbytes.xyz', { reservados: true });
    aliasLibre(db, alias, req.usuario.id);
    const anterior = miBuzonAdmin(req.usuario.id);
    if (cloudflare.configurado) {
      if (anterior && anterior !== alias) await cloudflare.quitar(anterior);
      await cloudflare.activar(alias, req.usuario.email, { worker: workerInstalado(db) ? NOMBRE_WORKER : null });
    }
    transaccion(db, () => {
      db.prepare(`INSERT INTO buzones (usuario_id, alias) VALUES (?, ?) ON CONFLICT(usuario_id) DO UPDATE SET alias = excluded.alias`).run(req.usuario.id, alias);
      registrar(db, req.usuario.id, 'buzon_admin', { detalle: `${alias}@${DOMINIO_CORREO_DEV}` });
    });
    res.json({ buzon: alias });
  });

  r.delete('/correo/buzon', async (req, res) => {
    const anterior = miBuzonAdmin(req.usuario.id);
    if (!anterior) return res.json({ ok: true });
    if (cloudflare.configurado) await cloudflare.quitar(anterior);
    db.prepare('DELETE FROM buzones WHERE usuario_id = ?').run(req.usuario.id);
    registrar(db, req.usuario.id, 'buzon_admin', { detalle: `${anterior}: quitado` });
    res.json({ ok: true });
  });

  return r;
}

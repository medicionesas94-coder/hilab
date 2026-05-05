const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const express = require("express");
const { db } = require("./db");
const { requireAuth, requireAdmin } = require("./auth");
const { aggregateActivities, isCumplida, isApplicable } = require("./progress");

const UPLOAD_ROOT = path.join(__dirname, "..", "uploads");
const EVIDENCE_SUB = "evidencias";
const FIRMA_SUB = "firmas";

const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
]);
const MAX_FILE_BYTES = 8 * 1024 * 1024;

function ensureUploadDirs() {
  fs.mkdirSync(path.join(UPLOAD_ROOT, EVIDENCE_SUB), { recursive: true });
  fs.mkdirSync(path.join(UPLOAD_ROOT, FIRMA_SUB), { recursive: true });
}

function userCanSeeProject(user, proyecto) {
  if (!proyecto) return false;
  if (proyecto.empresa_id == null) return true;
  return user.empresa_id != null && Number(user.empresa_id) === Number(proyecto.empresa_id);
}

function getProyectoOr404(id) {
  return db.prepare("SELECT * FROM proyectos WHERE id = ?").get(Number(id));
}

function activitySelectFragment() {
  return `
    a.id,
    a.modulo_id,
    a.nombre,
    a.criterio_aceptacion,
    a.dictamen,
    a.firma_aceptada,
    a.firma_storage_path,
    a.firma_meta,
    a.enviado_revision_at,
    a.orden,
    (SELECT COUNT(*) FROM actividad_evidencias e WHERE e.actividad_id = a.id) AS evidencia_count
  `;
}

function rowsForProject(proyectoId) {
  return db
    .prepare(
      `
      SELECT ${activitySelectFragment()}
      FROM actividades a
      JOIN modulos m ON m.id = a.modulo_id
      WHERE m.proyecto_id = ?
      ORDER BY m.orden ASC, a.orden ASC, a.id ASC
    `
    )
    .all(Number(proyectoId));
}

function projectPct(proyectoId) {
  return aggregateActivities(rowsForProject(proyectoId)).pct;
}

function modulePct(moduloId) {
  const rows = db
    .prepare(
      `
      SELECT ${activitySelectFragment()}
      FROM actividades a
      WHERE a.modulo_id = ?
      ORDER BY a.orden ASC, a.id ASC
    `
    )
    .all(Number(moduloId));
  return aggregateActivities(rows).pct;
}

function storageDiskPath(rel) {
  const normalized = String(rel || "").replace(/^\/+/, "");
  const full = path.join(UPLOAD_ROOT, normalized);
  if (!full.startsWith(UPLOAD_ROOT)) return null;
  return full;
}

function safeUnlinkByStoragePath(storage_path) {
  const disk = storageDiskPath(storage_path);
  if (disk && fs.existsSync(disk)) {
    try {
      fs.unlinkSync(disk);
    } catch {
      // ignore
    }
  }
}

function deleteFilesForProyecto(proyectoId) {
  const rows = db
    .prepare(
      `
      SELECT e.storage_path AS storage_path
      FROM actividad_evidencias e
      JOIN actividades a ON a.id = e.actividad_id
      JOIN modulos m ON m.id = a.modulo_id
      WHERE m.proyecto_id = ?
      UNION ALL
      SELECT a.firma_storage_path AS storage_path
      FROM actividades a
      JOIN modulos m ON m.id = a.modulo_id
      WHERE m.proyecto_id = ? AND a.firma_storage_path IS NOT NULL
    `
    )
    .all(Number(proyectoId), Number(proyectoId));
  for (const r of rows) safeUnlinkByStoragePath(r.storage_path);
}

function deleteFilesForModulo(moduloId) {
  const rows = db
    .prepare(
      `
      SELECT e.storage_path AS storage_path
      FROM actividad_evidencias e
      JOIN actividades a ON a.id = e.actividad_id
      WHERE a.modulo_id = ?
      UNION ALL
      SELECT a.firma_storage_path AS storage_path
      FROM actividades a
      WHERE a.modulo_id = ? AND a.firma_storage_path IS NOT NULL
    `
    )
    .all(Number(moduloId), Number(moduloId));
  for (const r of rows) safeUnlinkByStoragePath(r.storage_path);
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureUploadDirs();
    cb(null, path.join(UPLOAD_ROOT, EVIDENCE_SUB));
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "") || "";
    const safeExt = ext.length <= 8 ? ext : "";
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_BYTES, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) return cb(null, true);
    cb(new Error("Tipo de archivo no permitido"));
  },
});

function registerProyectosApi(app) {
  ensureUploadDirs();

  const router = express.Router();
  router.use(requireAuth);

  router.get("/proyectos", (req, res) => {
    const user = req.session.user;
    const rows = db
      .prepare(
        `
        SELECT p.*
        FROM proyectos p
        WHERE p.empresa_id IS NULL OR (? IS NOT NULL AND p.empresa_id = ?)
        ORDER BY p.id ASC
      `
      )
      .all(user.empresa_id, user.empresa_id);

    const out = rows.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      estatus: p.estatus,
      pct_cumplimiento: projectPct(p.id),
      empresa_id: p.empresa_id,
    }));

    res.json({ proyectos: out });
  });

  router.get("/proyectos/:id", (req, res) => {
    const user = req.session.user;
    const p = getProyectoOr404(req.params.id);
    if (!p || !userCanSeeProject(user, p)) return res.status(404).json({ error: "Proyecto no encontrado" });

    const modulos = db
      .prepare(
        `
        SELECT id, proyecto_id, nombre, fecha_inicio, orden
        FROM modulos
        WHERE proyecto_id = ?
        ORDER BY orden ASC, id ASC
      `
      )
      .all(p.id);

    const enriched = modulos.map((m) => {
      const acts = db
        .prepare(
          `
          SELECT ${activitySelectFragment()}
          FROM actividades a
          WHERE a.modulo_id = ?
          ORDER BY a.orden ASC, a.id ASC
        `
        )
        .all(m.id);

      const agg = aggregateActivities(acts);
      const actsOut = acts.map((a) => ({
        ...a,
        cumplida: isCumplida(a),
        aplicable: isApplicable(a.dictamen),
        evidencias: db
          .prepare(
            `SELECT id, original_name, mime, size_bytes, uploaded_at, storage_path
             FROM actividad_evidencias WHERE actividad_id = ? ORDER BY id ASC`
          )
          .all(a.id),
      }));

      return {
        ...m,
        pct_cumplimiento: agg.pct,
        actividades: actsOut,
      };
    });

    res.json({
      proyecto: {
        id: p.id,
        nombre: p.nombre,
        estatus: p.estatus,
        empresa_id: p.empresa_id,
        fecha_inicio: p.fecha_inicio,
        pct_cumplimiento: projectPct(p.id),
      },
      modulos: enriched,
    });
  });

  router.post("/admin/proyectos", requireAdmin, (req, res) => {
    const nombre = String(req.body.nombre || "").trim();
    const estatus = String(req.body.estatus || "activo");
    const empresa_id = req.body.empresa_id != null && req.body.empresa_id !== "" ? Number(req.body.empresa_id) : null;
    const fecha_inicio = req.body.fecha_inicio ? String(req.body.fecha_inicio).trim() : null;
    if (!nombre) return res.status(400).json({ error: "Nombre requerido" });
    if (!["activo", "pausado", "cerrado"].includes(estatus)) return res.status(400).json({ error: "Estatus inválido" });
    const info = db
      .prepare("INSERT INTO proyectos (nombre, estatus, empresa_id, fecha_inicio) VALUES (?, ?, ?, ?)")
      .run(nombre, estatus, empresa_id, fecha_inicio);
    res.json({ ok: true, id: info.lastInsertRowid });
  });

  router.patch("/admin/proyectos/:id", requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const p = getProyectoOr404(id);
    if (!p) return res.status(404).json({ error: "No encontrado" });
    const nombre = req.body.nombre != null ? String(req.body.nombre).trim() : null;
    const estatus = req.body.estatus != null ? String(req.body.estatus) : null;
    const fecha_inicio = Object.prototype.hasOwnProperty.call(req.body, "fecha_inicio")
      ? (req.body.fecha_inicio ? String(req.body.fecha_inicio).trim() : null)
      : undefined;
    const empresa_id = Object.prototype.hasOwnProperty.call(req.body, "empresa_id")
      ? (req.body.empresa_id != null && req.body.empresa_id !== "" ? Number(req.body.empresa_id) : null)
      : undefined;
    if (estatus && !["activo", "pausado", "cerrado"].includes(estatus)) return res.status(400).json({ error: "Estatus inválido" });
    const nextNombre = nombre != null && nombre !== "" ? nombre : p.nombre;
    const nextEstatus = estatus != null && estatus !== "" ? estatus : p.estatus;
    const nextFecha = fecha_inicio === undefined ? p.fecha_inicio : fecha_inicio;
    const nextEmpresa = empresa_id === undefined ? p.empresa_id : empresa_id;

    db.prepare("UPDATE proyectos SET nombre = ?, estatus = ?, empresa_id = ?, fecha_inicio = ? WHERE id = ?").run(
      nextNombre,
      nextEstatus,
      nextEmpresa,
      nextFecha,
      id
    );
    res.json({ ok: true });
  });

  router.delete("/admin/proyectos/:id", requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const p = getProyectoOr404(id);
    if (!p) return res.status(404).json({ error: "No encontrado" });
    deleteFilesForProyecto(id);
    db.prepare("DELETE FROM proyectos WHERE id = ?").run(id);
    res.json({ ok: true });
  });

  router.post("/admin/modulos", requireAdmin, (req, res) => {
    const proyecto_id = Number(req.body.proyecto_id);
    const nombre = String(req.body.nombre || "").trim();
    const fecha_inicio = req.body.fecha_inicio ? String(req.body.fecha_inicio).trim() : null;
    if (!proyecto_id || !nombre) return res.status(400).json({ error: "proyecto_id y nombre son requeridos" });
    const max = db.prepare("SELECT COALESCE(MAX(orden), 0) as m FROM modulos WHERE proyecto_id = ?").get(proyecto_id);
    const orden = Number(max.m) + 1;
    const info = db
      .prepare("INSERT INTO modulos (proyecto_id, nombre, fecha_inicio, orden) VALUES (?, ?, ?, ?)")
      .run(proyecto_id, nombre, fecha_inicio, orden);
    res.json({ ok: true, id: info.lastInsertRowid });
  });

  router.patch("/admin/modulos/:id", requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare("SELECT * FROM modulos WHERE id = ?").get(id);
    if (!row) return res.status(404).json({ error: "No encontrado" });
    const nombre = req.body.nombre != null ? String(req.body.nombre).trim() : row.nombre;
    let fecha_inicio = row.fecha_inicio;
    if (Object.prototype.hasOwnProperty.call(req.body, "fecha_inicio")) {
      fecha_inicio = req.body.fecha_inicio ? String(req.body.fecha_inicio).trim() : null;
    }
    db.prepare(`UPDATE modulos SET nombre = ?, fecha_inicio = ? WHERE id = ?`).run(nombre, fecha_inicio, id);
    res.json({ ok: true });
  });

  router.delete("/admin/modulos/:id", requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare("SELECT id FROM modulos WHERE id = ?").get(id);
    if (!row) return res.status(404).json({ error: "No encontrado" });
    deleteFilesForModulo(id);
    db.prepare("DELETE FROM modulos WHERE id = ?").run(id);
    res.json({ ok: true });
  });

  router.post("/admin/actividades", requireAdmin, (req, res) => {
    const modulo_id = Number(req.body.modulo_id);
    const nombre = String(req.body.nombre || "").trim();
    const criterio_aceptacion = String(req.body.criterio_aceptacion || "").trim();
    const dictamen = String(req.body.dictamen || "pendiente");
    if (!modulo_id || !nombre) return res.status(400).json({ error: "modulo_id y nombre son requeridos" });
    if (!["pendiente", "aprobado", "rechazado", "na"].includes(dictamen)) return res.status(400).json({ error: "Dictamen inválido" });
    const max = db.prepare("SELECT COALESCE(MAX(orden), 0) as m FROM actividades WHERE modulo_id = ?").get(modulo_id);
    const orden = Number(max.m) + 1;
    const info = db
      .prepare(
        `INSERT INTO actividades (modulo_id, nombre, criterio_aceptacion, dictamen, orden)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(modulo_id, nombre, criterio_aceptacion, dictamen, orden);
    res.json({ ok: true, id: info.lastInsertRowid });
  });

  router.patch("/admin/actividades/:id", requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare("SELECT * FROM actividades WHERE id = ?").get(id);
    if (!row) return res.status(404).json({ error: "No encontrado" });
    const nombre = req.body.nombre != null ? String(req.body.nombre).trim() : null;
    const criterio = req.body.criterio_aceptacion != null ? String(req.body.criterio_aceptacion) : null;
    const dictamen = req.body.dictamen != null ? String(req.body.dictamen) : null;
    if (dictamen && !["pendiente", "aprobado", "rechazado", "na"].includes(dictamen)) {
      return res.status(400).json({ error: "Dictamen inválido" });
    }
    db.prepare(
      `UPDATE actividades SET
        nombre = COALESCE(?, nombre),
        criterio_aceptacion = COALESCE(?, criterio_aceptacion),
        dictamen = COALESCE(?, dictamen)
      WHERE id = ?`
    ).run(nombre || null, criterio, dictamen, id);
    res.json({ ok: true });
  });

  router.delete("/admin/actividades/:id", requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const evidencias = db.prepare("SELECT storage_path FROM actividad_evidencias WHERE actividad_id = ?").all(id);
    for (const e of evidencias) {
      const disk = storageDiskPath(e.storage_path);
      if (disk && fs.existsSync(disk)) fs.unlinkSync(disk);
    }
    const act = db.prepare("SELECT firma_storage_path FROM actividades WHERE id = ?").get(id);
    if (act?.firma_storage_path) {
      const disk = storageDiskPath(act.firma_storage_path);
      if (disk && fs.existsSync(disk)) fs.unlinkSync(disk);
    }
    db.prepare("DELETE FROM actividades WHERE id = ?").run(id);
    res.json({ ok: true });
  });

  function assertActivityAccess(req, actividadId) {
    const user = req.session.user;
    const row = db
      .prepare(
        `
        SELECT a.id, m.proyecto_id, p.empresa_id
        FROM actividades a
        JOIN modulos m ON m.id = a.modulo_id
        JOIN proyectos p ON p.id = m.proyecto_id
        WHERE a.id = ?
      `
      )
      .get(Number(actividadId));
    if (!row) return null;
    if (!userCanSeeProject(user, { empresa_id: row.empresa_id })) return null;
    return row;
  }

  router.post("/actividades/:id/evidencias", (req, res, next) => {
    upload.single("file")(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Error al subir" });
      next();
    });
  }, (req, res) => {
    const id = Number(req.params.id);
    const ctx = assertActivityAccess(req, id);
    if (!ctx) return res.status(404).json({ error: "No encontrado" });
    if (!req.file) return res.status(400).json({ error: "Archivo requerido" });

    const rel = path.join(EVIDENCE_SUB, req.file.filename).replace(/\\/g, "/");
    const info = db
      .prepare(
        `INSERT INTO actividad_evidencias (actividad_id, storage_path, original_name, mime, size_bytes, uploaded_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, rel, req.file.originalname, req.file.mimetype, req.file.size, req.session.user.id);

    res.json({
      ok: true,
      evidencia: {
        id: info.lastInsertRowid,
        original_name: req.file.originalname,
        mime: req.file.mimetype,
        size_bytes: req.file.size,
      },
    });
  });

  router.delete("/actividades/:id/evidencias/:eid", (req, res) => {
    const actId = Number(req.params.id);
    const eid = Number(req.params.eid);
    const ctx = assertActivityAccess(req, actId);
    if (!ctx) return res.status(404).json({ error: "No encontrado" });
    const ev = db.prepare("SELECT * FROM actividad_evidencias WHERE id = ? AND actividad_id = ?").get(eid, actId);
    if (!ev) return res.status(404).json({ error: "Evidencia no encontrada" });
    const disk = storageDiskPath(ev.storage_path);
    if (disk && fs.existsSync(disk)) fs.unlinkSync(disk);
    db.prepare("DELETE FROM actividad_evidencias WHERE id = ?").run(eid);
    res.json({ ok: true });
  });

  router.post("/actividades/:id/firma", express.json({ limit: "6mb" }), (req, res) => {
    const id = Number(req.params.id);
    const ctx = assertActivityAccess(req, id);
    if (!ctx) return res.status(404).json({ error: "No encontrado" });

    const dataUrl = String(req.body.imageDataUrl || "");
    const m = /^data:image\/png;base64,(.+)$/i.exec(dataUrl);
    if (!m) return res.status(400).json({ error: "Se requiere imagen PNG en base64 (data URL)" });

    let buf;
    try {
      buf = Buffer.from(m[1], "base64");
    } catch {
      return res.status(400).json({ error: "Base64 inválido" });
    }
    if (buf.length > 2 * 1024 * 1024) return res.status(400).json({ error: "Firma demasiado grande" });

    ensureUploadDirs();
    const fname = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}.png`;
    const rel = path.join(FIRMA_SUB, fname).replace(/\\/g, "/");
    const disk = path.join(UPLOAD_ROOT, rel);
    fs.writeFileSync(disk, buf);

    const prev = db.prepare("SELECT firma_storage_path FROM actividades WHERE id = ?").get(id);
    if (prev?.firma_storage_path) {
      const oldDisk = storageDiskPath(prev.firma_storage_path);
      if (oldDisk && fs.existsSync(oldDisk)) fs.unlinkSync(oldDisk);
    }

    const meta = {
      usuario_id: req.session.user.id,
      usuario_email: req.session.user.email,
      fecha_hora: new Date().toISOString(),
      ip: req.ip,
      user_agent: String(req.headers["user-agent"] || "").slice(0, 500),
    };

    db.prepare(
      `UPDATE actividades SET
        firma_aceptada = 1,
        firma_storage_path = ?,
        firma_meta = ?
      WHERE id = ?`
    ).run(rel, JSON.stringify(meta), id);

    res.json({ ok: true, firma_storage_path: rel, firma_meta: meta });
  });

  router.post("/actividades/:id/limpiar-firma", (req, res) => {
    const id = Number(req.params.id);
    const ctx = assertActivityAccess(req, id);
    if (!ctx) return res.status(404).json({ error: "No encontrado" });
    const prev = db.prepare("SELECT firma_storage_path FROM actividades WHERE id = ?").get(id);
    if (prev?.firma_storage_path) {
      const oldDisk = storageDiskPath(prev.firma_storage_path);
      if (oldDisk && fs.existsSync(oldDisk)) fs.unlinkSync(oldDisk);
    }
    db.prepare(
      `UPDATE actividades SET firma_aceptada = 0, firma_storage_path = NULL, firma_meta = NULL WHERE id = ?`
    ).run(id);
    res.json({ ok: true });
  });

  router.post("/actividades/:id/enviar-revision", (req, res) => {
    const id = Number(req.params.id);
    const ctx = assertActivityAccess(req, id);
    if (!ctx) return res.status(404).json({ error: "No encontrado" });

    const a = db.prepare(`SELECT ${activitySelectFragment()} FROM actividades a WHERE a.id = ?`).get(id);
    const count = Number(a.evidencia_count || 0);
    if (count < 1) return res.status(400).json({ error: "Sube al menos un archivo de evidencia" });
    if (!Number(a.firma_aceptada) || !a.firma_storage_path) {
      return res.status(400).json({ error: "Acepta la firma en el lienzo antes de enviar" });
    }

    db.prepare(`UPDATE actividades SET enviado_revision_at = datetime('now') WHERE id = ?`).run(id);
    res.json({ ok: true, enviado_revision_at: new Date().toISOString() });
  });

  app.use("/api", router);

  app.get("/uploads/:dir/:name", requireAuth, (req, res) => {
    const rel = `${req.params.dir}/${req.params.name}`.replace(/\\/g, "/");
    if (!rel || rel.includes("..")) return res.status(400).end();
    const full = path.join(UPLOAD_ROOT, rel);
    if (!full.startsWith(UPLOAD_ROOT)) return res.status(400).end();
    const user = req.session.user;

    const fromEvidence = db
      .prepare(
        `
        SELECT p.empresa_id
        FROM actividad_evidencias e
        JOIN actividades a ON a.id = e.actividad_id
        JOIN modulos m ON m.id = a.modulo_id
        JOIN proyectos p ON p.id = m.proyecto_id
        WHERE e.storage_path = ?
        LIMIT 1
      `
      )
      .get(rel);

    const fromFirma = db
      .prepare(
        `
        SELECT p.empresa_id
        FROM actividades a
        JOIN modulos m ON m.id = a.modulo_id
        JOIN proyectos p ON p.id = m.proyecto_id
        WHERE a.firma_storage_path = ?
        LIMIT 1
      `
      )
      .get(rel);

    const empRow = fromEvidence || fromFirma;
    if (!empRow) return res.status(404).end();
    if (!userCanSeeProject(user, { empresa_id: empRow.empresa_id })) return res.status(403).end();

    if (!fs.existsSync(full)) return res.status(404).end();
    return res.sendFile(full);
  });
}

module.exports = { registerProyectosApi, UPLOAD_ROOT };

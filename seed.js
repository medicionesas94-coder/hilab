const fs = require("fs");
const path = require("path");
const bcrypt = require("bcrypt");
const { db, initSchema, DB_PATH } = require("./db");

function ensureDbDir() {
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function ensureProyectosDemo() {
  const count = db.prepare("SELECT COUNT(*) as c FROM proyectos").get();
  if (count && count.c > 0) return;

  let empresa = db.prepare("SELECT id FROM empresas ORDER BY id ASC LIMIT 1").get();
  if (!empresa) {
    const info = db.prepare("INSERT INTO empresas (nombre, giro) VALUES (?, ?)").run("Hi Lab Solutions", "Servicios de laboratorio y capacitación");
    empresa = { id: info.lastInsertRowid };
  } else {
    db.prepare("UPDATE empresas SET giro = COALESCE(NULLIF(TRIM(giro), ''), ?) WHERE id = ?").run(
      "Servicios de laboratorio y capacitación",
      empresa.id
    );
  }

  const insertProyecto = db.prepare(
    "INSERT INTO proyectos (nombre, estatus, empresa_id) VALUES (?, 'activo', ?)"
  );
  const insertModulo = db.prepare(
    "INSERT INTO modulos (proyecto_id, nombre, fecha_inicio, orden) VALUES (?, ?, ?, ?)"
  );
  const insertAct = db.prepare(
    `INSERT INTO actividades (modulo_id, nombre, criterio_aceptacion, dictamen, orden)
     VALUES (?, ?, ?, ?, ?)`
  );

  const tx = db.transaction(() => {
    const pid = insertProyecto.run("Implementación ISO/IEC 17025 — Fase 1", empresa.id).lastInsertRowid;

    const m1 = insertModulo.run(pid, "Documentación del sistema de gestión", "2026-01-15", 1).lastInsertRowid;
    insertAct.run(
      m1,
      "Matriz de procedimientos",
      "Lista maestra publicada y aprobada por dirección.",
      "pendiente",
      1
    );
    insertAct.run(
      m1,
      "Política de calidad",
      "Política firmada y comunicada al personal.",
      "aprobado",
      2
    );

    const m2 = insertModulo.run(pid, "Trazabilidad metrológica", "2026-02-01", 2).lastInsertRowid;
    insertAct.run(
      m2,
      "Calibración de balanza analítica",
      "Certificado vigente y evaluación de incertidumbre archivada.",
      "pendiente",
      1
    );
    insertAct.run(
      m2,
      "Actividad no aplicable (ejemplo)",
      "Marcada como N/A; no afecta el %.",
      "na",
      2
    );
  });

  tx();
  console.log("Proyectos demo creados.");
}

function ensureSeeded() {
  ensureDbDir();
  initSchema();

  const hasAdmin = db.prepare("SELECT id FROM users WHERE rol='admin' LIMIT 1").get();
  if (hasAdmin) {
    ensureProyectosDemo();
    return;
  }

  const insertEmpresa = db.prepare("INSERT INTO empresas (nombre, giro) VALUES (?, ?)");
  const insertCurso = db.prepare("INSERT INTO cursos (nombre, descripcion) VALUES (?, ?)");
  const insertUser = db.prepare(
    "INSERT INTO users (nombre, email, password, rol, empresa_id) VALUES (?, ?, ?, ?, ?)"
  );
  const assign = db.prepare("INSERT INTO user_cursos (user_id, curso_id, progreso) VALUES (?, ?, ?)");

  const tx = db.transaction(() => {
    const empresaId = insertEmpresa.run("Hi Lab Solutions", "Servicios de laboratorio y capacitación").lastInsertRowid;

    const cursos = [
      {
        nombre: "Validación de Métodos Analíticos",
        descripcion: "Precisión, exactitud, linealidad, rango, robustez y reporte auditable.",
      },
      {
        nombre: "Incertidumbre de Medición",
        descripcion: "Fuentes de error, modelo de medición, propagación y reporte metrológico.",
      },
      {
        nombre: "Auditorías Internas ISO 17025",
        descripcion: "Requisitos ISO/IEC 17025, hallazgos accionables y mejora continua.",
      },
      {
        nombre: "Buenas Prácticas de Laboratorio",
        descripcion: "Orden, control, registros, trazabilidad y disciplina operativa.",
      },
    ];

    const cursoIds = cursos.map((c) => insertCurso.run(c.nombre, c.descripcion).lastInsertRowid);

    const adminHash = bcrypt.hashSync("Admin123!", 12);
    const userHash = bcrypt.hashSync("Usuario123!", 12);

    const adminId = insertUser.run(
      "Administrador",
      "admin@hilabacademy.com",
      adminHash,
      "admin",
      empresaId
    ).lastInsertRowid;

    const userId = insertUser.run(
      "Usuario Demo",
      "usuario@hilabacademy.com",
      userHash,
      "usuario",
      empresaId
    ).lastInsertRowid;

    assign.run(userId, cursoIds[0], 62);
    assign.run(userId, cursoIds[1], 38);
    assign.run(userId, cursoIds[2], 14);
    assign.run(userId, cursoIds[3], 0);

    assign.run(adminId, cursoIds[0], 0);
  });

  tx();
  ensureProyectosDemo();
  console.log("DB inicializada con datos demo.");
  console.log("Admin: admin@hilabacademy.com / Admin123!");
  console.log("Usuario: usuario@hilabacademy.com / Usuario123!");
}

if (require.main === module) {
  ensureSeeded();
  process.exit(0);
}

module.exports = { ensureSeeded };

const path = require("path");
const Database = require("better-sqlite3");

const DB_PATH = path.join(__dirname, "..", "db", "app.sqlite");
const db = new Database(DB_PATH);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

function migrate() {
  const cols = db.prepare("PRAGMA table_info(empresas)").all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has("giro")) {
    db.exec("ALTER TABLE empresas ADD COLUMN giro TEXT NOT NULL DEFAULT '';");
  }

  const projCols = db.prepare("PRAGMA table_info(proyectos)").all();
  const projNames = new Set(projCols.map((c) => c.name));
  if (!projNames.has("fecha_inicio")) {
    db.exec("ALTER TABLE proyectos ADD COLUMN fecha_inicio TEXT;");
  }
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS empresas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL UNIQUE,
      giro TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      rol TEXT NOT NULL CHECK (rol IN ('admin','usuario')),
      empresa_id INTEGER,
      FOREIGN KEY (empresa_id) REFERENCES empresas(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS cursos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL UNIQUE,
      descripcion TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS user_cursos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      curso_id INTEGER NOT NULL,
      progreso INTEGER NOT NULL DEFAULT 0 CHECK (progreso >= 0 AND progreso <= 100),
      UNIQUE (user_id, curso_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (curso_id) REFERENCES cursos(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS proyectos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      estatus TEXT NOT NULL DEFAULT 'activo' CHECK (estatus IN ('activo','pausado','cerrado')),
      empresa_id INTEGER,
      fecha_inicio TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (empresa_id) REFERENCES empresas(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS modulos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      proyecto_id INTEGER NOT NULL,
      nombre TEXT NOT NULL,
      fecha_inicio TEXT,
      orden INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (proyecto_id) REFERENCES proyectos(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS actividades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      modulo_id INTEGER NOT NULL,
      nombre TEXT NOT NULL,
      criterio_aceptacion TEXT NOT NULL DEFAULT '',
      dictamen TEXT NOT NULL DEFAULT 'pendiente' CHECK (dictamen IN ('pendiente','aprobado','rechazado','na')),
      firma_aceptada INTEGER NOT NULL DEFAULT 0 CHECK (firma_aceptada IN (0,1)),
      firma_storage_path TEXT,
      firma_meta TEXT,
      enviado_revision_at TEXT,
      orden INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (modulo_id) REFERENCES modulos(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS actividad_evidencias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actividad_id INTEGER NOT NULL,
      storage_path TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      uploaded_by INTEGER,
      uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (actividad_id) REFERENCES actividades(id) ON DELETE CASCADE,
      FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_modulos_proyecto ON modulos(proyecto_id);
    CREATE INDEX IF NOT EXISTS idx_actividades_modulo ON actividades(modulo_id);
    CREATE INDEX IF NOT EXISTS idx_evidencias_actividad ON actividad_evidencias(actividad_id);
  `);

  migrate();
}

module.exports = { db, initSchema, DB_PATH };

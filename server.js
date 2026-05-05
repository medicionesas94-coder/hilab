const path = require("path");
const express = require("express");
const session = require("express-session");
const SQLiteStoreFactory = require("connect-sqlite3");

const { db } = require("./src/db");
const { ensureSeeded } = require("./src/seed");
const { requireAuth, requireAdmin } = require("./src/auth");
const { registerProyectosApi } = require("./src/proyectosApi");

const app = express();
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
// Frontend reutiliza los HTML/CSS/JS existentes en la raíz del proyecto.
// La carpeta public/ queda lista para una migración posterior si se desea.
const PUBLIC_DIR = __dirname;

ensureSeeded();

app.disable("x-powered-by");
app.use(express.json({ limit: "8mb" }));
app.use(express.urlencoded({ extended: false }));

const SQLiteStore = SQLiteStoreFactory(session);
app.use(
  session({
    store: new SQLiteStore({
      db: "sessions.sqlite",
      dir: path.join(__dirname, "db"),
    }),
    secret: process.env.SESSION_SECRET || "hilab-academy-dev-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: false
    },
  })
);

// --- Page routes (protected) ---
app.get("/", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "index.html")));
app.get("/login", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "login.html")));

app.get("/dashboard", requireAuth, (req, res) =>
  res.sendFile(path.join(PUBLIC_DIR, "dashboard.html"))
);

app.get("/proyectos.html", requireAuth, (req, res) =>
  res.sendFile(path.join(PUBLIC_DIR, "proyectos.html"))
);

app.get("/proyecto-detalle.html", requireAuth, (req, res) =>
  res.sendFile(path.join(PUBLIC_DIR, "proyecto-detalle.html"))
);

app.get("/proyecto-cronologia.html", requireAuth, (req, res) =>
  res.sendFile(path.join(PUBLIC_DIR, "proyecto-cronologia.html"))
);

app.get("/admin", requireAuth, requireAdmin, (req, res) =>
  res.sendFile(path.join(PUBLIC_DIR, "admin.html"))
);

// Protect course pages behind login
app.get(/^\/curso-.*\.html$/, requireAuth, (req, res) =>
  res.sendFile(path.join(PUBLIC_DIR, req.path.replace(/^\//, "")))
);

// --- Static (public) ---
// Se registra después de rutas protegidas para que no se puedan abrir HTML sin sesión.
app.use(express.static(PUBLIC_DIR, { extensions: ["html"] }));

// --- API ---
app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.get("/api/me", (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: "No autenticado" });
  const u = req.session.user;
  const row = db
    .prepare(
      `
      SELECT e.nombre AS empresa_nombre, e.giro AS empresa_giro
      FROM users u
      LEFT JOIN empresas e ON e.id = u.empresa_id
      WHERE u.id = ?
    `
    )
    .get(u.id);
  return res.json({
    user: {
      ...u,
      empresa_nombre: row?.empresa_nombre ?? null,
      empresa_giro: row?.empresa_giro ?? null,
    },
  });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("connect.sid");
    res.json({ ok: true });
  });
});

app.post("/api/login", async (req, res) => {
  const bcrypt = require("bcrypt");
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");

  if (!email || !password) return res.status(400).json({ error: "Email y contraseña son requeridos" });

  const row = db
    .prepare("SELECT id, nombre, email, password, rol, empresa_id FROM users WHERE email = ?")
    .get(email);

  if (!row) return res.status(401).json({ error: "Credenciales inválidas" });

  const ok = await bcrypt.compare(password, row.password);
  if (!ok) return res.status(401).json({ error: "Credenciales inválidas" });

  req.session.user = {
    id: row.id,
    nombre: row.nombre,
    email: row.email,
    rol: row.rol,
    empresa_id: row.empresa_id,
  };

  return res.json({
    ok: true,
    user: req.session.user,
    redirectTo: "/proyectos.html",
  });
});

app.get("/api/cursos", requireAuth, (req, res) => {
  const userId = req.session.user.id;
  const cursos = db
    .prepare(
      `
      SELECT
        c.id,
        c.nombre,
        c.descripcion,
        uc.progreso
      FROM user_cursos uc
      JOIN cursos c ON c.id = uc.curso_id
      WHERE uc.user_id = ?
      ORDER BY c.id ASC
    `
    )
    .all(userId);

  res.json({ cursos });
});

// --- Admin API ---
app.get("/api/usuarios", requireAuth, requireAdmin, (req, res) => {
  const empresaId = req.query.empresa_id ? Number(req.query.empresa_id) : null;
  const sql = `
    SELECT u.id, u.nombre, u.email, u.rol, u.empresa_id, e.nombre as empresa
    FROM users u
    LEFT JOIN empresas e ON e.id = u.empresa_id
    ${empresaId ? "WHERE u.empresa_id = ?" : ""}
    ORDER BY u.id DESC
  `;
  const users = empresaId ? db.prepare(sql).all(empresaId) : db.prepare(sql).all();
  res.json({ users });
});

app.patch("/api/admin/usuarios/:id", requireAuth, requireAdmin, async (req, res) => {
  const bcrypt = require("bcrypt");
  const id = Number(req.params.id);
  const row = db.prepare("SELECT id, email FROM users WHERE id = ?").get(id);
  if (!row) return res.status(404).json({ error: "No encontrado" });

  const nombre = req.body.nombre != null ? String(req.body.nombre).trim() : null;
  const email = req.body.email != null ? String(req.body.email).trim().toLowerCase() : null;
  const rol = req.body.rol != null ? String(req.body.rol).trim() : null;
  const empresa_id = Object.prototype.hasOwnProperty.call(req.body, "empresa_id")
    ? (req.body.empresa_id ? Number(req.body.empresa_id) : null)
    : undefined;
  const password = req.body.password != null ? String(req.body.password) : null;

  if (rol && !["admin", "usuario"].includes(rol)) return res.status(400).json({ error: "Rol inválido" });

  if (email && email !== row.email) {
    const exists = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (exists) return res.status(409).json({ error: "El email ya existe" });
  }

  let passwordHash = null;
  if (password && password.length < 6) return res.status(400).json({ error: "Contraseña demasiado corta" });
  if (password) passwordHash = await bcrypt.hash(password, 12);

  db.prepare(
    `UPDATE users SET
      nombre = COALESCE(?, nombre),
      email = COALESCE(?, email),
      rol = COALESCE(?, rol),
      empresa_id = CASE WHEN ? IS NOT NULL THEN ? ELSE empresa_id END,
      password = COALESCE(?, password)
    WHERE id = ?`
  ).run(
    nombre || null,
    email || null,
    rol || null,
    empresa_id === undefined ? null : 1,
    empresa_id === undefined ? null : empresa_id,
    passwordHash,
    id
  );

  res.json({ ok: true });
});

app.delete("/api/admin/usuarios/:id", requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare("SELECT id FROM users WHERE id = ?").get(id);
  if (!row) return res.status(404).json({ error: "No encontrado" });
  db.prepare("DELETE FROM users WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.get("/api/empresas", requireAuth, requireAdmin, (_req, res) => {
  const empresas = db.prepare("SELECT id, nombre, giro FROM empresas ORDER BY id DESC").all();
  res.json({ empresas });
});

app.post("/api/crear-empresa", requireAuth, requireAdmin, (req, res) => {
  const nombre = String(req.body.nombre || "").trim();
  const giro = String(req.body.giro || "").trim();
  if (!nombre) return res.status(400).json({ error: "Nombre es requerido" });
  const info = db.prepare("INSERT INTO empresas (nombre, giro) VALUES (?, ?)").run(nombre, giro);
  res.json({ ok: true, id: info.lastInsertRowid });
});

app.get("/api/admin/cursos", requireAuth, requireAdmin, (_req, res) => {
  const cursos = db.prepare("SELECT id, nombre, descripcion FROM cursos ORDER BY id ASC").all();
  res.json({ cursos });
});

app.post("/api/admin/crear-curso", requireAuth, requireAdmin, (req, res) => {
  const nombre = String(req.body.nombre || "").trim();
  const descripcion = String(req.body.descripcion || "").trim();
  if (!nombre) return res.status(400).json({ error: "Nombre es requerido" });
  const info = db.prepare("INSERT INTO cursos (nombre, descripcion) VALUES (?, ?)").run(nombre, descripcion);
  res.json({ ok: true, id: info.lastInsertRowid });
});

app.post("/api/crear-usuario", requireAuth, requireAdmin, async (req, res) => {
  const bcrypt = require("bcrypt");
  const nombre = String(req.body.nombre || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const rol = String(req.body.rol || "usuario").trim();
  const empresa_id = req.body.empresa_id ? Number(req.body.empresa_id) : null;

  if (!nombre || !email || !password) return res.status(400).json({ error: "Nombre, email y contraseña son requeridos" });
  if (!["admin", "usuario"].includes(rol)) return res.status(400).json({ error: "Rol inválido" });

  const exists = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (exists) return res.status(409).json({ error: "El email ya existe" });

  const hash = await bcrypt.hash(password, 12);
  const info = db
    .prepare("INSERT INTO users (nombre, email, password, rol, empresa_id) VALUES (?, ?, ?, ?, ?)")
    .run(nombre, email, hash, rol, empresa_id);

  res.json({ ok: true, id: info.lastInsertRowid });
});

app.post("/api/asignar-curso", requireAuth, requireAdmin, (req, res) => {
  const user_id = Number(req.body.user_id);
  const curso_id = Number(req.body.curso_id);
  const progreso = req.body.progreso != null ? Number(req.body.progreso) : 0;

  if (!user_id || !curso_id) return res.status(400).json({ error: "user_id y curso_id son requeridos" });

  const exists = db
    .prepare("SELECT id FROM user_cursos WHERE user_id = ? AND curso_id = ?")
    .get(user_id, curso_id);

  if (exists) {
    db.prepare("UPDATE user_cursos SET progreso = ? WHERE id = ?").run(progreso, exists.id);
    return res.json({ ok: true, updated: true });
  }

  db.prepare("INSERT INTO user_cursos (user_id, curso_id, progreso) VALUES (?, ?, ?)").run(user_id, curso_id, progreso);
  return res.json({ ok: true, created: true });
});

app.get("/api/admin/progreso", requireAuth, requireAdmin, (req, res) => {
  const userId = req.query.user_id ? Number(req.query.user_id) : null;
  if (!userId) return res.status(400).json({ error: "user_id es requerido" });
  const rows = db
    .prepare(
      `
      SELECT c.id as curso_id, c.nombre, uc.progreso
      FROM user_cursos uc
      JOIN cursos c ON c.id = uc.curso_id
      WHERE uc.user_id = ?
      ORDER BY c.id ASC
    `
    )
    .all(userId);
  res.json({ progreso: rows });
});

registerProyectosApi(app);

// --- 404 fallback ---
app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "No encontrado" });
  }
  res.status(404).sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.listen(PORT, () => {
  console.log(`Hi Lab Academy corriendo en http://localhost:${PORT}`);
});


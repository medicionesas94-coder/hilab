function requireAuth(req, res, next) {
  if (req.session && req.session.user) return next();
  if (req.path.startsWith("/api/")) return res.status(401).json({ error: "No autenticado" });
  return res.redirect("/login");
}

function requireAdmin(req, res, next) {
  if (req.session?.user?.rol === "admin") return next();
  return res.status(403).json({ error: "No autorizado" });
}

module.exports = { requireAuth, requireAdmin };


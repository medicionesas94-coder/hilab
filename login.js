const form = document.getElementById("loginForm");
const statusEl = document.getElementById("status");

function setStatus(text) {
  if (!statusEl) return;
  statusEl.textContent = text || "";
}

function getValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || "").trim() : "";
}

async function login(email, password) {
  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "No se pudo iniciar sesión");
  return data;
}

form?.addEventListener("submit", async (e) => {
  e.preventDefault();
  setStatus("");

  const email = getValue("email").toLowerCase();
  const password = getValue("password");

  if (!email || !password) {
    setStatus("Escribe tu email y contraseña.");
    return;
  }

  try {
    setStatus("Validando acceso…");
    const data = await login(email, password);
    setStatus("Acceso concedido. Redirigiendo…");
    window.location.href = data.redirectTo || "/dashboard";
  } catch (err) {
    setStatus(err instanceof Error ? err.message : "Error de acceso");
  }
});


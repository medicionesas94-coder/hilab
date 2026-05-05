const $ = (s, r = document) => r.querySelector(s);

function setStatus(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text || "";
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Error de API");
  return data;
}

async function loadEmpresas() {
  const { empresas } = await api("/api/empresas");
  const filtro = $("#empresaFiltro");
  const userEmpresa = $("#userEmpresa");
  if (filtro) {
    filtro.innerHTML = `<option value="">Todas</option>` + empresas.map((e) => `<option value="${e.id}">${e.nombre}</option>`).join("");
  }
  if (userEmpresa) {
    userEmpresa.innerHTML = `<option value="">Sin empresa</option>` + empresas.map((e) => `<option value="${e.id}">${e.nombre}</option>`).join("");
  }
  return empresas;
}

async function loadCursos() {
  const { cursos } = await api("/api/admin/cursos");
  const asignarCurso = $("#asignarCurso");
  if (asignarCurso) {
    asignarCurso.innerHTML = cursos.map((c) => `<option value="${c.id}">${c.nombre}</option>`).join("");
  }
  return cursos;
}

async function loadUsers() {
  const filtro = $("#empresaFiltro");
  const empresaId = filtro && filtro.value ? Number(filtro.value) : null;
  const url = empresaId ? `/api/usuarios?empresa_id=${empresaId}` : "/api/usuarios";
  const { users } = await api(url);

  const asignarUser = $("#asignarUser");
  if (asignarUser) {
    asignarUser.innerHTML = users.map((u) => `<option value="${u.id}">${u.nombre} · ${u.email}</option>`).join("");
  }

  const tbody = $("#usersTbody");
  if (!tbody) return users;

  tbody.innerHTML = "";
  for (const u of users) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${u.nombre}</td>
      <td>${u.email}</td>
      <td><span class="pill">${u.rol}</span></td>
      <td>${u.empresa || "—"}</td>
      <td><button class="btn btn-ghost" type="button" data-reset-pass="${u.id}">Restablecer</button></td>
      <td>
        <div class="row" style="gap:8px">
          <button class="btn btn-secondary" type="button" data-edit-user="${u.id}">Modificar</button>
          <button class="btn btn-ghost" type="button" data-del-user="${u.id}">Eliminar</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  }

  // Acciones
  tbody.querySelectorAll("[data-del-user]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.getAttribute("data-del-user"));
      if (!window.confirm(`¿Eliminar el usuario #${id}?`)) return;
      try {
        setStatus("listStatus", "Eliminando…");
        await api(`/api/admin/usuarios/${id}`, { method: "DELETE", body: "{}" });
        setStatus("listStatus", "Usuario eliminado.");
        await loadUsers();
      } catch (e) {
        setStatus("listStatus", e instanceof Error ? e.message : "Error");
      }
    });
  });

  tbody.querySelectorAll("[data-reset-pass]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.getAttribute("data-reset-pass"));
      const pass = window.prompt("Nueva contraseña (mínimo 6 caracteres):");
      if (!pass) return;
      try {
        setStatus("listStatus", "Actualizando contraseña…");
        await api(`/api/admin/usuarios/${id}`, { method: "PATCH", body: JSON.stringify({ password: pass }) });
        setStatus("listStatus", "Contraseña actualizada.");
      } catch (e) {
        setStatus("listStatus", e instanceof Error ? e.message : "Error");
      }
    });
  });

  tbody.querySelectorAll("[data-edit-user]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.getAttribute("data-edit-user"));
      const user = users.find((x) => x.id === id);
      if (!user) return;
      const nombre = window.prompt("Nombre:", user.nombre || "");
      if (nombre == null) return;
      const email = window.prompt("Email:", user.email || "");
      if (email == null) return;
      const rol = window.prompt("Rol (admin/usuario):", user.rol || "usuario");
      if (rol == null) return;
      const empresa_id_txt = window.prompt("Empresa ID (vacío = sin empresa):", user.empresa_id ? String(user.empresa_id) : "");
      if (empresa_id_txt == null) return;
      const empresa_id = empresa_id_txt.trim() ? Number(empresa_id_txt.trim()) : null;
      try {
        setStatus("listStatus", "Guardando cambios…");
        await api(`/api/admin/usuarios/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ nombre, email, rol, empresa_id }),
        });
        setStatus("listStatus", "Usuario actualizado.");
        await loadUsers();
      } catch (e) {
        setStatus("listStatus", e instanceof Error ? e.message : "Error");
      }
    });
  });

  return users;
}

async function refreshAll() {
  setStatus("listStatus", "Cargando…");
  try {
    await loadEmpresas();
    await loadCursos();
    await loadUsers();
    setStatus("listStatus", "");
  } catch (e) {
    setStatus("listStatus", e instanceof Error ? e.message : "Error");
  }
}

$("#refrescarBtn")?.addEventListener("click", refreshAll);
$("#empresaFiltro")?.addEventListener("change", loadUsers);

$("#crearEmpresaBtn")?.addEventListener("click", async () => {
  setStatus("empresaStatus", "");
  const nombre = String($("#empresaNombre")?.value || "").trim();
  if (!nombre) return setStatus("empresaStatus", "Escribe el nombre de la empresa.");
  try {
    setStatus("empresaStatus", "Creando…");
    await api("/api/crear-empresa", { method: "POST", body: JSON.stringify({ nombre }) });
    setStatus("empresaStatus", "Empresa creada.");
    $("#empresaNombre").value = "";
    await refreshAll();
  } catch (e) {
    setStatus("empresaStatus", e instanceof Error ? e.message : "Error");
  }
});

$("#crearUsuarioBtn")?.addEventListener("click", async () => {
  setStatus("userStatus", "");
  const nombre = String($("#userNombre")?.value || "").trim();
  const email = String($("#userEmail")?.value || "").trim();
  const password = String($("#userPass")?.value || "");
  const rol = String($("#userRol")?.value || "usuario");
  const empresa_id = $("#userEmpresa")?.value ? Number($("#userEmpresa").value) : null;

  if (!nombre || !email || !password) return setStatus("userStatus", "Completa nombre, email y contraseña.");
  try {
    setStatus("userStatus", "Creando…");
    await api("/api/crear-usuario", {
      method: "POST",
      body: JSON.stringify({ nombre, email, password, rol, empresa_id }),
    });
    setStatus("userStatus", "Usuario creado.");
    $("#userNombre").value = "";
    $("#userEmail").value = "";
    $("#userPass").value = "";
    await refreshAll();
  } catch (e) {
    setStatus("userStatus", e instanceof Error ? e.message : "Error");
  }
});

$("#crearCursoBtn")?.addEventListener("click", async () => {
  setStatus("cursoStatus", "");
  const nombre = String($("#cursoNombre")?.value || "").trim();
  const descripcion = String($("#cursoDesc")?.value || "").trim();
  if (!nombre) return setStatus("cursoStatus", "Escribe el nombre del curso.");
  try {
    setStatus("cursoStatus", "Creando…");
    await api("/api/admin/crear-curso", { method: "POST", body: JSON.stringify({ nombre, descripcion }) });
    setStatus("cursoStatus", "Curso creado.");
    $("#cursoNombre").value = "";
    $("#cursoDesc").value = "";
    await refreshAll();
  } catch (e) {
    setStatus("cursoStatus", e instanceof Error ? e.message : "Error");
  }
});

$("#asignarBtn")?.addEventListener("click", async () => {
  setStatus("asignarStatus", "");
  const user_id = Number($("#asignarUser")?.value || 0);
  const curso_id = Number($("#asignarCurso")?.value || 0);
  const progreso = Number($("#asignarProgreso")?.value || 0);
  if (!user_id || !curso_id) return setStatus("asignarStatus", "Selecciona usuario y curso.");
  try {
    setStatus("asignarStatus", "Asignando…");
    await api("/api/asignar-curso", { method: "POST", body: JSON.stringify({ user_id, curso_id, progreso }) });
    setStatus("asignarStatus", "Asignación guardada.");
    await loadUsers();
  } catch (e) {
    setStatus("asignarStatus", e instanceof Error ? e.message : "Error");
  }
});

$("#logoutBtn")?.addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST" });
  } finally {
    window.location.href = "/login";
  }
});

refreshAll();


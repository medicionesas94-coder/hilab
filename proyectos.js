const $ = (s, r = document) => r.querySelector(s);
const $all = (s, r = document) => Array.from(r.querySelectorAll(s));

async function api(path, opts = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Error de API");
  return data;
}

function setStatus(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text || "";
}

function initTabs() {
  const tabs = $all(".pm-tab");
  const panels = {
    proyectos: $("#panelProyectos"),
    nuevo: $("#panelNuevo"),
    info: $("#panelInfo"),
  };

  tabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-tab");
      tabs.forEach((b) => {
        b.classList.toggle("is-active", b === btn);
        b.setAttribute("aria-selected", String(b === btn));
      });
      Object.entries(panels).forEach(([k, p]) => {
        if (!p) return;
        const on = k === key;
        p.classList.toggle("is-active", on);
        p.toggleAttribute("hidden", !on);
      });
    });
  });
}

async function load() {
  const { user } = await api("/api/me");
  $("#miEmail").textContent = user.email || "—";
  $("#miEmpresa").textContent = user.empresa_nombre || "—";
  $("#miGiro").textContent = user.empresa_giro || "—";

  const adminLink = $("#linkAdmin");
  if (adminLink) adminLink.hidden = user.rol !== "admin";

  const tabNuevo = $("#tabNuevo");
  const isAdmin = user.rol === "admin";
  if (tabNuevo) tabNuevo.hidden = !isAdmin;

  if (isAdmin) {
    try {
      const { empresas } = await api("/api/empresas");
      const sel = $("#proyNuevoEmpresa");
      if (sel) {
        sel.innerHTML =
          `<option value=\"\">Sin empresa</option>` +
          empresas.map((e) => `<option value=\"${e.id}\">${escapeHtml(e.nombre)}</option>`).join("");
      }
    } catch {
      // no bloquea si no carga empresas
    }

    $("#btnCrearProyecto")?.addEventListener("click", async () => {
      // Blindaje extra: nunca navegues por default
      try {
        window.event?.preventDefault?.();
      } catch {
        /* noop */
      }
      setStatus("statusNuevo", "");
      const nombre = String($("#proyNuevoNombre")?.value || "").trim();
      const estatus = String($("#proyNuevoEstatus")?.value || "activo");
      const fecha_inicio = String($("#proyNuevoFechaInicio")?.value || "").trim() || null;
      const empresa_id = $("#proyNuevoEmpresa")?.value ? Number($("#proyNuevoEmpresa").value) : null;
      if (!nombre) return setStatus("statusNuevo", "Escribe el nombre.");
      try {
        setStatus("statusNuevo", "Creando…");
        const out = await api("/api/admin/proyectos", {
          method: "POST",
          body: JSON.stringify({ nombre, estatus, fecha_inicio, empresa_id }),
        });
        setStatus("statusNuevo", "Proyecto creado. Redirigiendo…");
        if (out?.id) window.location.href = `./proyecto-detalle.html?id=${out.id}`;
      } catch (err) {
        setStatus("statusNuevo", err instanceof Error ? err.message : "Error");
      }
    });
  }

  const { proyectos } = await api("/api/proyectos");
  const tbody = $("#tblProyectos");
  if (!tbody) return;

  if (proyectos.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="pm-muted">No hay proyectos visibles para tu cuenta.</td></tr>`;
    return;
  }

  tbody.innerHTML = proyectos
    .map((p) => {
      const acciones = isAdmin
        ? `<a class="btn btn-secondary" href="./proyecto-detalle.html?id=${p.id}">Acceder a Proyecto</a>
           <button class="btn btn-ghost" type="button" data-del-proy="${p.id}" data-del-name="${escapeAttr(p.nombre)}">Eliminar</button>`
        : `<a class="pm-link" href="./proyecto-detalle.html?id=${p.id}">Ver informe</a>
           <a class="btn btn-secondary" href="./proyecto-cronologia.html?id=${p.id}">Entrar a cronología</a>`;

      return `
      <tr>
        <td>${p.id}</td>
        <td>${escapeHtml(p.nombre)}</td>
        <td><strong>${Number(p.pct_cumplimiento || 0).toFixed(1)}%</strong></td>
        <td><span class="pm-badge ${escapeAttr(p.estatus)}">${escapeHtml(p.estatus)}</span></td>
        <td style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
          ${acciones}
        </td>
      </tr>`;
    })
    .join("");

  if (isAdmin) {
    $all("[data-del-proy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-del-proy"));
        const ok = window.confirm(
          `¿Eliminar el proyecto #${id}?\\n\\nEsto borrará módulos, actividades, evidencias y firmas.`
        );
        if (!ok) return;
        try {
          setStatus("statusProyectos", "Eliminando…");
          await api(`/api/admin/proyectos/${id}`, { method: "DELETE" });
          setStatus("statusProyectos", "Proyecto eliminado.");
          await load();
        } catch (e) {
          setStatus("statusProyectos", e instanceof Error ? e.message : "Error");
        }
      });
    });
  }
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(s) {
  return String(s || "").replace(/[^a-z0-9_-]/gi, "");
}

$("#btnLogout")?.addEventListener("click", async () => {
  await api("/api/logout", { method: "POST", body: "{}" });
  window.location.href = "/login";
});

document.addEventListener("DOMContentLoaded", async () => {
  initTabs();
  try {
    await load();
  } catch (e) {
    window.location.href = "/login";
  }
});

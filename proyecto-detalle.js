const $ = (s, r = document) => r.querySelector(s);
const $all = (s, r = document) => Array.from(r.querySelectorAll(s));

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Error de API");
  return data;
}

function qsId() {
  const u = new URL(window.location.href);
  const id = Number(u.searchParams.get("id"));
  return Number.isFinite(id) ? id : null;
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

class SignaturePad {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this._drawing = false;
    this._last = null;
    this._dpr = 1;
    this._boundMove = (e) => this._onMove(e);
    this._boundUp = (e) => this._onUp(e);
    canvas.addEventListener("pointerdown", (e) => this._onDown(e));
    canvas.addEventListener("pointercancel", () => this._stop());
    window.addEventListener("resize", () => this.resize());
    this.resize();
  }

  resize() {
    const c = this.canvas;
    const rect = c.getBoundingClientRect();
    this._dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.floor(rect.width * this._dpr));
    const h = Math.max(1, Math.floor(rect.height * this._dpr));
    c.width = w;
    c.height = h;
    const ctx = this.ctx;
    ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.strokeStyle = "#0b1220";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }

  clear() {
    const c = this.canvas;
    const ctx = this.ctx;
    const rect = c.getBoundingClientRect();
    ctx.save();
    ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.restore();
    ctx.strokeStyle = "#0b1220";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }

  _pos(e) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  _onDown(e) {
    if (!this.canvas.isConnected) return;
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    this._drawing = true;
    this._last = this._pos(e);
    window.addEventListener("pointermove", this._boundMove, { passive: false });
    window.addEventListener("pointerup", this._boundUp, { passive: true });
  }

  _onMove(e) {
    if (!this._drawing) return;
    e.preventDefault();
    const p = this._pos(e);
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(this._last.x, this._last.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    this._last = p;
  }

  _onUp(e) {
    this._stop();
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
  }

  _stop() {
    this._drawing = false;
    this._last = null;
    window.removeEventListener("pointermove", this._boundMove);
    window.removeEventListener("pointerup", this._boundUp);
  }

  toDataURL() {
    const c = document.createElement("canvas");
    const w = this.canvas.width;
    const h = this.canvas.height;
    c.width = w;
    c.height = h;
    const x = c.getContext("2d");
    if (!x) return "";
    x.drawImage(this.canvas, 0, 0);
    return c.toDataURL("image/png");
  }
}

let detail = null;
let me = null;
let activeModId = null;
let openActId = null;
let proyectoId = null;
let sigPad = null;

function setMainStatus(t) {
  const el = $("#statusMain");
  if (el) el.textContent = t || "";
}

function setAdminStatus(t) {
  const el = $("#statusAdmin");
  if (el) el.textContent = t || "";
}

function evidenciaUrl(storagePath) {
  const parts = String(storagePath || "").split("/");
  if (parts.length < 2) return "#";
  return `/uploads/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts.slice(1).join("/"))}`;
}

async function reload() {
  const data = await api(`/api/proyectos/${proyectoId}`);
  detail = data;
  if (!activeModId && data.modulos[0]) activeModId = data.modulos[0].id;
  if (activeModId && !data.modulos.some((m) => m.id === activeModId)) {
    activeModId = data.modulos[0]?.id ?? null;
  }
  render();
}

function render() {
  if (!detail) return;
  const { proyecto, modulos } = detail;
  $("#hdrTitle").textContent = proyecto.nombre;
  $("#hdrMeta").textContent = `ID ${proyecto.id} · Estatus: ${proyecto.estatus} · Inicio: ${
    proyecto.fecha_inicio ? escapeHtml(proyecto.fecha_inicio) : "—"
  } · Avance global: ${Number(
    proyecto.pct_cumplimiento || 0
  ).toFixed(1)}%`;

  const tabs = $("#modTabs");
  tabs.innerHTML = modulos
    .map((m) => {
      const active = m.id === activeModId;
      const pendientes = (m.actividades || []).filter(
        (a) => Boolean(a.enviado_revision_at) && String(a.dictamen || "pendiente") === "pendiente"
      ).length;
      return `<button type="button" class="pm-mod-tab${active ? " is-active" : ""}" data-mod="${m.id}" role="tab" aria-selected="${active}">
        ${escapeHtml(m.nombre)}
        ${me?.rol === "admin" && pendientes > 0 ? `<span class="pm-mod-alert" title="Pendientes por revisar">${pendientes}</span>` : ""}
      </button>`;
    })
    .join("");

  $all("[data-mod]", tabs).forEach((btn) => {
    btn.addEventListener("click", () => {
      activeModId = Number(btn.getAttribute("data-mod"));
      openActId = null;
      render();
    });
  });

  const mod = modulos.find((m) => m.id === activeModId) || modulos[0];
  const host = $("#modContent");
  if (!mod) {
    host.innerHTML = `<p class="pm-muted">No hay módulos en este proyecto.</p>`;
    return;
  }

  host.innerHTML = `
    <div class="pm-mod-head glass" style="padding:16px;border-radius:18px">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <h2 style="margin:0">${escapeHtml(mod.nombre)}</h2>
        ${
          me?.rol === "admin"
            ? `<button type="button" class="btn btn-ghost" id="btnDelModulo" data-mod-id="${mod.id}">Eliminar módulo</button>`
            : ""
        }
      </div>
      <p class="pm-muted">Fecha inicio: ${mod.fecha_inicio ? escapeHtml(mod.fecha_inicio) : "—"} · Avance del módulo: <strong>${Number(
    mod.pct_cumplimiento || 0
  ).toFixed(1)}%</strong></p>
    </div>
    <div class="pm-table-wrap" style="margin-top:12px">
      <table class="pm-table" aria-label="Actividades">
        <thead>
          <tr>
            <th>Actividad</th>
            <th>Criterio de aceptación</th>
            <th>Dictamen</th>
            <th>Evidencia</th>
            <th>Última evidencia</th>
            <th>Firma</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${mod.actividades
            .map((a) => {
              const ev = a.evidencias?.length || 0;
              const firmaOk = Number(a.firma_aceptada) === 1 && a.firma_storage_path;
              const lastEvidence = (a.evidencias || [])
                .map((e) => e.uploaded_at)
                .filter(Boolean)
                .sort()
                .slice(-1)[0];
              const lastEvidenceText = lastEvidence ? new Date(lastEvidence).toLocaleString() : "—";
              const badge = String(a.dictamen || "pendiente");
              return `
              <tr data-act-row="${a.id}">
                <td><strong>${escapeHtml(a.nombre)}</strong></td>
                <td class="pm-muted">${escapeHtml(a.criterio_aceptacion || "—")}</td>
                <td><span class="pm-badge ${escapeHtml(badge)}">${escapeHtml(badge)}</span></td>
                <td class="pm-muted">${ev} archivo(s)</td>
                <td class="pm-muted">${escapeHtml(lastEvidenceText)}</td>
                <td class="pm-muted">${
                  firmaOk
                    ? `<img class="pm-sig-thumb" alt="Firma" src="${evidenciaUrl(a.firma_storage_path)}" loading="lazy" />`
                    : "Pendiente"
                }</td>
                <td style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
                  <button type="button" class="btn btn-secondary" data-open-act="${a.id}">Gestionar</button>
                  ${me?.rol === "admin" ? `<button type="button" class="btn btn-ghost" data-del-act="${a.id}">Eliminar</button>` : ""}
                </td>
              </tr>
              <tr data-act-drawer="${a.id}" ${openActId === a.id ? "" : "hidden"}>
                <td colspan="7" style="padding:0;border-bottom:none"></td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;

  $all("[data-open-act]", host).forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = Number(btn.getAttribute("data-open-act"));
      openActId = openActId === id ? null : id;
      render();
      if (openActId) {
        mountDrawer(mod, openActId);
      }
    });
  });

  // Admin: eliminar actividad
  if (me?.rol === "admin") {
    $all("[data-del-act]", host).forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-del-act"));
        const ok = window.confirm(
          `¿Eliminar la actividad #${id}?\\n\\nSe borrarán evidencias y firma asociadas.`
        );
        if (!ok) return;
        try {
          setMainStatus("Eliminando actividad…");
          await api(`/api/admin/actividades/${id}`, { method: "DELETE", body: "{}" });
          setMainStatus("Actividad eliminada.");
          openActId = null;
          await reload();
        } catch (e) {
          setMainStatus(e instanceof Error ? e.message : "Error");
        }
      });
    });
  }

  // Admin: eliminar módulo
  const delMod = $("#btnDelModulo");
  if (me?.rol === "admin" && delMod) {
    delMod.addEventListener("click", async () => {
      const mid = Number(delMod.getAttribute("data-mod-id"));
      const ok = window.confirm(
        `¿Eliminar este módulo?\\n\\nSe borrarán sus actividades, evidencias y firmas.`
      );
      if (!ok) return;
      try {
        setAdminStatus("Eliminando módulo…");
        await api(`/api/admin/modulos/${mid}`, { method: "DELETE", body: "{}" });
        setAdminStatus("Módulo eliminado.");
        activeModId = null;
        openActId = null;
        await reload();
      } catch (e) {
        setAdminStatus(e instanceof Error ? e.message : "Error");
      }
    });
  }

  if (openActId) {
    mountDrawer(mod, openActId);
  }

  const sel = $("#actModulo");
  if (sel) {
    sel.innerHTML = modulos.map((m) => `<option value="${m.id}">${escapeHtml(m.nombre)}</option>`).join("");
    if (activeModId) sel.value = String(activeModId);
  }
}

function mountDrawer(mod, actId) {
  const a = mod.actividades.find((x) => x.id === actId);
  if (!a) return;
  const row = document.querySelector(`[data-act-drawer="${actId}"]`);
  const cell = row?.querySelector("td");
  if (!cell) return;

  const canSend =
    (a.evidencias?.length || 0) >= 1 && Number(a.firma_aceptada) === 1 && Boolean(a.firma_storage_path);
  const enviado = Boolean(a.enviado_revision_at);

  cell.innerHTML = `
    <div class="pm-drawer" id="drawerRoot">
      <h3>${escapeHtml(a.nombre)}</h3>
      <p class="pm-muted">Criterio: ${escapeHtml(a.criterio_aceptacion || "—")}</p>

      <div style="margin-top:12px">
        <p class="pm-k">Evidencia (PDF, imágenes, Word · máx. 8&nbsp;MB)</p>
        <div class="pm-drop" id="dropZone" tabindex="0" role="button" aria-label="Zona para soltar archivos">
          Arrastra archivos aquí o <strong>haz clic para seleccionar</strong>
        </div>
        <input type="file" id="fileInput" hidden multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,application/pdf,image/*" />
        <ul class="pm-file-list" id="fileList"></ul>
      </div>

      <div class="pm-sig">
        <p class="pm-k">Firma (ratón o tacto)</p>
        <div class="pm-hint" id="firmaOkHint" ${a.firma_storage_path ? "" : "hidden"}>Firma registrada.</div>
        <canvas id="sigCanvas" width="800" height="360" aria-label="Lienzo de firma" ${a.firma_storage_path ? "hidden" : ""}></canvas>
        <div class="pm-sig-row">
          <button type="button" class="btn btn-ghost" id="btnSigClear">Limpiar</button>
          <button type="button" class="btn btn-primary" id="btnSigAccept">Aceptar firma</button>
          <button type="button" class="btn btn-secondary" id="btnSigRemove" ${a.firma_storage_path ? "" : "hidden"}>Borrar firma</button>
        </div>
      </div>

      <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <button type="button" class="btn btn-primary" id="btnEnviar" ${canSend && !enviado ? "" : "disabled"}>
          Enviar a revisión
        </button>
        <span class="pm-muted" id="enviadoHint">${enviado ? `Enviado el ${escapeHtml(a.enviado_revision_at || "")}` : ""}</span>
      </div>

      <div class="pm-admin" id="drawerAdmin" ${me?.rol === "admin" ? "" : "hidden"} style="border-top:1px solid rgba(200,223,255,0.1);margin-top:14px;padding-top:12px">
        <h4>Dictamen (admin)</h4>
        <div class="pm-sig-row">
          <select id="selDictamen">
            ${["pendiente", "aprobado", "rechazado", "na"]
              .map((d) => `<option value="${d}" ${d === a.dictamen ? "selected" : ""}>${d}</option>`)
              .join("")}
          </select>
          <button type="button" class="btn btn-secondary" id="btnSaveDictamen">Guardar dictamen</button>
        </div>
        <p class="pm-hint">El % de cumplimiento se recalcula al guardar (aprobado + evidencia + firma = cumplida).</p>
      </div>
    </div>
  `;

  const canvas = $("#sigCanvas");
  if (canvas instanceof HTMLCanvasElement && !canvas.hasAttribute("hidden")) sigPad = new SignaturePad(canvas);

  const list = $("#fileList");
  function renderFiles() {
    list.innerHTML = (a.evidencias || [])
      .map(
        (f) => `
      <li class="pm-file">
        <a href="${evidenciaUrl(f.storage_path)}" target="_blank" rel="noopener">${escapeHtml(f.original_name)}</a>
        <button type="button" class="btn btn-ghost" data-del-ev="${f.id}">Eliminar</button>
      </li>`
      )
      .join("");

    $all("[data-del-ev]", list).forEach((btn) => {
      btn.addEventListener("click", async () => {
        const eid = Number(btn.getAttribute("data-del-ev"));
        await api(`/api/actividades/${a.id}/evidencias/${eid}`, { method: "DELETE" });
        await reload();
        openActId = a.id;
        render();
      });
    });
  }

  renderFiles();

  const fileInput = $("#fileInput");
  const drop = $("#dropZone");
  drop.addEventListener("click", () => fileInput.click());
  drop.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });

  ["dragenter", "dragover"].forEach((ev) => {
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.add("is-drag");
    });
  });
  ["dragleave", "drop"].forEach((ev) => {
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.remove("is-drag");
    });
  });
  drop.addEventListener("drop", async (e) => {
    const files = e.dataTransfer?.files;
    if (!files?.length) return;
    await uploadFiles(a.id, files);
  });

  fileInput.addEventListener("change", async () => {
    if (!fileInput.files?.length) return;
    await uploadFiles(a.id, fileInput.files);
    fileInput.value = "";
  });

  $("#btnSigClear")?.addEventListener("click", () => sigPad?.clear());
  $("#btnSigAccept")?.addEventListener("click", async () => {
    setMainStatus("Guardando firma…");
    const url = sigPad.toDataURL();
    await api(`/api/actividades/${a.id}/firma`, { method: "POST", body: JSON.stringify({ imageDataUrl: url }) });
    setMainStatus("Firma guardada.");
    // Limpieza visual inmediata (sin exponer imagen/meta)
    $("#sigCanvas")?.setAttribute("hidden", "true");
    $("#firmaOkHint")?.removeAttribute("hidden");
    await reload();
    openActId = a.id;
    render();
  });
  $("#btnSigRemove")?.addEventListener("click", async () => {
    await api(`/api/actividades/${a.id}/limpiar-firma`, { method: "POST", body: "{}" });
    await reload();
    openActId = a.id;
    render();
  });

  $("#btnEnviar")?.addEventListener("click", async () => {
    setMainStatus("Enviando…");
    await api(`/api/actividades/${a.id}/enviar-revision`, { method: "POST", body: "{}" });
    setMainStatus("Enviado a revisión.");
    await reload();
    openActId = a.id;
    render();
  });

  $("#btnSaveDictamen")?.addEventListener("click", async () => {
    const d = $("#selDictamen")?.value;
    await api(`/api/admin/actividades/${a.id}`, { method: "PATCH", body: JSON.stringify({ dictamen: d }) });
    setMainStatus("Dictamen actualizado.");
    await reload();
    openActId = a.id;
    render();
  });

}

function tryParse(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

async function uploadFiles(actId, files) {
  try {
    for (const file of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", file, file.name);
      const res = await fetch(`/api/actividades/${actId}/evidencias`, {
        method: "POST",
        body: fd,
        credentials: "same-origin",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Error al subir");
    }
    await reload();
    openActId = actId;
    render();
  } catch (e) {
    setMainStatus(e instanceof Error ? e.message : "Error al subir");
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  proyectoId = qsId();
  if (!proyectoId) {
    window.location.href = "/proyectos.html";
    return;
  }

  $("#btnLogout")?.addEventListener("click", async () => {
    await api("/api/logout", { method: "POST", body: "{}" });
    window.location.href = "/login";
  });

  try {
    const { user } = await api("/api/me");
    me = user;
    $("#linkAdmin").hidden = user.rol !== "admin";
    $("#adminTools").hidden = user.rol !== "admin";

    await reload();

    // Admin: hidratar formulario de proyecto
    if (me.rol === "admin") {
      const proyNombre = $("#proyNombre");
      const proyEstatus = $("#proyEstatus");
      const proyFecha = $("#proyFechaInicio");
      const proyEmpresa = $("#proyEmpresa");
      if (proyNombre) proyNombre.value = detail?.proyecto?.nombre || "";
      if (proyEstatus) proyEstatus.value = detail?.proyecto?.estatus || "activo";
      if (proyFecha) proyFecha.value = detail?.proyecto?.fecha_inicio || "";

      try {
        const { empresas } = await api("/api/empresas");
        if (proyEmpresa) {
          proyEmpresa.innerHTML =
            `<option value=\"\">Sin empresa</option>` +
            empresas.map((e) => `<option value=\"${e.id}\">${escapeHtml(e.nombre)}</option>`).join("");
          proyEmpresa.value = detail?.proyecto?.empresa_id != null ? String(detail.proyecto.empresa_id) : "";
        }
      } catch {
        // si falla, no bloquea la edición
      }

      $("#formProyecto")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        setAdminStatus("Guardando proyecto…");
        const nombre = String($("#proyNombre")?.value || "").trim();
        const estatus = String($("#proyEstatus")?.value || "activo");
        const fecha_inicio = String($("#proyFechaInicio")?.value || "").trim() || null;
        const empresa_id = $("#proyEmpresa")?.value ? Number($("#proyEmpresa").value) : null;
        await api(`/api/admin/proyectos/${proyectoId}`, {
          method: "PATCH",
          body: JSON.stringify({ nombre, estatus, fecha_inicio, empresa_id }),
        });
        setAdminStatus("Proyecto actualizado.");
        await reload();
      });

    }

    $("#formModulo")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      setAdminStatus("Creando módulo…");
      const nombre = String($("#modNombre").value || "").trim();
      const fecha_inicio = String($("#modFecha").value || "").trim() || null;
      await api("/api/admin/modulos", {
        method: "POST",
        body: JSON.stringify({ proyecto_id: proyectoId, nombre, fecha_inicio }),
      });
      $("#formModulo").reset();
      setAdminStatus("Módulo creado.");
      await reload();
    });

    $("#formActividad")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      setAdminStatus("Creando actividad…");
      const modulo_id = Number($("#actModulo").value);
      const nombre = String($("#actNombre").value || "").trim();
      const criterio_aceptacion = String($("#actCriterio").value || "");
      const dictamen = String($("#actDictamen").value || "pendiente");
      await api("/api/admin/actividades", {
        method: "POST",
        body: JSON.stringify({ modulo_id, nombre, criterio_aceptacion, dictamen }),
      });
      $("#formActividad").reset();
      setAdminStatus("Actividad creada.");
      await reload();
    });
  } catch (err) {
    window.location.href = "/login";
  }
});

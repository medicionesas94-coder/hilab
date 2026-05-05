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

function setStatus(t) {
  const el = $("#statusMain");
  if (el) el.textContent = t || "";
}

function evidenciaUrl(storagePath) {
  const parts = String(storagePath || "").split("/");
  if (parts.length < 2) return "#";
  return `/uploads/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts.slice(1).join("/"))}`;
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
    const rect = this.canvas.getBoundingClientRect();
    this._dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.floor(rect.width * this._dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * this._dpr));
    this.ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    this.clear();
    this.ctx.strokeStyle = "#0b1220";
    this.ctx.lineWidth = 2;
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";
  }

  clear() {
    const rect = this.canvas.getBoundingClientRect();
    this.ctx.fillStyle = "#ffffff";
    this.ctx.fillRect(0, 0, rect.width, rect.height);
  }

  _pos(e) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  _onDown(e) {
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
    this.ctx.beginPath();
    this.ctx.moveTo(this._last.x, this._last.y);
    this.ctx.lineTo(p.x, p.y);
    this.ctx.stroke();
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
    return this.canvas.toDataURL("image/png");
  }
}

let proyectoId = null;
let detail = null;
let me = null;
let open = { moduloId: null, actividadId: null };

function actividadCumplida(a) {
  return Boolean(a.cumplida);
}

function render() {
  if (!detail) return;
  const { proyecto, modulos } = detail;
  $("#hdrTitle").textContent = proyecto.nombre;
  $("#hdrMeta").textContent = `ID ${proyecto.id} · Estatus: ${proyecto.estatus} · Avance global: ${Number(
    proyecto.pct_cumplimiento || 0
  ).toFixed(1)}%`;

  const btnTabla = $("#btnVerTabla");
  if (btnTabla) btnTabla.href = `./proyecto-detalle.html?id=${proyecto.id}`;

  const tl = $("#timeline");
  tl.innerHTML = modulos
    .map((m) => {
      const isOpen = open.moduloId === m.id;
      const total = m.actividades.filter((a) => a.aplicable).length;
      const done = m.actividades.filter((a) => a.aplicable && a.cumplida).length;
      return `
      <div class="tl-item">
        <span class="tl-dot" aria-hidden="true"></span>
        <div class="tl-card glass">
          <div class="tl-head">
            <div>
              <p class="tl-title">${escapeHtml(m.nombre)}</p>
              <p class="tl-sub">Inicio: ${m.fecha_inicio ? escapeHtml(m.fecha_inicio) : "—"} · Módulo: <strong>${Number(
        m.pct_cumplimiento || 0
      ).toFixed(1)}%</strong> · ${done}/${total} actividades aplicables cumplidas</p>
            </div>
            <div class="tl-actions">
              <button class="btn btn-secondary" type="button" data-toggle-mod="${m.id}">${
        isOpen ? "Ocultar" : "Ver actividades"
      }</button>
            </div>
          </div>
          <div class="tl-body" ${isOpen ? "" : "hidden"}>
            ${renderActividades(m)}
          </div>
        </div>
      </div>`;
    })
    .join("");

  $all("[data-toggle-mod]", tl).forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = Number(btn.getAttribute("data-toggle-mod"));
      open.moduloId = open.moduloId === id ? null : id;
      open.actividadId = null;
      render();
    });
  });

  $all("[data-open-act]", tl).forEach((btn) => {
    btn.addEventListener("click", () => {
      const moduloId = Number(btn.getAttribute("data-mod"));
      const actId = Number(btn.getAttribute("data-open-act"));
      open.moduloId = moduloId;
      open.actividadId = open.actividadId === actId ? null : actId;
      render();
      if (open.actividadId) mountActividad(moduloId, actId);
    });
  });
}

function renderActividades(mod) {
  if (!mod.actividades || mod.actividades.length === 0) {
    return `<p class="pm-muted">No hay actividades en este módulo.</p>`;
  }

  const cards = mod.actividades
    .map((a) => {
      const evCount = a.evidencias?.length || 0;
      const firmaOk = Number(a.firma_aceptada) === 1 && Boolean(a.firma_storage_path);
      const estado =
        a.dictamen === "na"
          ? "N/A"
          : actividadCumplida(a)
            ? "Cumplida"
            : "Incompleta";
      const isOpen = open.actividadId === a.id;
      return `
      <article class="act-card">
        <div class="act-top">
          <div style="min-width:0">
            <p class="act-title">${escapeHtml(a.nombre)}</p>
            <p class="act-crit">${escapeHtml(a.criterio_aceptacion || "—")}</p>
          </div>
          <span class="pm-badge ${escapeHtml(a.dictamen)}">${escapeHtml(a.dictamen)}</span>
        </div>
        <div class="act-meta">
          <span>Evidencia: <strong>${evCount}</strong></span>
          <span>Firma: <strong>${firmaOk ? "sí" : "no"}</strong></span>
          <span>Estado: <strong>${estado}</strong></span>
        </div>
        <div class="act-foot">
          <button class="btn btn-primary" type="button" data-open-act="${a.id}" data-mod="${mod.id}">
            ${isOpen ? "Cerrar" : "Completar actividad"}
          </button>
        </div>
        <div data-act-panel="${a.id}" ${isOpen ? "" : "hidden"} style="margin-top:12px"></div>
      </article>`;
    })
    .join("");

  return `<div class="act-grid">${cards}</div>`;
}

function findActividad(moduloId, actId) {
  const mod = detail.modulos.find((m) => m.id === moduloId);
  const act = mod?.actividades?.find((a) => a.id === actId);
  return { mod, act };
}

async function reload() {
  detail = await api(`/api/proyectos/${proyectoId}`);
  if (!open.moduloId && detail.modulos[0]) open.moduloId = detail.modulos[0].id;
  render();
}

function mountActividad(moduloId, actId) {
  const { act } = findActividad(moduloId, actId);
  const host = document.querySelector(`[data-act-panel="${actId}"]`);
  if (!host || !act) return;

  const canSend =
    (act.evidencias?.length || 0) >= 1 && Number(act.firma_aceptada) === 1 && Boolean(act.firma_storage_path);
  const enviado = Boolean(act.enviado_revision_at);

  host.innerHTML = `
    <div class="pm-drawer">
      <p class="pm-k">Evidencia</p>
      <div class="pm-drop" id="dropZone">Arrastra archivos aquí o <strong>haz clic para seleccionar</strong></div>
      <input type="file" id="fileInput" hidden multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,application/pdf,image/*" />
      <ul class="pm-file-list" id="fileList"></ul>

      <div class="pm-sig">
        <p class="pm-k">Firma</p>
        <canvas id="sigCanvas" aria-label="Lienzo de firma"></canvas>
        <div class="pm-sig-row">
          <button type="button" class="btn btn-ghost" id="btnSigClear">Limpiar</button>
          <button type="button" class="btn btn-primary" id="btnSigAccept">Aceptar firma</button>
        </div>
      </div>

      <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <button type="button" class="btn btn-primary" id="btnEnviar" ${canSend && !enviado ? "" : "disabled"}>
          Enviar a revisión
        </button>
        <span class="pm-muted">${enviado ? `Enviado: ${escapeHtml(act.enviado_revision_at || "")}` : ""}</span>
      </div>

      <div class="pm-admin" ${me?.rol === "admin" ? "" : "hidden"}>
        <h4>Dictamen (admin)</h4>
        <div class="pm-sig-row">
          <select id="selDictamen">
            ${["pendiente", "aprobado", "rechazado", "na"]
              .map((d) => `<option value="${d}" ${d === act.dictamen ? "selected" : ""}>${d}</option>`)
              .join("")}
          </select>
          <button type="button" class="btn btn-secondary" id="btnSaveDictamen">Guardar</button>
        </div>
      </div>
    </div>
  `;

  const list = $("#fileList", host);
  list.innerHTML = (act.evidencias || [])
    .map(
      (f) => `
    <li class="pm-file">
      <a href="${evidenciaUrl(f.storage_path)}" target="_blank" rel="noopener">${escapeHtml(f.original_name)}</a>
      <button type="button" class="btn btn-ghost" data-del-ev="${f.id}">Eliminar</button>
    </li>`
    )
    .join("");

  $all("[data-del-ev]", host).forEach((btn) => {
    btn.addEventListener("click", async () => {
      const eid = Number(btn.getAttribute("data-del-ev"));
      await api(`/api/actividades/${act.id}/evidencias/${eid}`, { method: "DELETE" });
      await reload();
      open.moduloId = moduloId;
      open.actividadId = actId;
      render();
      mountActividad(moduloId, actId);
    });
  });

  const input = $("#fileInput", host);
  const drop = $("#dropZone", host);
  drop.addEventListener("click", () => input.click());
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
    await uploadFiles(act.id, files);
  });
  input.addEventListener("change", async () => {
    if (!input.files?.length) return;
    await uploadFiles(act.id, input.files);
    input.value = "";
  });

  const canvas = $("#sigCanvas", host);
  const sig = new SignaturePad(canvas);
  $("#btnSigClear", host).addEventListener("click", () => sig.clear());
  $("#btnSigAccept", host).addEventListener("click", async () => {
    setStatus("Guardando firma…");
    await api(`/api/actividades/${act.id}/firma`, { method: "POST", body: JSON.stringify({ imageDataUrl: sig.toDataURL() }) });
    setStatus("Firma guardada.");
    await reload();
    open.moduloId = moduloId;
    open.actividadId = actId;
    render();
    mountActividad(moduloId, actId);
  });

  $("#btnEnviar", host).addEventListener("click", async () => {
    setStatus("Enviando…");
    await api(`/api/actividades/${act.id}/enviar-revision`, { method: "POST", body: "{}" });
    setStatus("Enviado a revisión.");
    await reload();
    open.moduloId = moduloId;
    open.actividadId = actId;
    render();
    mountActividad(moduloId, actId);
  });

  $("#btnSaveDictamen", host)?.addEventListener("click", async () => {
    const d = $("#selDictamen", host)?.value;
    await api(`/api/admin/actividades/${act.id}`, { method: "PATCH", body: JSON.stringify({ dictamen: d }) });
    setStatus("Dictamen actualizado.");
    await reload();
    open.moduloId = moduloId;
    open.actividadId = actId;
    render();
    mountActividad(moduloId, actId);
  });
}

async function uploadFiles(actId, files) {
  try {
    for (const file of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", file, file.name);
      const res = await fetch(`/api/actividades/${actId}/evidencias`, { method: "POST", body: fd, credentials: "same-origin" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Error al subir");
    }
    await reload();
  } catch (e) {
    setStatus(e instanceof Error ? e.message : "Error al subir");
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
    await reload();
  } catch {
    window.location.href = "/login";
  }
});


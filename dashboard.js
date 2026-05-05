const $ = (s, r = document) => r.querySelector(s);
const $all = (s, r = document) => Array.from(r.querySelectorAll(s));

async function api(path) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Error de API");
  return data;
}

function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n));
}

function animateNumber(el, to, ms = 700) {
  const from = Number(el.textContent || 0) || 0;
  const start = performance.now();
  const target = Number(to) || 0;

  function tick(now) {
    const t = clamp((now - start) / ms, 0, 1);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = String(Math.round(from + (target - from) * eased));
    if (t < 1) requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
}

function initReveal() {
  const els = $all(".reveal");
  if (els.length === 0) return;
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("is-visible");
          io.unobserve(e.target);
        }
      });
    },
    { threshold: 0.14 }
  );
  els.forEach((el) => io.observe(el));
}

function initDrawer() {
  const drawer = $("#mobileDrawer");
  const openBtn = $(".mobile-menu");
  if (!drawer || !openBtn) return;

  const closeEls = drawer.querySelectorAll("[data-close-drawer]");

  const setOpen = (open) => {
    drawer.classList.toggle("is-open", open);
    drawer.setAttribute("aria-hidden", String(!open));
    openBtn.setAttribute("aria-expanded", String(open));
  };

  openBtn.addEventListener("click", () => setOpen(true));
  closeEls.forEach((el) => el.addEventListener("click", () => setOpen(false)));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setOpen(false);
  });
}

function initHeroCanvas() {
  const canvas = document.getElementById("heroCanvas");
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  let w = 0;
  let h = 0;

  const particles = Array.from({ length: 64 }, () => ({
    x: Math.random(),
    y: Math.random(),
    vx: (Math.random() - 0.5) * 0.12,
    vy: (Math.random() - 0.5) * 0.12,
    r: 1.2 + Math.random() * 2.6,
  }));

  function resize() {
    const rect = canvas.getBoundingClientRect();
    w = Math.max(1, Math.floor(rect.width));
    h = Math.max(1, Math.floor(rect.height));
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);

    const grad = ctx.createRadialGradient(w * 0.2, h * 0.2, 20, w * 0.2, h * 0.2, Math.max(w, h));
    grad.addColorStop(0, "rgba(118, 212, 255, 0.12)");
    grad.addColorStop(0.55, "rgba(78, 166, 255, 0.08)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Update
    for (const p of particles) {
      p.x += p.vx / 60;
      p.y += p.vy / 60;
      if (p.x < 0 || p.x > 1) p.vx *= -1;
      if (p.y < 0 || p.y > 1) p.vy *= -1;
      p.x = clamp(p.x, 0, 1);
      p.y = clamp(p.y, 0, 1);
    }

    // Molecular lines
    ctx.lineWidth = 1;
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const a = particles[i];
        const b = particles[j];
        const ax = a.x * w;
        const ay = a.y * h;
        const bx = b.x * w;
        const by = b.y * h;
        const dx = ax - bx;
        const dy = ay - by;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > 140) continue;
        const alpha = (1 - dist / 140) * 0.26;
        ctx.strokeStyle = `rgba(118, 212, 255, ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    }

    // Particles
    for (const p of particles) {
      const x = p.x * w;
      const y = p.y * h;
      ctx.fillStyle = "rgba(244, 249, 255, 0.55)";
      ctx.beginPath();
      ctx.arc(x, y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(78, 166, 255, 0.35)";
      ctx.beginPath();
      ctx.arc(x, y, p.r * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    requestAnimationFrame(draw);
  }

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  draw();
}

async function hydrateDashboard() {
  const { user } = await api("/api/me");

  const userName = $(".user-name");
  const userRole = $(".user-role");
  if (userName) userName.textContent = user.nombre || "Usuario";
  if (userRole) userRole.textContent = user.rol === "admin" ? "Administrador" : "Usuario";

  const { cursos } = await api("/api/cursos");

  // Stats: Cursos Activos
  const statCursos = document.querySelector('[data-counter="3"]');
  if (statCursos) animateNumber(statCursos, cursos.length, 600);

  // Stats: Progreso Global (promedio)
  const progressAvg =
    cursos.length === 0
      ? 0
      : Math.round(cursos.reduce((acc, c) => acc + Number(c.progreso || 0), 0) / cursos.length);
  const statPct = document.querySelector(".stat-value span[data-counter]");
  if (statPct) animateNumber(statPct, progressAvg, 700);

  // Reemplazar lista de cursos del dashboard por cursos asignados
  const row = $(".course-row");
  if (!row) return;

  const meta = {
    "Validación de Métodos Analíticos": { icon: "Δ", href: "/curso-validacion.html", mod: "Módulos: 8", dur: "Duración: 6 h" },
    "Incertidumbre de Medición": { icon: "σ", href: "/curso-incertidumbre.html", mod: "Módulos: 6", dur: "Duración: 4.5 h" },
    "Auditorías Internas ISO 17025": { icon: "◎", href: "/curso-auditorias.html", mod: "Módulos: 7", dur: "Duración: 5 h" },
    "Buenas Prácticas de Laboratorio": { icon: "⟠", href: "/curso-bpl.html", mod: "Módulos: 5", dur: "Duración: 3 h" },
  };

  row.innerHTML = cursos
    .map((c) => {
      const m = meta[c.nombre] || { icon: "⟡", href: "#", mod: "Módulos: —", dur: "Duración: —" };
      const pct = clamp(Number(c.progreso || 0), 0, 100);
      const desc = c.descripcion || "Curso asignado.";
      return `
        <article class="course glass" role="listitem">
          <div class="course-left">
            <div class="course-icon" aria-hidden="true">${m.icon}</div>
            <div class="course-meta">
              <h3 class="course-title">${c.nombre}</h3>
              <p class="course-desc">${desc}</p>
              <div class="course-tags">
                <span class="tag">${m.mod}</span>
                <span class="tag">${m.dur}</span>
              </div>
            </div>
          </div>
          <div class="course-right">
            <div class="progress" aria-label="Progreso ${pct}%">
              <div class="progress-bar" style="width: ${pct}%"></div>
            </div>
            <p class="progress-text">${pct}% completado</p>
            <a class="btn btn-secondary" href="${m.href}">Continuar</a>
          </div>
        </article>
      `;
    })
    .join("");
}

document.addEventListener("DOMContentLoaded", async () => {
  initReveal();
  initDrawer();
  initHeroCanvas();

  try {
    await hydrateDashboard();
  } catch (e) {
    // Si no hay sesión, enviar a login
    window.location.href = "/login";
  }
});


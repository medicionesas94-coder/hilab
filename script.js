const CONFIG = {
  toEmail: "contacto@hilabsolutions.com",
  whatsappNumberE164: "5210000000000",
};

function $(selector, root = document) {
  return root.querySelector(selector);
}

function $all(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

function setText(el, text) {
  if (!el) return;
  el.textContent = text;
}

function isValidEmail(email) {
  const value = String(email || "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

function validateForm(values) {
  const errors = {};

  if (!values.nombre.trim()) errors.nombre = "Por favor escribe tu nombre.";
  if (!values.email.trim()) errors.email = "Por favor escribe tu correo.";
  else if (!isValidEmail(values.email)) errors.email = "Escribe un correo válido.";
  if (!values.tema.trim()) errors.tema = "Selecciona un tema.";
  if (!values.mensaje.trim()) errors.mensaje = "Escribe tu mensaje.";

  return errors;
}

function buildMailto(values) {
  const subject = `Hi Lab Academy — Solicitud: ${values.tema}`;
  const bodyLines = [
    "Hola Hi Lab Academy,",
    "",
    "Me gustaría recibir información.",
    "",
    `Nombre: ${values.nombre}`,
    `Correo: ${values.email}`,
    `Tema: ${values.tema}`,
    "",
    "Mensaje:",
    values.mensaje,
    "",
    "Gracias.",
  ];

  const params = new URLSearchParams({
    subject,
    body: bodyLines.join("\n"),
  });

  return `mailto:${encodeURIComponent(CONFIG.toEmail)}?${params.toString()}`;
}

function initNav() {
  const toggle = $(".nav-toggle");
  const nav = $("#nav");
  if (!toggle || !nav) return;

  function setOpen(open) {
    nav.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    const sr = $(".sr-only", toggle);
    if (sr) sr.textContent = open ? "Cerrar menú" : "Abrir menú";
  }

  toggle.addEventListener("click", () => {
    const isOpen = nav.classList.contains("is-open");
    setOpen(!isOpen);
  });

  nav.addEventListener("click", (e) => {
    const target = e.target;
    if (!(target instanceof HTMLAnchorElement)) return;
    setOpen(false);
  });

  document.addEventListener("click", (e) => {
    if (!(e.target instanceof Node)) return;
    if (nav.contains(e.target) || toggle.contains(e.target)) return;
    setOpen(false);
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setOpen(false);
  });
}

function initToTop() {
  const btn = $(".to-top");
  if (!btn) return;

  const onScroll = () => {
    const show = window.scrollY > 600;
    btn.hidden = !show;
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  btn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

function initTracking() {
  $all("[data-track]").forEach((el) => {
    el.addEventListener("click", () => {
      const id = el.getAttribute("data-track");
      if (!id) return;
      // Hook simple para analítica futura (sin dependencias).
      window.dispatchEvent(new CustomEvent("hilab:track", { detail: { id } }));
    });
  });
}

function initContactForm() {
  const form = $("#contactForm");
  if (!(form instanceof HTMLFormElement)) return;

  const status = $("#formStatus");

  const fields = {
    nombre: $("#nombre"),
    email: $("#email"),
    tema: $("#tema"),
    mensaje: $("#mensaje"),
  };

  function showError(name, message) {
    const el = $(`.field-error[data-for="${name}"]`, form);
    setText(el, message || "");
    const input = fields[name];
    if (input instanceof HTMLElement) {
      if (message) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }
  }

  function clearErrors() {
    Object.keys(fields).forEach((name) => showError(name, ""));
    setText(status, "");
  }

  function getValues() {
    return {
      nombre: String(fields.nombre?.value || "").trim(),
      email: String(fields.email?.value || "").trim(),
      tema: String(fields.tema?.value || "").trim(),
      mensaje: String(fields.mensaje?.value || "").trim(),
    };
  }

  form.addEventListener("input", (e) => {
    const target = e.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) {
      return;
    }
    const name = target.name;
    if (name && name in fields) showError(name, "");
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    clearErrors();

    const values = getValues();
    const errors = validateForm(values);

    const names = Object.keys(errors);
    if (names.length > 0) {
      names.forEach((n) => showError(n, errors[n]));
      setText(status, "Revisa los campos marcados e inténtalo de nuevo.");
      const first = fields[names[0]];
      if (first instanceof HTMLElement) first.focus();
      return;
    }

    setText(status, "Abriendo tu correo…");
    const mailto = buildMailto(values);
    window.location.href = mailto;
    setTimeout(() => setText(status, "Si no se abrió, copia y pega el correo manualmente."), 1200);
  });
}

function syncWhatsappLink() {
  const btn = document.querySelector('a.btn-whatsapp[href^="https://wa.me/"]');
  if (!(btn instanceof HTMLAnchorElement)) return;

  const url = new URL(btn.href);
  const path = url.pathname.replace(/\//g, "");
  const current = path || CONFIG.whatsappNumberE164;
  const chosen = CONFIG.whatsappNumberE164 || current;
  url.pathname = `/${chosen}`;
  btn.href = url.toString();
}

document.addEventListener("DOMContentLoaded", () => {
  initNav();
  initToTop();
  initTracking();
  initContactForm();
  syncWhatsappLink();
});


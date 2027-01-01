const THEME_KEY = "conversation-assistant-marketing-theme";

function preferredTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  const toggle = document.querySelector("[data-theme-toggle]");
  if (toggle) {
    toggle.setAttribute(
      "aria-label",
      theme === "dark" ? "Switch to light mode" : "Switch to dark mode",
    );
    toggle.textContent = theme === "dark" ? "Light" : "Dark";
  }
}

function setupTheme() {
  applyTheme(preferredTheme());
  document.querySelector("[data-theme-toggle]")?.addEventListener("click", () => {
    const next =
      document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next);
  });
}

function setupNav() {
  const button = document.querySelector("[data-nav-toggle]");
  const nav = document.querySelector("[data-nav]");
  if (!button || !nav) return;

  button.addEventListener("click", () => {
    const open = nav.classList.toggle("is-open");
    button.setAttribute("aria-expanded", String(open));
  });

  nav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      nav.classList.remove("is-open");
      button.setAttribute("aria-expanded", "false");
    });
  });
}

function setupFaq() {
  document.querySelectorAll("[data-faq]").forEach((item) => {
    const button = item.querySelector("button");
    const panel = item.querySelector("[data-faq-panel]");
    if (!button || !panel) return;
    button.addEventListener("click", () => {
      const open = item.classList.toggle("is-open");
      button.setAttribute("aria-expanded", String(open));
      panel.hidden = !open;
    });
  });
}

function setupReplyStyle() {
  const root = document.querySelector("[data-reply-demo]");
  if (!root) return;
  const buttons = root.querySelectorAll("[data-style]");
  const talking = root.querySelector("[data-style-panel='talking']");
  const full = root.querySelector("[data-style-panel='full']");

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const style = button.getAttribute("data-style");
      buttons.forEach((other) => {
        other.classList.toggle("is-active", other === button);
        other.setAttribute("aria-pressed", String(other === button));
      });
      if (talking) talking.hidden = style !== "talking";
      if (full) full.hidden = style !== "full";
    });
  });
}

setupTheme();
setupNav();
setupFaq();
setupReplyStyle();

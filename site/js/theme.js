// Light or dark on every page: the saved choice, or the system's when there is none. A plain script in <head>, so the
// choice is there before anything is drawn and nothing flashes. The button in the top bar changes it.
(() => {
  const root = document.documentElement, system = matchMedia("(prefers-color-scheme: dark)");
  const saved = () => { try { const t = localStorage.getItem("theme"); return t === "light" || t === "dark" ? t : null; } catch { return null; } };
  const isDark = () => (root.dataset.theme || (system.matches ? "dark" : "light")) === "dark";
  const button = () => document.getElementById("theme");
  const label = () => { const b = button(); if (b) { b.title = isDark() ? "Switch to light theme" : "Switch to dark theme"; b.setAttribute("aria-label", b.title); } };
  const use = (t) => { if (t) root.dataset.theme = t; else delete root.dataset.theme; label(); };
  use(saved());
  system.addEventListener("change", label);
  addEventListener("storage", (e) => { if (e.key === "theme" || e.key === null) use(saved()); }); // changed in another tab
  addEventListener("pageshow", (e) => { if (e.persisted) use(saved()); }); // or on another page, before coming back to this one
  addEventListener("DOMContentLoaded", () => {
    label();
    button()?.addEventListener("click", () => {
      const to = isDark() ? "light" : "dark";
      try { localStorage.setItem("theme", to); } catch {}
      use(to);
    });
  });
})();

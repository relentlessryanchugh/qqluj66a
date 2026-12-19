// Applies a saved light or dark choice before the page is drawn (a plain script in <head>, so nothing flashes).
// Without a saved choice the page follows the system, as everywhere on the site.
try { const t = localStorage.getItem("theme"); if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; } catch {}

// HipedUp does not run inside another site's frame: that site could lay its own buttons over it and have a student
// press something else (clickjacking). GitHub Pages cannot send the header that forbids framing, so the page checks for
// itself and shows only a link that opens it in the whole tab. A plain script in <head>, so nothing shows before it.
(() => {
  if (window.top === window.self) return;
  try { if (window.top.location.origin === location.origin) return; } catch { /* another site's page: it may not be read */ }
  const root = document.documentElement;
  root.hidden = true;
  addEventListener("DOMContentLoaded", () => {
    const a = document.createElement("a");
    a.href = location.origin + location.pathname;
    a.target = "_top";
    a.textContent = "Open HipedUp";
    document.body.replaceChildren(a);
    root.hidden = false;
  });
})();

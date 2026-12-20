// /tools/ hub: category chips + search (press / to focus).
import { registerServiceWorker } from "../pwa.js?v=2b2ac5c1a8";
const chips = [...document.querySelectorAll("#chips button")];
const q = document.getElementById("q");
const cards = [...document.querySelectorAll("#grid .tool-card")];
let cat = new URLSearchParams(location.search).get("cat") || "all";

function apply() {
  const words = q.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const c of cards) {
    const ok = (cat === "all" || c.dataset.cat === cat) && words.every((w) => c.dataset.name.includes(w));
    c.parentElement.hidden = !ok;
    shown += ok;
  }
  chips.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cat === cat)));
  document.getElementById("empty").hidden = shown > 0;
}
chips.forEach((b) => b.addEventListener("click", () => {
  cat = b.dataset.cat;
  const u = new URL(location.href);
  if (cat === "all") u.searchParams.delete("cat"); else u.searchParams.set("cat", cat);
  history.replaceState(null, "", u);
  apply();
}));
q.addEventListener("input", apply);
q.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { const first = cards.find((c) => !c.parentElement.hidden); if (first) location.href = first.href; }
  if (e.key === "Escape") { q.value = ""; apply(); q.blur(); }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== q) { e.preventDefault(); q.focus(); }
});
apply();

registerServiceWorker(); // every tool works offline once the site has been opened

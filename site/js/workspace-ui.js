// The print page around the stage: its settings in groups, one open at a time. On a wide screen the groups are tabs
// above a column; on a phone they are tabs at the bottom that open a tray under the page preview.
import { slidingPill } from "./pill.js?v=7a88f67352";

const $ = (sel) => document.querySelector(sel);
const phone = matchMedia("(max-width: 900px)");
/** What the stage shows when a group is opened: the settings that change a slide, or the ones that change the sheet. */
const VIEW = { style: "slide", clean: "slide", layout: "sheet" };
const TRAY = 0.42; // of the window's height, at most

/**
 * app: { sheet(on): show the sheet or the slide, onSheet(), full(): the stage fills the screen, opened(name): this group is on screen now }
 */
export function workspaceUi(app) {
  const root = $("#workspace"), holder = $("#panels"), tabs = [...$("#ws-tabs").children], panels = [...holder.children];
  let open = ""; // the group on screen; on a phone "" is a closed tray

  /** The tray is as tall as its group, up to a share of the window; the rest scrolls. */
  function fit() {
    const panel = panels.find((p) => p.dataset.panel === open);
    holder.style.height = !phone.matches ? "" : panel ? `${Math.min(panel.offsetHeight, innerHeight * TRAY)}px` : "0px";
  }

  function show(name, { view = true, back = false } = {}) {
    const was = open;
    open = name;
    root.classList.toggle("tray-open", phone.matches && !!name);
    for (const p of panels) p.classList.toggle("now", p.dataset.panel === (name || was)); // a closing tray keeps its group while it slides
    for (const b of tabs) b.setAttribute("aria-expanded", String(b.dataset.p === name));
    if (name) $("#tray-title").textContent = tabs.find((b) => b.dataset.p === name).textContent;
    (phone.matches ? holder : panels.find((p) => p.dataset.panel === name))?.scrollTo(0, 0);
    fit();
    if (view && VIEW[name]) app.sheet(VIEW[name] === "sheet");
    if (name === "pages") $(".thumb.current")?.scrollIntoView({ block: "nearest" });
    if (name) app.opened(name);
    else if (back) tabs.find((b) => b.dataset.p === was)?.focus();
  }

  $("#ws-tabs").addEventListener("click", (e) => {
    const name = e.target.closest("button")?.dataset.p;
    if (name) show(phone.matches && name === open ? "" : name);
  });
  $("#tray-close").onclick = () => show("", { back: true });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && phone.matches && open && !e.defaultPrevented && !app.full() && !$("dialog[open]")) show("", { back: true });
  });

  // removing a logo and editing a page happen on the slide itself: bring it up first, and make room for it on a phone
  $('[data-panel="clean"]').addEventListener("click", (e) => {
    const job = e.target.closest("#logo-btn, #edit-btn");
    if (!job || job.disabled) return;
    app.sheet(false);
    if (!phone.matches) return;
    show("");
    setTimeout(() => $(job.id === "logo-btn" ? "#logo-done" : "#edit-done").focus({ preventScroll: true }));
  }, true);

  for (const group of root.querySelectorAll(".seg:not(.editor .seg)")) slidingPill(group);
  const size = new ResizeObserver(fit);
  for (const p of panels) size.observe(p); // a group grows when one of its lists opens
  addEventListener("resize", fit);
  const settle = () => show(phone.matches ? "" : VIEW[open] || open === "more" ? open : "style", { view: false });
  phone.addEventListener("change", settle);
  settle();
}

// Lightweight DOM helpers shared by every tool page (no PDF code).
import { registerServiceWorker } from "../pwa.js?v=f1d9b556db";
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/**
 * Makes a preview's draw function safe to call at any time. Calls run one after another, so two never draw on the same
 * canvas; of the calls that wait, only the newest runs. job gets isNewest(), to stop early when it is out of date.
 */
export function latest(job) {
  let turn = 0, queue = Promise.resolve();
  return () => {
    const mine = ++turn, isNewest = () => mine === turn;
    queue = queue.then(() => isNewest() ? job(isNewest) : undefined).catch((err) => { if (isNewest()) console.error(err); }); // out of date: its file may be closed
    return queue;
  };
}

/** el("button", { class: "btn", onclick }, "text", child). Strings are always added as text, never as markup. */
export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    // markup written by this site only (icons). Never pass anything that came from a file, its name or the user:
    // use text children instead, which el() appends as plain text
    else if (k === "trustedHtml") n.innerHTML = v;
    else if (k === "dataset") Object.assign(n.dataset, v);
    else if (k === "style" && typeof v === "object") Object.assign(n.style, v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : String(c));
  return n;
}

// ------------------------------------------------------------------ drag to reorder (mouse, pen and touch)
/**
 * Pointer-driven reordering of `container`'s children matching `item`. Calls onMove(from, to) with
 * indices among those children. Elements matching `ignore` (buttons, inputs) never start a drag.
 * On touch a drag starts after a short press, so the list can still scroll.
 */
export function sortable(container, { item = "[data-sort]", ignore = "button, input, select, textarea, a, label", onMove, onClick } = {}) {
  let drag = null;
  const items = () => $$(`:scope > ${item}`, container);
  container.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(ignore)) return;
    const node = e.target.closest(item);
    if (!node || node.parentElement !== container) return;
    drag = { node, id: e.pointerId, x0: e.clientX, y0: e.clientY, started: false, touch: e.pointerType === "touch", t0: performance.now(), event: e };
  });
  const start = (e) => {
    const { node } = drag;
    const r = node.getBoundingClientRect();
    drag.from = items().indexOf(node);
    drag.dx = e.clientX - r.left; drag.dy = e.clientY - r.top;
    drag.ghost = node.cloneNode(true);
    drag.ghost.classList.add("sort-ghost");
    Object.assign(drag.ghost.style, { width: `${r.width}px`, height: `${r.height}px`, left: `${r.left}px`, top: `${r.top}px` });
    // cloned canvases are blank: copy their pixels
    const srcC = $$("canvas", node), dstC = $$("canvas", drag.ghost);
    srcC.forEach((c, i) => { dstC[i].width = c.width; dstC[i].height = c.height; dstC[i].getContext("2d").drawImage(c, 0, 0); });
    document.body.append(drag.ghost);
    node.classList.add("sort-source");
    container.classList.add("sorting");
    drag.started = true;
    try { container.setPointerCapture(drag.id); } catch {}
  };
  container.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dist = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
    if (!drag.started) {
      if (drag.touch && performance.now() - drag.t0 < 220) { if (dist > 10) drag = null; return; }
      if (dist < 6) return;
      start(e);
    }
    e.preventDefault();
    drag.ghost.style.left = `${e.clientX - drag.dx}px`;
    drag.ghost.style.top = `${e.clientY - drag.dy}px`;
    // insertion point: nearest item centre, before or after it
    let best = null, bd = Infinity;
    for (const n of items()) {
      if (n === drag.node) continue;
      const r = n.getBoundingClientRect();
      const d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
      if (d < bd) { bd = d; best = { n, after: e.clientX > r.left + r.width / 2 || (r.width > r.height * 2.5 && e.clientY > r.top + r.height / 2) }; }
    }
    $$(".drop-before, .drop-after", container).forEach((n) => n.classList.remove("drop-before", "drop-after"));
    drag.target = best;
    if (best) best.n.classList.add(best.after ? "drop-after" : "drop-before");
    autoScroll(e.clientY);
  });
  container.addEventListener("touchmove", (e) => { if (drag?.started) e.preventDefault(); }, { passive: false });
  const end = (e, cancel) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.started) { if (!cancel && onClick) onClick(d.node, d.event); return; }
    d.ghost.remove();
    d.node.classList.remove("sort-source");
    container.classList.remove("sorting");
    $$(".drop-before, .drop-after", container).forEach((n) => n.classList.remove("drop-before", "drop-after"));
    if (cancel || !d.target) return;
    const list = items();
    let to = list.indexOf(d.target.n) + (d.target.after ? 1 : 0);
    if (to > d.from) to--;
    if (to !== d.from) onMove(d.from, to);
  };
  container.addEventListener("pointerup", (e) => end(e, false));
  container.addEventListener("pointercancel", (e) => end(e, true));
}
function autoScroll(y) {
  const edge = 70;
  if (y < edge) window.scrollBy(0, -12);
  else if (y > innerHeight - edge) window.scrollBy(0, 12);
}
export function moveItem(arr, from, to) {
  const [x] = arr.splice(from, 1);
  arr.splice(to, 0, x);
  return arr;
}

registerServiceWorker(); // every tool works offline once the site has been opened

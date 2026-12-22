// Keep diagrams on screen: green marks over the preview, the Preserved switch with its reason, a badge on each
// thumbnail and the count above them. Also checks every slide in the background after an upload.
import { applyChoice, findKept, foundOn, isKept, whyKept } from "./preserve.js?v=e24992032d";

const $ = (sel) => document.querySelector(sel);
const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 1000 }) : setTimeout(r, 120)));
const QUIET = 400; // ms without a change before a slide is checked in the background
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * app: {
 *   pages(), current(): the pages and the one on screen; pool(): the filter workers
 *   active(): Keep diagrams is on and the style changes pixels; original(page): this page prints untouched
 *   choice(page), choose(value), reset(): each slide's choice (preserve.js), undoable
 *   hidden(): the marks are in the way (comparing, masking a logo); busy(): a PDF is being made
 *   box(f): where a share of the page is on the stage; fit(): the stage changed size; label(li): read out a thumbnail again
 * }
 */
export function keepControls(app) {
  const slides = () => app.pages().filter((p) => !p.blank);
  const kept = (p) => app.active() && !p.blank && !app.original(p) && isKept(foundOn(p), app.choice(p));

  let used = 0; // when the page on screen last changed
  /** The page on screen: marks and switch. */
  function page() {
    used = performance.now();
    const p = app.current(), on = !!p && app.active();
    if ($("#keep-bar").hidden === on) { $("#keep-bar").hidden = !on; app.fit(); } // the bar takes room from the stage
    const found = p && foundOn(p), layer = $("#keep-layer");
    layer.hidden = !p || !kept(p) || app.hidden() || !$("#preview").width;
    if (layer.hidden) layer.replaceChildren();
    else {
      Object.assign(layer.style, app.box({ x: 0, y: 0, width: 1, height: 1 }));
      layer.replaceChildren(...applyChoice(found, app.choice(p)).regions.map((r) => {
        const mark = document.createElement("span"), name = document.createElement("i");
        mark.className = "keep-mark";
        for (const [side, v] of [["left", r.x], ["top", r.y], ["width", r.w], ["height", r.h]]) mark.style[side] = `${v * 100}%`;
        name.textContent = r.w >= 0.999 && r.h >= 0.999 ? "whole slide" : r.type === "question-box" ? "box" : r.type;
        mark.append(name);
        return mark;
      }));
    }
    if (!on) return;
    const original = !p.blank && app.original(p), sw = $("#keep-switch"), why = $("#keep-why");
    $("#keep-bar").classList.toggle("off", !!p.blank); // keeps its room, so the stage does not jump on a note page
    sw.setAttribute("aria-checked", String(kept(p)));
    sw.disabled = p.blank || original || found === undefined;
    const text = original ? "This page prints exactly as it is." : whyKept(found, app.choice(p));
    if (why.textContent !== text) why.textContent = why.title = text;
  }

  /** Every page: badges and the count. */
  function deck() {
    const all = slides(), byKey = new Map(app.pages().map((p) => [p.key, p]));
    let n = 0;
    for (const li of document.querySelectorAll("#thumbs .thumb")) {
      const p = byKey.get(li.dataset.key), on = !!p && kept(p);
      if (on) n++;
      li.classList.toggle("kept", on);
      if (on && !li.querySelector(".keep-tag")) {
        const tag = document.createElement("span");
        tag.className = "keep-tag";
        tag.textContent = "Kept";
        tag.setAttribute("aria-hidden", "true"); // label() reads it out with the page number
        li.append(tag);
      }
      app.label(li);
    }
    const done = all.filter((p) => foundOn(p) !== undefined).length;
    $("#keep-count").hidden = !app.active() || !all.length;
    $("#keep-count span").textContent = done < all.length ? `Checking for pictures: ${done} of ${all.length}`
      : n ? plural(n, "slide keeps pictures", "slides keep pictures") : "No slides with pictures to keep";
    $("#keep-reset").hidden = !all.some((p) => app.choice(p) !== undefined);
    walk();
  }

  let walking = false;
  /** Check the slides nobody has asked for yet, one by one, whenever the browser has a moment. */
  async function walk() {
    if (walking) return;
    walking = true;
    let p;
    while (app.active() && (p = slides().find((x) => foundOn(x) === undefined))) {
      await idle();
      const rest = QUIET - (performance.now() - used);
      if (rest > 0) { await new Promise((r) => setTimeout(r, rest)); continue; } // someone is trying things out: the preview goes first
      if (app.busy()) { await new Promise((r) => setTimeout(r, 500)); deck(); continue; } // the export checks its own pages
      await findKept(p, app.pool(), { urgent: false });
      deck();
      if (p === app.current()) { const before = used; page(); used = before; }
    }
    walking = false;
  }

  $("#keep-switch").onclick = () => {
    const p = app.current(), next = !kept(p);
    app.choose(next === isKept(foundOn(p)) ? undefined : next); // back to what the detector says: no choice of your own
  };
  $("#keep-reset").onclick = app.reset;
  return { page, deck };
}

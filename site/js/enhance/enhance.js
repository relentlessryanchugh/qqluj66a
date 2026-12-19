// Step 4: every setting of the output, with a live A4 preview that uses the same processing and shapes as the PDF.
import { renderPage } from "../engine.js?v=a7ed2608d6";
import { $, $$, el } from "../tools/kit.js?v=a7ed2608d6";
import { ensure, pool } from "./detector.js?v=a7ed2608d6";
import { composeSheet, pageMessage, paintShapes, sheetCount } from "./draw.js?v=a7ed2608d6";
import { WEIGHTS } from "./image.js?v=a7ed2608d6";
import { DEFAULTS, LAYOUTS, PAPERS, SEPARATORS, defaultLayout, layoutById, layoutSize, paperById, paperShapes, slideBoxes } from "./sheets.js?v=a7ed2608d6";
import { restoreDefaults, selectedPages, set, setSettings, state } from "./store.js?v=a7ed2608d6";
import { iconButton } from "./ui.js?v=a7ed2608d6";

const PREVIEW_SLIDE = 1100; // most pixels across one slide in the preview
const DEBOUNCE = 160;
const MODE_CARDS = [["color", "Color", "Original ink"], ["gray", "Grayscale", "Smooth tones"], ["bw", "Black & White", "High contrast"]];
const WEIGHT_ORDER = ["fine", "standard", "deep"];

export function initEnhance({ go }) {
  const canvas = $("#sheet"), stage = $("#sheet-wrap"), overlay = $("#mask-layer"), spinner = $("#sheet-busy");
  const s = () => state.settings;

  // ---------------------------------------------------------------- live preview
  const raw = new Map(), processed = new Map(); // small caches, newest last
  const keepLast = (map, key, value, max) => { map.delete(key); map.set(key, value); while (map.size > max) map.delete(map.keys().next().value); return value; };
  async function pixels(p, width) {
    const key = `${p.key}@${width}`;
    if (raw.has(key)) return keepLast(raw, key, raw.get(key), 8);
    const c = document.createElement("canvas");
    const { ctx } = await renderPage(p.file.src, p.index, { width, canvas: c });
    return keepLast(raw, key, ctx.getImageData(0, 0, c.width, c.height), 8);
  }
  /** A processed slide as a canvas. Logo boxes are drawn over it later, so drawing one is instant. */
  async function slideImage(p, width) {
    await ensure(p);
    const { masks, ...msg } = pageMessage(p, s(), width);
    const key = `${p.key}@${width}:${JSON.stringify(msg)}`;
    if (processed.has(key)) return keepLast(processed, key, processed.get(key), 16);
    const img = await pool.run(await pixels(p, width), msg, { urgent: true });
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    c.getContext("2d").putImageData(img, 0, 0);
    return keepLast(processed, key, c, 16);
  }

  let timer = 0, turn = 0, sheet = null, images = [];
  const schedule = (wait = DEBOUNCE) => { clearTimeout(timer); timer = setTimeout(refresh, wait); };
  function fitSheet() {
    const { W, H } = slideBoxes(s()), full = document.fullscreenElement === $("#live");
    const room = { w: stage.parentElement.clientWidth - 24, h: full ? innerHeight - 130 : Math.max(320, innerHeight - 300) };
    const k = Math.min(room.w / W, room.h / H);
    stage.style.width = `${Math.round(W * k)}px`;
    stage.style.aspectRatio = `${W} / ${H}`;
    return Math.round(W * k * Math.min(2, Math.max(1.5, devicePixelRatio)));
  }
  function paint() {
    if (!sheet) return;
    const ctx = canvas.getContext("2d"), k = canvas.width / sheet.W;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    paintShapes(ctx, sheet.under);
    const frames = sheet.over.filter((d) => d.t === "frame" && d.r);
    sheet.slides.forEach(({ page, pl }, i) => {
      if (page.blank) return;
      ctx.save();
      if (frames[i]) { ctx.beginPath(); ctx.roundRect(pl.x, pl.y, pl.w, pl.h, frames[i].r); ctx.clip(); }
      if (images[i]) ctx.drawImage(images[i], pl.x, pl.y, pl.w, pl.h); else { ctx.fillStyle = "#f1f1ec"; ctx.fillRect(pl.x, pl.y, pl.w, pl.h); }
      ctx.fillStyle = "#fff";
      if (s().maskOn) for (const m of s().masks) ctx.fillRect(pl.x + m.x * pl.w, pl.y + m.y * pl.h, m.w * pl.w, m.h * pl.h);
      ctx.restore();
    });
    paintShapes(ctx, sheet.over);
  }
  async function refresh() {
    if (state.step !== 4) return;
    const pages = selectedPages(), mine = ++turn;
    if (!pages.length) return;
    const count = sheetCount(pages, s()), n = Math.min(state.sheet, count - 1);
    if (n !== state.sheet) { set({ sheet: n }); return; }
    const layout = layoutById(s().layout), width = fitSheet();
    if (canvas.width !== width) { canvas.width = width; canvas.height = Math.round(width * (slideBoxes(s()).H / slideBoxes(s()).W)); }
    const next = composeSheet(pages, s(), n), same = sheet && next.slides.map((q) => q.page.key).join() === sheet.slides.map((q) => q.page.key).join();
    sheet = next;
    if (!same) images = [];
    $("#sheet-label").textContent = `Sheet ${n + 1} of ${count}`;
    $("#sheet-prev").disabled = n === 0;
    $("#sheet-next").disabled = n === count - 1;
    $("#sheet-cap").textContent = `${layoutSize(layout)} · ${s().orientation} · ${paperById(s().paper).label}`;
    $("#sheet-per").textContent = `${layout.per} slide${layout.per === 1 ? "" : "s"} per sheet`;
    paint();
    paintMasks();
    spinner.hidden = false;
    try {
      for (const [i, { page, pl }] of sheet.slides.entries()) {
        if (page.blank) continue;
        const px = Math.min(PREVIEW_SLIDE, Math.round((pl.w / sheet.W) * canvas.width));
        const img = await slideImage(page, px);
        if (mine !== turn) return;
        images[i] = img;
        paint();
        if (i === sheet.slides.findIndex((q) => !q.page.blank)) await beforeAfter(page, px, img);
        if (mine !== turn) return;
      }
      canvas.dataset.ready = String(mine); // for tests: the preview shows the current settings
    } catch (err) {
      console.error("Preview failed", err);
      if (mine === turn) $("#sheet-cap").textContent = "This sheet could not be drawn. Try another one.";
    } finally { if (mine === turn) spinner.hidden = true; }
  }
  async function beforeAfter(page, px, after) {
    const src = await pixels(page, px), from = document.createElement("canvas");
    from.width = src.width; from.height = src.height;
    from.getContext("2d").putImageData(src, 0, 0);
    for (const [id, img] of [["#ba-before", from], ["#ba-after", after]]) {
      const c = $(id), ctx = c.getContext("2d");
      c.width = 240; c.height = Math.round((240 * img.height) / img.width);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, c.width, c.height);
    }
  }
  const turnTo = (d) => set({ sheet: Math.max(0, state.sheet + d) });
  $("#sheet-prev").addEventListener("click", () => turnTo(-1));
  $("#sheet-next").addEventListener("click", () => turnTo(1));
  $("#full").addEventListener("click", () => { if (document.fullscreenElement) document.exitFullscreen(); else $("#live").requestFullscreen?.().catch(() => {}); });
  document.addEventListener("fullscreenchange", () => { $("#full").textContent = document.fullscreenElement ? "Exit Full Screen" : "Full Screen"; schedule(60); });
  addEventListener("resize", () => { if (state.step === 4) schedule(); });

  // ---------------------------------------------------------------- logo boxes
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const setMask = (i, m) => setSettings({ masks: s().masks.map((q, k) => (k === i ? m : q)) });
  function paintMasks() {
    overlay.hidden = !s().maskOn;
    $("#mask-tools").hidden = !s().maskOn;
    $("#mask-count").textContent = s().masks.length ? `${s().masks.length} area${s().masks.length === 1 ? "" : "s"} will be white on every page` : "Drag over a logo on the preview to cover it.";
    $("#mask-clear").disabled = !s().masks.length;
    if (!s().maskOn || !sheet) return;
    const focus = document.activeElement?.dataset?.mask;
    overlay.replaceChildren(...sheet.slides.filter((q) => !q.page.blank).slice(0, 1).flatMap(({ pl }) => s().masks.map((m, i) => {
      const b = el("div", { class: "ne-maskbox", tabindex: "0", role: "group", "aria-label": `Covered area ${i + 1}. Arrow keys move it, Shift and arrows resize it, Delete removes it.`, dataset: { mask: i },
        style: { left: `${((pl.x + m.x * pl.w) / sheet.W) * 100}%`, top: `${((pl.y + m.y * pl.h) / sheet.H) * 100}%`, width: `${((m.w * pl.w) / sheet.W) * 100}%`, height: `${((m.h * pl.h) / sheet.H) * 100}%` } },
        iconButton("close", `Remove covered area ${i + 1}`, () => setSettings({ masks: s().masks.filter((_, k) => k !== i) }), "mini"));
      b.addEventListener("keydown", (e) => {
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); setSettings({ masks: s().masks.filter((_, k) => k !== i) }); return; }
        if (!d || e.target !== b) return;
        e.preventDefault();
        const [dx, dy] = d.map((v) => v * 0.01);
        setMask(i, e.shiftKey ? { ...m, w: clamp(m.w + dx, 0.01, 1 - m.x), h: clamp(m.h + dy, 0.01, 1 - m.y) } : { ...m, x: clamp(m.x + dx, 0, 1 - m.w), y: clamp(m.y + dy, 0, 1 - m.h) });
      });
      return b;
    })));
    if (focus !== undefined) overlay.querySelector(`[data-mask="${focus}"]`)?.focus();
  }
  let drag = null;
  overlay.addEventListener("pointerdown", (e) => {
    if (e.button || e.target.closest(".ne-maskbox")) return;
    const r = overlay.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * sheet.W, y = ((e.clientY - r.top) / r.height) * sheet.H;
    const near = (12 / r.width) * sheet.W; // a logo in the corner: starting just outside the slide counts too
    const hit = sheet.slides.find(({ page, pl }) => !page.blank && x >= pl.x - near && x <= pl.x + pl.w + near && y >= pl.y - near && y <= pl.y + pl.h + near);
    if (!hit) return;
    e.preventDefault();
    drag = { pl: hit.pl, x: clamp(x, hit.pl.x, hit.pl.x + hit.pl.w), y: clamp(y, hit.pl.y, hit.pl.y + hit.pl.h), r, box: el("div", { class: "ne-maskbox new" }) };
    overlay.append(drag.box);
    overlay.setPointerCapture(e.pointerId);
  });
  const dragRect = (e) => {
    const { pl, r } = drag, X = clamp(((e.clientX - r.left) / r.width) * sheet.W, pl.x, pl.x + pl.w), Y = clamp(((e.clientY - r.top) / r.height) * sheet.H, pl.y, pl.y + pl.h);
    return { x: Math.min(X, drag.x), y: Math.min(Y, drag.y), w: Math.abs(X - drag.x), h: Math.abs(Y - drag.y) };
  };
  overlay.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const q = dragRect(e);
    Object.assign(drag.box.style, { left: `${(q.x / sheet.W) * 100}%`, top: `${(q.y / sheet.H) * 100}%`, width: `${(q.w / sheet.W) * 100}%`, height: `${(q.h / sheet.H) * 100}%` });
  });
  overlay.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const { pl } = drag, q = dragRect(e);
    drag.box.remove();
    drag = null;
    if (q.w < pl.w * 0.008 || q.h < pl.h * 0.008) return;
    // an edge that all but touches the slide's edge means the edge: no sliver of the logo is left
    const snap = (v) => (v < 0.015 ? 0 : v > 0.985 ? 1 : v);
    const x = snap((q.x - pl.x) / pl.w), y = snap((q.y - pl.y) / pl.h);
    setSettings({ masks: [...s().masks, { x, y, w: snap((q.x + q.w - pl.x) / pl.w) - x, h: snap((q.y + q.h - pl.y) / pl.h) - y }] });
  });
  overlay.addEventListener("pointercancel", () => { drag?.box.remove(); drag = null; });
  $("#mask-add").addEventListener("click", () => { setSettings({ masks: [...s().masks, { x: 0.87, y: 0.02, w: 0.11, h: 0.14 }] }); overlay.lastElementChild?.focus(); });
  $("#mask-clear").addEventListener("click", () => setSettings({ masks: [] }));

  // ---------------------------------------------------------------- settings
  /** A radio group of cards; arrow keys work because they are real radio buttons. */
  const cards = (id, name, list, key, cls = "") => $(id).replaceChildren(...list.map(({ value, title, note, art }) => el("label", { class: `ne-card ${cls}` },
    el("input", { type: "radio", name, value, onchange: () => choose(key, value) }), art, el("b", {}, title), note && el("small", {}, note))));
  function choose(key, value) {
    if (key === "per") { const per = Number(value); setSettings({ per, layout: defaultLayout(per, s().orientation) }); }
    else if (key === "orientation") setSettings({ orientation: value, layout: defaultLayout(s().per, value) });
    else setSettings({ [key]: value });
  }
  const NS = "http://www.w3.org/2000/svg";
  const svg = (w, h, cls, parts) => {
    const n = document.createElementNS(NS, "svg");
    for (const [k, v] of Object.entries({ viewBox: `0 0 ${w} ${h}`, class: cls, "aria-hidden": "true" })) n.setAttribute(k, v);
    for (const [tag, at] of parts) { const c = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) c.setAttribute(k, v); n.append(c); }
    return n;
  };
  const paperArt = (id) => svg(90, 60, "ne-art", paperShapes(id, 90, 60).flatMap((d) => (d.t === "line" ? [["line", { x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2 }]] : Array.from({ length: d.n }, (_, k) => ["circle", { cx: d.x + k * d.step, cy: d.y, r: 1 }]))));
  const layoutArt = (l) => {
    const { W, H, boxes } = slideBoxes({ ...s(), layout: l.id, margin: 12, gap: 8, pageNumbers: false });
    return svg(W, H, "ne-art sheet", boxes.map((b) => { const k = Math.min(b.w / 16, b.h / 9); return ["rect", { x: b.x + (b.w - 16 * k) / 2, y: b.y + (b.h - 9 * k) / 2, width: 16 * k, height: 9 * k, rx: 8 }]; }));
  };
  cards("#modes", "mode", MODE_CARDS.map(([value, title, note]) => ({ value, title, note, art: el("span", { class: `ne-swatch ${value}`, "aria-hidden": "true" }, el("i"), el("i"), el("i")) })), "mode", "mode");
  cards("#papers", "paper", PAPERS.map((p) => ({ value: p.id, title: p.label, note: p.note, art: paperArt(p.id) })), "paper", "col");
  cards("#per", "per", [1, 2, 3, 4].map((n) => ({ value: n, title: String(n) })), "per", "pill");
  cards("#orient", "orientation", [["portrait", "Portrait"], ["landscape", "Landscape"]].map(([value, title]) => ({ value, title })), "orientation", "pill");
  cards("#seps", "separator", SEPARATORS.map(([value, title]) => ({ value, title, art: el("span", { class: `ne-sep ${value}`, "aria-hidden": "true" }) })), "separator", "col");
  $("#paper-reset").addEventListener("click", () => setSettings({ paper: "blank" }));
  $("#weight").addEventListener("input", (e) => setSettings({ weight: WEIGHT_ORDER[e.target.value] }));
  $("#dpi").addEventListener("change", (e) => setSettings({ dpi: Number(e.target.value) }));
  for (const [id, key] of [["#keep", "preserve"], ["#mask-on", "maskOn"], ["#slide-nums", "slideNumbers"], ["#page-nums", "pageNumbers"]]) $(id).addEventListener("change", (e) => setSettings({ [key]: e.target.checked }));
  for (const key of ["margin", "gap"]) $(`#${key}`).addEventListener("input", (e) => setSettings({ [key]: Number(e.target.value) }));
  // Simple Mode uses the standard margins and gap: a value set in Advanced Mode must not act without being shown
  const setAdvanced = (on) => setSettings(on ? { advanced: true } : { advanced: false, margin: DEFAULTS.margin, gap: DEFAULTS.gap });
  for (const b of $$("#layout-tabs [role=tab]")) {
    b.addEventListener("click", () => setAdvanced(b.dataset.v === "advanced"));
    b.addEventListener("keydown", (e) => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; setAdvanced(!s().advanced); $(`#layout-tabs [data-v="${s().advanced ? "advanced" : "simple"}"]`).focus(); });
  }
  $("#preset-help").addEventListener("click", (e) => { const tip = $("#preset-tip"); tip.hidden = !tip.hidden; e.currentTarget.setAttribute("aria-expanded", !tip.hidden); });
  $("#restore").addEventListener("click", restoreDefaults);
  $("#enhance-next").addEventListener("click", () => go(5));

  let layoutsFor = "";
  function renderSettings() {
    const v = s();
    const want = `${v.per}:${v.orientation}`;
    if (want !== layoutsFor) {
      layoutsFor = want;
      cards("#layouts", "layout", LAYOUTS.filter((l) => l.per === v.per).map((l) => ({ value: l.id, title: l.label, art: layoutArt(l) })), "layout", "col");
    }
    for (const key of ["mode", "paper", "per", "orientation", "separator", "layout"]) for (const r of $$(`input[name="${key}"]`)) r.checked = r.value === String(v[key]);
    const w = WEIGHTS[v.weight];
    $("#weight").value = WEIGHT_ORDER.indexOf(v.weight);
    $("#weight-label").textContent = `${w.label} · ~${w.px}px`;
    $("#weight").setAttribute("aria-valuetext", $("#weight-label").textContent);
    $("#dpi").value = v.dpi;
    $("#keep").checked = v.preserve;
    $("#mask-on").checked = v.maskOn;
    $("#slide-nums").checked = v.slideNumbers;
    $("#page-nums").checked = v.pageNumbers;
    $("#paper-reset").disabled = v.paper === "blank";
    for (const b of $$("#layout-tabs [role=tab]")) { const on = (b.dataset.v === "advanced") === v.advanced; b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; }
    $("#advanced-layout").hidden = !v.advanced;
    for (const key of ["margin", "gap"]) { $(`#${key}`).value = v[key]; $(`#${key}-val`).textContent = `${v[key]} mm`; }
    $("#restore").disabled = Object.keys(DEFAULTS).every((k) => (k === "masks" ? !v.masks.length : v[k] === DEFAULTS[k]));
  }

  // ---------------------------------------------------------------- "Scroll to proceed"
  const hint = $("#scroll-hint"), foot = $("#enhance-foot");
  new IntersectionObserver(([e]) => { hint.hidden = e.isIntersecting; }).observe(foot);
  hint.addEventListener("click", () => foot.scrollIntoView({ block: "end", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));

  const lookKeys = new Set(["settings", "sheet", "pages"]);
  return {
    render(keys) {
      if (keys.has("settings") || keys.has("step")) renderSettings();
      if ([...keys].some((k) => lookKeys.has(k))) {
        if (keys.has("settings") && sheet) paintMasks(); // boxes follow the pointer at once, the slides after the debounce
        schedule();
      }
    },
    enter() { renderSettings(); schedule(0); },
    leave() { turn++; clearTimeout(timer); if (document.fullscreenElement) document.exitFullscreen(); },
    clear() { raw.clear(); processed.clear(); images = []; sheet = null; },
  };
}

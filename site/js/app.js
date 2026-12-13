import { FilterPool, PdfOpenError, exportPdf, openPdf, renderPage } from "./engine.js?v=47d7c3a86e";
import { INK_WINDOW } from "./filters.js?v=47d7c3a86e";
import { LAYOUTS, PAPER, PRESETS, isMobileDevice, marginPt, placeSlide, presetFor, renderScale, sheetSize } from "./layout.js?v=47d7c3a86e";

const $ = (sel) => document.querySelector(sel);
const STORE_KEY = "settings.v1";
const FILTER_ORDER = ["invert", "posterize", "grayscale", "threshold"];
const STYLE_FILTERS = FILTER_ORDER.filter((f) => f !== "invert");
const INVERT_MODES = ["auto", "off", "all"];
const INVERT_HINTS = {
  auto: "Only dark pages are flipped to white. Pages that are already white stay as they are.",
  off: "Nothing is inverted. Best for PDFs that are already white: pick Grayscale or Black & White to save ink.",
  all: "Every page is inverted, light ones too.",
};
const DEFAULTS = {
  filters: [...PRESETS.color.filters], invert: "auto", preserve: true, ink: "fine",
  paper: "a4", layout: "1", rows: 1, cols: 1, orientation: "landscape", margin: 5, order: "horizontal",
  dpi: 200, cutLines: false, pageNumbers: false,
};

const state = {
  sources: [], pages: [], current: 0, nextId: 1,
  settings: loadSettings(), logo: null, pageEdits: {}, compare: false, logoMode: false,
};
let pool = null;
let exportAbort = null;

// ------------------------------------------------------------------ settings
function loadSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
  } catch (err) {
    console.warn("Saved settings could not be read; using defaults.", err);
  }
  return sanitizeSettings(saved);
}

/** Saved settings come from storage anyone can edit: keep each valid value, default the rest. */
function sanitizeSettings(saved) {
  const s = saved && typeof saved === "object" ? saved : {};
  const oneOf = (v, allowed) => (allowed.includes(v) ? v : undefined);
  const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : undefined);
  const num = (v, lo, hi) => (typeof v === "number" && v >= lo && v <= hi ? v : undefined);
  const bool = (v) => (typeof v === "boolean" ? v : undefined);
  const clean = {
    filters: Array.isArray(s.filters) && s.filters.every((f) => FILTER_ORDER.includes(f)) ? STYLE_FILTERS.filter((f) => s.filters.includes(f)) : undefined,
    // older saves kept invert inside filters
    invert: oneOf(s.invert, INVERT_MODES) ?? (Array.isArray(s.filters) ? (s.filters.includes("invert") ? "auto" : "off") : undefined),
    preserve: bool(s.preserve),
    ink: oneOf(s.ink, Object.keys(INK_WINDOW)),
    paper: oneOf(s.paper, Object.keys(PAPER)),
    layout: oneOf(s.layout, [...LAYOUTS.map((l) => l.id), "custom"]),
    rows: int(s.rows, 1, 8),
    cols: int(s.cols, 1, 8),
    orientation: oneOf(s.orientation, ["portrait", "landscape"]),
    margin: num(s.margin, 2.5, 10),
    order: oneOf(s.order, ["horizontal", "vertical"]),
    dpi: num(s.dpi, 100, 300),
    cutLines: bool(s.cutLines),
    pageNumbers: bool(s.pageNumbers),
  };
  // a grid is only kept whole: one bad dimension resets the layout
  if (clean.rows === undefined || clean.cols === undefined) clean.rows = clean.cols = clean.layout = clean.orientation = undefined;
  const out = { ...DEFAULTS, filters: [...DEFAULTS.filters] };
  for (const [k, v] of Object.entries(clean)) if (v !== undefined) out[k] = v;
  return out;
}
function saveSettings() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state.settings));
  } catch (err) {
    console.warn("Settings could not be saved (storage unavailable or full).", err);
  }
}
function update(patch, { preview = true, presets = false } = {}) {
  Object.assign(state.settings, patch);
  saveSettings();
  syncControls();
  drawSheetPreview();
  if (presets) refreshPresetThumbs();
  if (preview) schedulePreview();
}

// ------------------------------------------------------------------ loading
function showLoadError(text) {
  const el = $("#load-error");
  el.textContent = text;
  el.hidden = !text;
}

const OPEN_FAILURES = { password: "password-protected", "no-pages": "has no pages", unreadable: "couldn't be opened" };

async function addFiles(fileList) {
  const files = [...fileList].filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
  if (!files.length) { showLoadError("Please choose PDF files."); return; }
  showLoadError("");
  document.body.style.cursor = "progress";
  const failures = [];
  for (const file of files) {
    try {
      const src = await openPdf(file);
      src.id = state.nextId++;
      state.sources.push(src);
      for (let i = 0; i < src.pageCount; i++) state.pages.push({ source: src, index: i, size: src.pageSizes[i], include: true, key: `${src.id}:${i}` });
    } catch (err) {
      const reason = err instanceof PdfOpenError ? err.reason : "unreadable";
      if (reason === "unreadable") console.error(`${file.name} could not be opened`, err);
      failures.push(`${file.name}: ${OPEN_FAILURES[reason]}`);
    }
  }
  document.body.style.cursor = "";
  if (failures.length) showLoadError(failures.join(" · "));
  if (state.pages.length) enterWorkspace();
}

function removeSource(id) {
  const src = state.sources.find((s) => s.id === id);
  if (!src) return;
  const keepCurrent = state.pages[state.current]?.key;
  state.sources = state.sources.filter((s) => s !== src);
  // release everything held for the file: thumbnails, page edits, the cached preview and pdf.js's copy
  for (const p of state.pages) {
    if (p.source !== src) continue;
    const canvas = thumbCanvases.get(p.key);
    if (canvas) canvas.width = canvas.height = 0;
    thumbCanvases.delete(p.key);
    delete state.pageEdits[p.key];
    if (baseCache.key === p.key) Object.assign(baseCache, { key: null, width: 0, img: null });
  }
  state.pages = state.pages.filter((p) => p.source !== src);
  src.doc.loadingTask.destroy().catch((err) => console.error(`Closing ${src.name} failed`, err));
  if (!state.pages.length) { location.reload(); return; }
  state.current = Math.max(0, state.pages.findIndex((p) => p.key === keepCurrent));
  renderFiles();
  renderThumbs();
  drawSheetPreview();
  selectPage(state.current);
}

function enterWorkspace() {
  pool ??= new FilterPool();
  $("#landing").hidden = true;
  $("#workspace").hidden = false;
  renderFiles();
  renderThumbs();
  syncControls();
  drawSheetPreview();
  selectPage(Math.min(state.current, state.pages.length - 1));
}

function renderFiles() {
  const list = $("#file-list");
  list.replaceChildren(...state.sources.map((s) => {
    const chip = document.createElement("div");
    chip.className = "file-chip";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = s.name;
    name.title = `${s.name}: ${s.pageCount} pages, ${formatBytes(s.size)}`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "×";
    btn.setAttribute("aria-label", `Remove ${s.name}`);
    btn.onclick = () => removeSource(s.id);
    chip.append(name, btn);
    return chip;
  }));
  updateCount();
}

function updateCount() {
  const on = state.pages.filter((p) => p.include).length;
  $("#page-count").textContent = `${on} of ${state.pages.length} pages`;
}

// ------------------------------------------------------------------ thumbnails
const thumbCanvases = new Map();
let thumbQueue = Promise.resolve();
const thumbObserver = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    thumbObserver.unobserve(e.target);
    const page = state.pages.find((p) => p.key === e.target.dataset.key);
    const canvas = e.target.querySelector("canvas");
    if (!page || canvas.dataset.done) continue;
    canvas.dataset.done = "1";
    thumbQueue = thumbQueue.then(() => renderPage(page.source, page.index, { width: 220, canvas })).then(() => {}, (err) => {
      if (!state.pages.includes(page)) return; // its file was removed while the thumbnail waited
      console.error(`Thumbnail of page ${page.index + 1} of ${page.source.name} failed`, err);
      canvas.dataset.failed = "1";
      const li = document.querySelector(`.thumb[data-key="${page.key}"]`);
      li?.classList.add("failed");
      li?.setAttribute("title", "This page could not be previewed");
    });
  }
}, { root: null, rootMargin: "200px" });

let dragKey = null;
const clearDropMarks = () => document.querySelectorAll(".drop-before, .drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after"));
/** Dropping on the right half of a thumbnail puts the page after it (so the last slot is reachable). */
const dropsAfter = (ev, li) => { const r = li.getBoundingClientRect(); return ev.clientX > r.left + r.width / 2; };
function renderThumbs() {
  const ol = $("#thumbs");
  thumbObserver.disconnect(); // the old list items are about to be replaced
  const items = state.pages.map((p, i) => {
    const li = document.createElement("li");
    li.className = "thumb";
    li.dataset.key = p.key;
    li.draggable = true;
    li.classList.toggle("off", !p.include);
    li.classList.toggle("current", i === state.current);
    li.style.setProperty("--ar", String(p.size[0] / p.size[1]));
    let canvas = thumbCanvases.get(p.key);
    if (!canvas) { canvas = document.createElement("canvas"); thumbCanvases.set(p.key, canvas); }
    if (canvas.dataset.failed) { li.classList.add("failed"); li.title = "This page could not be previewed"; }
    const num = document.createElement("span");
    num.className = "num";
    num.textContent = String(i + 1);
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = p.include;
    box.title = "Include this page";
    box.setAttribute("aria-label", `Include page ${i + 1}`);
    box.onclick = (ev) => { ev.stopPropagation(); p.include = box.checked; li.classList.toggle("off", !p.include); updateCount(); drawSheetPreview(); };
    li.append(canvas, num, box);
    li.onclick = () => selectPage(state.pages.indexOf(p));
    li.ondragstart = (ev) => { dragKey = p.key; li.classList.add("dragging"); ev.dataTransfer.effectAllowed = "move"; };
    li.ondragend = () => { dragKey = null; li.classList.remove("dragging"); clearDropMarks(); };
    li.ondragover = (ev) => { if (!dragKey || dragKey === p.key) return; ev.preventDefault(); clearDropMarks(); li.classList.add(dropsAfter(ev, li) ? "drop-after" : "drop-before"); };
    li.ondrop = (ev) => { ev.preventDefault(); movePage(dragKey, p.key, dropsAfter(ev, li)); };
    if (!canvas.dataset.done) thumbObserver.observe(li);
    return li;
  });
  ol.replaceChildren(...items);
  updateCount();
}

function movePage(fromKey, targetKey, after = false) {
  if (!fromKey || fromKey === targetKey) return;
  const currentKey = state.pages[state.current]?.key;
  const from = state.pages.findIndex((p) => p.key === fromKey);
  const [moved] = state.pages.splice(from, 1);
  const to = state.pages.findIndex((p) => p.key === targetKey);
  state.pages.splice(after ? to + 1 : to, 0, moved);
  state.current = state.pages.findIndex((p) => p.key === currentKey);
  renderThumbs();
  updatePageLabel();
}

function applyRange(text) {
  const input = $("#range-input");
  const total = state.pages.length;
  input.setCustomValidity("");
  if (!text.trim()) return;
  const wanted = new Set();
  for (const part of text.split(",")) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    // only the part of a range that exists is walked, so "1-60000000" costs as much as "1-<pages>"
    const lo = Math.max(1, Math.min(a, b)), hi = Math.min(total, Math.max(a, b));
    for (let n = lo; n <= hi; n++) wanted.add(n);
  }
  if (!wanted.size) {
    input.setCustomValidity(`No pages match. Use page numbers from 1 to ${total}, like 1-5, 8.`);
    input.reportValidity();
    return;
  }
  state.pages.forEach((p, i) => { p.include = wanted.has(i + 1); });
  renderThumbs();
  drawSheetPreview();
}

// ------------------------------------------------------------------ preview
function pageEdit(page) {
  const e = state.pageEdits[page.key];
  return e && ((e.invertMode && e.invertMode !== "auto") || e.brightnessOffset || e.contrastOffset) ? e : null;
}

/** Style filters plus invert, as the pipeline expects them. */
function withInvert(filters, s = state.settings) {
  return s.invert === "off" ? filters.filter((f) => f !== "invert") : FILTER_ORDER.filter((f) => f === "invert" || filters.includes(f));
}

function filterMessage(page, filters, renderWidth) {
  const s = state.settings;
  const exportWidth = page.size[0] * renderScale(state.pages.length, s.dpi, isMobileDevice());
  const ink = INK_WINDOW[s.ink] || 34;
  return {
    filters: withInvert(filters),
    invertAll: s.invert === "all",
    preserveImages: s.preserve,
    inkWeight: s.ink,
    windowSize: Math.max(6, Math.round((ink * renderWidth) / exportWidth)),
    logoSelections: state.logo ? [state.logo] : [],
    finalTouch: pageEdit(page) || undefined,
  };
}

function needsWork(msg) {
  return msg.filters.length || msg.logoSelections.length || msg.finalTouch;
}

const baseCache = { key: null, width: 0, img: null };
async function baseImage(page, width) {
  if (baseCache.key === page.key && baseCache.width === width) return baseCache.img;
  const { ctx, canvas } = await renderPage(page.source, page.index, { width });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  Object.assign(baseCache, { key: page.key, width, img });
  return img;
}

let previewAbort = null;
let previewTimer = 0;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updatePreview, 60);
}

async function updatePreview() {
  previewAbort?.abort(); // a newer preview replaces this one: drop its queued filter job
  const ctl = previewAbort = new AbortController();
  const page = state.pages[state.current];
  if (!page) return;
  $("#preview-busy").hidden = false;
  try {
    const wrap = $("#canvas-wrap");
    const width = Math.max(480, Math.min(1800, Math.round((wrap.clientWidth - 40) * (window.devicePixelRatio || 1))));
    let img = await baseImage(page, width);
    if (ctl.signal.aborted) return;
    if (!state.compare) {
      const msg = filterMessage(page, state.settings.filters, img.width);
      if (needsWork(msg)) img = await pool.run(img, msg, { signal: ctl.signal });
    }
    if (ctl.signal.aborted) return;
    const canvas = $("#preview");
    canvas.width = img.width;
    canvas.height = img.height;
    canvas.getContext("2d").putImageData(img, 0, 0);
    fitPreview();
  } catch (err) {
    if (err?.name !== "AbortError") console.error(err);
  } finally {
    if (!ctl.signal.aborted) $("#preview-busy").hidden = true;
  }
}

/** Scale the preview canvas (CSS size) to fit the stage without cropping. */
function fitPreview() {
  const canvas = $("#preview");
  const wrap = $("#canvas-wrap");
  if (!canvas.width) return;
  const availW = wrap.clientWidth - 40, availH = wrap.clientHeight - 40;
  const k = Math.min(availW / canvas.width, availH > 120 ? availH / canvas.height : Infinity);
  canvas.style.width = `${Math.floor(canvas.width * k)}px`;
  canvas.style.height = `${Math.floor(canvas.height * k)}px`;
  positionLogoBox();
}

function selectPage(i) {
  if (!state.pages.length) return;
  state.current = (i + state.pages.length) % state.pages.length;
  document.querySelectorAll(".thumb").forEach((li, k) => li.classList.toggle("current", k === state.current));
  document.querySelector(".thumb.current")?.scrollIntoView({ block: "nearest" });
  updatePageLabel();
  syncPageEdit();
  schedulePreview();
  refreshPresetThumbs();
}

function updatePageLabel() {
  const p = state.pages[state.current];
  $("#page-label").textContent = p ? `Page ${state.current + 1} of ${state.pages.length}` : "";
}

// ------------------------------------------------------------------ presets
let presetAbort = null;
function renderPresetCards() {
  const wrap = $("#presets");
  wrap.replaceChildren(...Object.entries(PRESETS).map(([id, p]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "preset";
    b.dataset.preset = id;
    b.setAttribute("role", "radio");
    const c = document.createElement("canvas");
    const label = document.createElement("span");
    label.textContent = p.label;
    b.append(c, label);
    b.onclick = () => update({ filters: [...p.filters] });
    return b;
  }));
  wrap.setAttribute("role", "radiogroup");
}

async function refreshPresetThumbs() {
  presetAbort?.abort();
  const ctl = presetAbort = new AbortController();
  const page = state.pages[state.current];
  if (!page || !pool) return;
  try {
    const { ctx, canvas } = await renderPage(page.source, page.index, { width: 360 });
    if (ctl.signal.aborted) return;
    const base = ctx.getImageData(0, 0, canvas.width, canvas.height);
    await Promise.all(Object.entries(PRESETS).map(async ([id, p]) => {
      const msg = filterMessage(page, p.filters, base.width);
      const img = needsWork(msg) ? await pool.run(base, msg, { signal: ctl.signal }) : base;
      if (ctl.signal.aborted) return;
      const c = document.querySelector(`.preset[data-preset="${id}"] canvas`);
      c.width = img.width;
      c.height = img.height;
      c.style.setProperty("--ar", String(img.width / img.height));
      c.getContext("2d").putImageData(img, 0, 0);
    }));
  } catch (err) {
    if (err?.name !== "AbortError") console.error(err);
  }
}

// ------------------------------------------------------------------ controls
function syncControls() {
  const s = state.settings;
  const preset = presetFor(s.filters);
  document.querySelectorAll(".preset").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.preset === preset)));
  document.querySelectorAll("[data-filter]").forEach((cb) => { cb.checked = s.filters.includes(cb.dataset.filter); });
  $("#preserve").checked = s.preserve;
  $("#preserve").disabled = s.invert === "off";
  document.querySelectorAll("#invert-seg [data-invert]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.invert === s.invert)));
  $("#invert-hint").textContent = INVERT_HINTS[s.invert];
  document.querySelectorAll("#ink-seg [data-ink]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.ink === s.ink)));
  $("#ink-seg").classList.toggle("disabled", !s.filters.includes("threshold"));
  document.querySelectorAll("#layout-chips .chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.layout === s.layout)));
  $("#rows").value = s.rows;
  $("#cols").value = s.cols;
  $("#paper").value = s.paper;
  $("#orientation").value = s.orientation;
  $("#order").value = s.order;
  $("#margin").value = s.margin;
  $("#margin-out").textContent = `${Number(s.margin).toFixed(1)} mm on every side`;
  $("#cut-lines").checked = s.cutLines;
  $("#page-numbers").checked = s.pageNumbers;
  $("#dpi").value = s.dpi;
  $("#dpi-out").textContent = `${s.dpi} (${s.dpi < 160 ? "fast, smaller file" : s.dpi >= 250 ? "sharpest" : "balanced"})`;
}

function bindControls() {
  renderPresetCards();
  $("#layout-chips").replaceChildren(...LAYOUTS.map((l) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.dataset.layout = l.id;
    b.textContent = l.label;
    b.onclick = () => update({ layout: l.id, rows: l.rows, cols: l.cols, orientation: l.orientation }, { preview: false });
    return b;
  }));
  document.querySelectorAll("[data-filter]").forEach((cb) => {
    cb.onchange = () => {
      const f = new Set(state.settings.filters);
      cb.checked ? f.add(cb.dataset.filter) : f.delete(cb.dataset.filter);
      update({ filters: STYLE_FILTERS.filter((x) => f.has(x)) });
    };
  });
  document.querySelectorAll("#invert-seg [data-invert]").forEach((b) => { b.onclick = () => update({ invert: b.dataset.invert }); });
  $("#preserve").onchange = (e) => update({ preserve: e.target.checked }, { presets: true });
  document.querySelectorAll("#ink-seg [data-ink]").forEach((b) => { b.onclick = () => update({ ink: b.dataset.ink }, { presets: true }); });
  const clampInt = (v) => Math.min(8, Math.max(1, Math.round(Number(v) || 1)));
  $("#rows").onchange = (e) => update({ rows: clampInt(e.target.value), layout: "custom" }, { preview: false });
  $("#cols").onchange = (e) => update({ cols: clampInt(e.target.value), layout: "custom" }, { preview: false });
  $("#paper").onchange = (e) => update({ paper: e.target.value }, { preview: false });
  $("#orientation").onchange = (e) => update({ orientation: e.target.value, layout: "custom" }, { preview: false });
  $("#order").onchange = (e) => update({ order: e.target.value }, { preview: false });
  $("#margin").oninput = (e) => update({ margin: Number(e.target.value) }, { preview: false });
  $("#cut-lines").onchange = (e) => update({ cutLines: e.target.checked }, { preview: false });
  $("#page-numbers").onchange = (e) => update({ pageNumbers: e.target.checked }, { preview: false });
  $("#dpi").oninput = (e) => update({ dpi: Number(e.target.value) });

  $("#prev-page").onclick = () => selectPage(state.current - 1);
  $("#next-page").onclick = () => selectPage(state.current + 1);
  $("#select-all").onclick = () => { state.pages.forEach((p) => { p.include = true; }); renderThumbs(); drawSheetPreview(); };
  $("#select-none").onclick = () => { state.pages.forEach((p) => { p.include = false; }); renderThumbs(); drawSheetPreview(); };
  $("#range-input").onchange = (e) => applyRange(e.target.value);
  $("#range-input").oninput = (e) => e.target.setCustomValidity("");

  const cmp = $("#compare-btn");
  cmp.onclick = () => { state.compare = !state.compare; cmp.setAttribute("aria-pressed", String(state.compare)); cmp.textContent = state.compare ? "Show result" : "Show original"; schedulePreview(); };

  // per-page edits
  const pe = $("#page-edit");
  $("#page-edit-btn").onclick = () => { pe.hidden = !pe.hidden; $("#page-edit-btn").setAttribute("aria-expanded", String(!pe.hidden)); syncPageEdit(); };
  const onEdit = () => {
    const page = state.pages[state.current];
    const edit = { invertMode: $("#pe-mode").value, brightnessOffset: Number($("#pe-bright").value), contrastOffset: Number($("#pe-contrast").value) };
    state.pageEdits[page.key] = edit;
    syncPageEdit();
    schedulePreview();
    document.querySelector(`.thumb[data-key="${page.key}"]`)?.classList.toggle("edited", !!pageEdit(page));
  };
  $("#pe-mode").onchange = onEdit;
  $("#pe-bright").oninput = onEdit;
  $("#pe-contrast").oninput = onEdit;
  $("#pe-reset").onclick = () => { delete state.pageEdits[state.pages[state.current].key]; syncPageEdit(); schedulePreview(); };

  // logo tool
  $("#logo-btn").onclick = () => setLogoMode(!state.logoMode);
  $("#logo-done").onclick = () => setLogoMode(false);
  $("#logo-clear").onclick = () => { state.logo = null; positionLogoBox(); schedulePreview(); refreshPresetThumbs(); };
  $("#logo-shape").onchange = (e) => { if (state.logo) { state.logo.shape = e.target.value; positionLogoBox(); schedulePreview(); refreshPresetThumbs(); } };
  bindLogoDrawing();

  $("#export-btn").onclick = doExport;
  $("#cancel-btn").onclick = () => exportAbort?.abort();

  window.addEventListener("keydown", (e) => {
    if ($("#workspace").hidden || e.target.closest("input, select, textarea")) return;
    if (e.key === "ArrowRight") selectPage(state.current + 1);
    if (e.key === "ArrowLeft") selectPage(state.current - 1);
  });
  let resizeTimer = 0;
  window.addEventListener("resize", () => { fitPreview(); clearTimeout(resizeTimer); resizeTimer = setTimeout(schedulePreview, 200); });
}

function syncPageEdit() {
  const page = state.pages[state.current];
  if (!page) return;
  const e = state.pageEdits[page.key] || {};
  $("#pe-mode").value = e.invertMode || "auto";
  $("#pe-bright").value = e.brightnessOffset || 0;
  $("#pe-contrast").value = e.contrastOffset || 0;
  $("#pe-bright-out").textContent = String(e.brightnessOffset || 0);
  $("#pe-contrast-out").textContent = String(e.contrastOffset || 0);
}

// ------------------------------------------------------------------ logo box
function setLogoMode(on) {
  state.logoMode = on;
  $("#logo-btn").setAttribute("aria-pressed", String(on));
  $("#logo-bar").hidden = !on;
  $("#canvas-wrap").classList.toggle("drawing", on);
  if (on && state.compare) $("#compare-btn").click();
  if (state.logo) $("#logo-shape").value = state.logo.shape;
  positionLogoBox();
}

function positionLogoBox() {
  const box = $("#logo-box");
  const L = state.logo;
  if (!state.logoMode || !L) { box.hidden = true; return; }
  const canvas = $("#preview");
  const c = canvas.getBoundingClientRect();
  const w = $("#canvas-wrap").getBoundingClientRect();
  box.hidden = false;
  box.classList.toggle("ellipse", L.shape !== "rectangle");
  Object.assign(box.style, {
    left: `${c.left - w.left + (L.x / 100) * c.width + $("#canvas-wrap").scrollLeft}px`,
    top: `${c.top - w.top + (L.y / 100) * c.height + $("#canvas-wrap").scrollTop}px`,
    width: `${(L.width / 100) * c.width}px`,
    height: `${(L.height / 100) * c.height}px`,
  });
}

function bindLogoDrawing() {
  const canvas = $("#preview");
  let start = null;
  let before = null; // the box before this drag, restored if the system cancels the gesture
  const pct = (ev) => {
    const r = canvas.getBoundingClientRect();
    return { x: Math.min(100, Math.max(0, ((ev.clientX - r.left) / r.width) * 100)), y: Math.min(100, Math.max(0, ((ev.clientY - r.top) / r.height) * 100)) };
  };
  canvas.addEventListener("pointerdown", (ev) => {
    if (!state.logoMode) return;
    start = pct(ev);
    before = state.logo;
    canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!start) return;
    const p = pct(ev);
    state.logo = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), width: Math.abs(p.x - start.x), height: Math.abs(p.y - start.y), shape: $("#logo-shape").value };
    positionLogoBox();
  });
  canvas.addEventListener("pointerup", () => {
    if (!start) return;
    start = null;
    if (state.logo && (state.logo.width < 0.5 || state.logo.height < 0.5)) state.logo = null;
    positionLogoBox();
    schedulePreview();
    refreshPresetThumbs();
  });
  // a scroll, system gesture or second finger interrupts the drag: end it and keep the previous box
  canvas.addEventListener("pointercancel", () => {
    if (!start) return;
    start = null;
    state.logo = before;
    positionLogoBox();
  });
}

// ------------------------------------------------------------------ sheet preview
function drawSheetPreview() {
  const s = state.settings;
  const svg = $("#sheet-svg");
  const sheet = sheetSize(s.paper, s.orientation);
  const included = state.pages.filter((p) => p.include);
  const first = (included[0] || state.pages[0])?.size;
  const aspect = first ? first[0] / first[1] : 16 / 9;
  const per = s.rows * s.cols;
  const geom = { sheet, rows: s.rows, cols: s.cols, marginMm: s.margin, order: s.order };
  const [W, H] = sheet;
  const ns = "http://www.w3.org/2000/svg";
  const el = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  svg.setAttribute("viewBox", `-6 -6 ${W + 12} ${H + 12}`);
  // colours come from the theme (css/app.css .sheet-*)
  const nodes = [el("rect", { class: "sheet-paper", x: 0, y: 0, width: W, height: H, "stroke-width": 2, rx: 3 })];
  const m = marginPt(s.margin);
  nodes.push(el("rect", { class: "sheet-margin", x: m, y: m, width: W - 2 * m, height: H - 2 * m, "stroke-dasharray": "6 5", "stroke-width": 1.2 }));
  for (let k = 0; k < per; k++) {
    const pl = placeSlide(k, aspect * 100, 100, geom);
    nodes.push(el("rect", { class: "sheet-slot", x: pl.x, y: H - pl.y - pl.height, width: pl.width, height: pl.height, "stroke-width": 1.2 }));
    const t = el("text", { class: "sheet-num", x: pl.x + pl.width / 2, y: H - pl.y - pl.height / 2 + 9, "text-anchor": "middle", "font-size": Math.min(28, pl.height / 3), "font-family": "system-ui" });
    t.textContent = String(k + 1);
    nodes.push(t);
  }
  svg.replaceChildren(...nodes);
  const sheets = Math.ceil(included.length / per);
  $("#sheet-caption").textContent = `${included.length} slide${included.length === 1 ? "" : "s"} → ${sheets} sheet${sheets === 1 ? "" : "s"} · ${s.paper === "a4" ? "A4" : "Letter"} ${s.orientation}`;
}

// ------------------------------------------------------------------ export
function formatBytes(n) {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function saveFile(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function doExport() {
  const pages = state.pages.filter((p) => p.include);
  const result = $("#export-result");
  if (!pages.length) { result.hidden = false; result.className = "result fail"; result.textContent = "Tick at least one page to export."; return; }
  const btn = $("#export-btn");
  btn.disabled = true;
  result.hidden = true;
  $("#progress").hidden = false;
  exportAbort = new AbortController();
  const started = performance.now();
  try {
    const { bytes, pipeline, sheets } = await exportPdf(pages, { ...state.settings, filters: withInvert(state.settings.filters), invertAll: state.settings.invert === "all", logo: state.logo, pageEdits: state.pageEdits }, {
      pool, signal: exportAbort.signal,
      onProgress: ({ done, total, stage }) => {
        $("#progress-bar").style.width = `${Math.round((done / total) * 100)}%`;
        $("#progress-text").textContent = `${stage}: ${done} / ${total}`;
      },
    });
    const base = (state.sources[0]?.name || "notes").replace(/\.pdf$/i, "");
    const name = `${base}${state.sources.length > 1 ? "-merged" : ""}-print.pdf`;
    saveFile(bytes, name);
    result.className = "result";
    result.textContent = `Saved ${name}: ${sheets} sheet${sheets === 1 ? "" : "s"}, ${formatBytes(bytes.length)}, in ${((performance.now() - started) / 1000).toFixed(1)} s${pipeline === "vector" ? ". Text stays as vectors." : "."}`;
  } catch (err) {
    result.className = "result fail";
    result.textContent = err?.name === "AbortError" ? "Export cancelled." : `Export failed: ${err?.message || err}`;
    if (err?.name !== "AbortError") console.error(err);
  } finally {
    result.hidden = false;
    btn.disabled = false;
    $("#progress").hidden = true;
    $("#progress-bar").style.width = "0";
    exportAbort = null;
  }
}

// ------------------------------------------------------------------ start
function bindLanding() {
  const dz = $("#dropzone");
  $("#file-input").onchange = (e) => { addFiles(e.target.files); e.target.value = ""; };
  $("#add-input").onchange = (e) => { addFiles(e.target.files); e.target.value = ""; };
  dz.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("#file-input").click(); } });
  // one listener on the page: dropping anywhere (including the drop zone) adds the files once
  document.body.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); dz.classList.add("drag"); } });
  document.body.addEventListener("dragleave", (e) => { if (!e.relatedTarget) dz.classList.remove("drag"); });
  document.body.addEventListener("drop", (e) => {
    dz.classList.remove("drag");
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  });
}

bindLanding();
bindControls();
syncControls();

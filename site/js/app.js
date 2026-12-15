import { FilterPool, IMAGE_TYPES, PdfOpenError, exportPdf, openImage, openPdf, protectRegions, renderPage } from "./engine.js?v=5a49f73dba";
import { INK_WINDOW } from "./filters.js?v=5a49f73dba";
import { NOTE_FILLS, PAPER, PER_PAGE, PRESETS, chosenTemplate, isMobileDevice, marginPt, paperSavings, placeOnSheet, presetFor, renderScale, resolveLayout, sheetDecor, slotDecor, templateById, templatesFor } from "./layout.js?v=5a49f73dba";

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
  paper: "a4", perPage: "1", rows: 2, cols: 3, orientation: "landscape", margin: 5, order: "horizontal",
  dpi: 200, cutLines: false, pageNumbers: false,
  // templates: the card chosen for each count and orientation, e.g. { "4-portrait": "p4-notes-right" }
  templates: {}, notesFill: "ruled", notesHeader: true, costPerPage: 2, currency: "₹",
};
const CURRENCIES = ["₹", "$", "€", "£", "Rs"];

const state = {
  sources: [], pages: [], current: 0, nextId: 1,
  settings: loadSettings(), logo: null, logoBefore: null, pageEdits: {}, compare: false, logoMode: false,
  // Protect Area boxes: { x, y, width, height } as fractions (0–1) of the page as shown, shape, page key or null for every page
  protect: [], areaTool: "logo", protectShape: "rectangle",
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
  const raw = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  const s = { ...raw, ...migrateLayout(raw) };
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
    perPage: oneOf(s.perPage, PER_PAGE),
    templates: cleanTemplates(s.templates),
    rows: int(s.rows, 1, 8),
    cols: int(s.cols, 1, 8),
    orientation: oneOf(s.orientation, ["portrait", "landscape"]),
    margin: num(s.margin, 2.5, 10),
    order: oneOf(s.order, ["horizontal", "vertical"]),
    dpi: num(s.dpi, 100, 300),
    cutLines: bool(s.cutLines),
    pageNumbers: bool(s.pageNumbers),
    notesFill: oneOf(s.notesFill, NOTE_FILLS),
    notesHeader: bool(s.notesHeader),
    costPerPage: num(s.costPerPage, 0, 1000),
    currency: oneOf(s.currency, CURRENCIES),
  };
  // a custom grid is only kept whole: one bad dimension resets it
  if (clean.rows === undefined || clean.cols === undefined) { clean.rows = clean.cols = undefined; if (clean.perPage === "custom") clean.perPage = undefined; }
  const out = { ...DEFAULTS, filters: [...DEFAULTS.filters] };
  for (const [k, v] of Object.entries(clean)) if (v !== undefined) out[k] = v;
  return out;
}
/** Only known cards, filed under their own count and orientation. */
function cleanTemplates(t) {
  const out = {};
  if (!t || typeof t !== "object" || Array.isArray(t)) return out;
  for (const [key, id] of Object.entries(t)) {
    const tpl = typeof id === "string" ? templateById(id) : null;
    if (tpl && key === `${tpl.slidesPerPage}-${tpl.orientation}`) out[key] = id;
  }
  return out;
}

/** Saves from before the layout cards: grid chips, Note-Taking and Question Practice become a count and a card. */
function migrateLayout(s) {
  if (s.perPage !== undefined) return {};
  if (s.layoutMode === "notes") {
    const n = s.notesPer === 4 ? 4 : 3;
    return { perPage: String(n), orientation: "portrait", templates: { [`${n}-portrait`]: n === 4 ? "p4-notes-right" : "p3-notes-right" }, notesFill: s.noteStyle === "dots" ? "dots" : "ruled" };
  }
  if (s.layoutMode === "practice") {
    if (s.practicePer !== 4) return { perPage: "2", orientation: "portrait", templates: { "2-portrait": "p2-practice" }, notesFill: "blank" };
    return { perPage: "4", orientation: "portrait", templates: { "4-portrait": s.order === "vertical" ? "p4-2x2-lines-col" : "p4-2x2-lines" }, notesFill: "blank" };
  }
  const OLD = { 1: "1", 2: "2", 3: "3", 4: "4", "4g": "4", 6: "6", 8: "8", custom: "custom" };
  const perPage = typeof s.layout === "string" && Object.hasOwn(OLD, s.layout) ? OLD[s.layout] : null;
  if (!perPage) return {};
  const out = { perPage };
  if (s.layout === "4" && s.orientation !== "landscape") out.templates = { "4-portrait": "p4-stacked" };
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

const OPEN_FAILURES = { password: "password-protected", "no-pages": "has no pages", unreadable: "couldn't be opened", "too-large": "too large to open (over 100 megapixels)" };

const isPdf = (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
const isImage = (f) => f.type in IMAGE_TYPES || /\.(jpe?g|png|webp)$/i.test(f.name);

async function addFiles(fileList) {
  const files = [...fileList].filter((f) => isPdf(f) || isImage(f));
  if (!files.length) { showLoadError("Please choose PDF files, photos or screenshots (JPG, PNG, WebP)."); return; }
  showLoadError("");
  document.body.style.cursor = "progress";
  const failures = [];
  for (const file of files) {
    try {
      const src = isPdf(file) ? await openPdf(file) : await openImage(file);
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
    if (baseCache.key === p.key) Object.assign(baseCache, { key: null, width: 0, img: null, boxes: null });
  }
  const gone = new Set(state.pages.filter((p) => p.source === src).map((p) => p.key));
  state.protect = state.protect.filter((b) => !gone.has(b.page));
  state.pages = state.pages.filter((p) => p.source !== src);
  if (src.doc) src.doc.loadingTask.destroy().catch((err) => console.error(`Closing ${src.name} failed`, err));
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
    name.title = s.kind === "image" ? `${s.name}: image, ${formatBytes(s.size)}` : `${s.name}: ${s.pageCount} pages, ${formatBytes(s.size)}`;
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
  markEditedThumbs();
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

function filterMessage(page, filters, renderWidth, imageBoxes = null) {
  const s = state.settings;
  const exportWidth = page.size[0] * renderScale(state.pages.length, s.dpi, isMobileDevice());
  const ink = INK_WINDOW[s.ink] || 34;
  return {
    filters: withInvert(filters),
    imageBoxes,
    invertAll: s.invert === "all",
    preserveImages: s.preserve,
    inkWeight: s.ink,
    windowSize: Math.max(6, Math.round((ink * renderWidth) / exportWidth)),
    logoSelections: state.logo ? [state.logo] : [],
    finalTouch: touchFor(page, withInvert(filters)),
  };
}

/** The page's own edits plus the Protect Area boxes that apply to it (only when a style changes pixels). */
function touchFor(page, filters) {
  const edit = pageEdit(page);
  const regions = filters.length && edit?.invertMode !== "keep-original" ? protectRegions(state.protect, page.key) : [];
  return regions.length ? { ...(edit || {}), regions } : edit || undefined;
}

function needsWork(msg) {
  return msg.filters.length || msg.logoSelections.length || msg.finalTouch;
}

const baseCache = { key: null, width: 0, img: null, boxes: null };
async function baseImage(page, width) {
  if (baseCache.key === page.key && baseCache.width === width) return baseCache.img;
  const { ctx, canvas, imageBoxes } = await renderPage(page.source, page.index, { width, images: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  Object.assign(baseCache, { key: page.key, width, img, boxes: imageBoxes });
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
      const msg = filterMessage(page, state.settings.filters, img.width, baseCache.key === page.key ? baseCache.boxes : null);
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
  positionLogoBox();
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
  const inkOn = s.filters.includes("threshold"); // ink weight only applies to Black & White
  $("#ink-seg").classList.toggle("disabled", !inkOn);
  for (const b of $("#ink-seg").querySelectorAll("button")) b.disabled = !inkOn;
  $("#rows").value = s.rows;
  $("#cols").value = s.cols;
  $("#paper").value = s.paper;
  $("#order").value = s.order;
  $("#margin").value = s.margin;
  $("#margin-out").textContent = `${Number(s.margin).toFixed(1)} mm on every side`;
  $("#cut-lines").checked = s.cutLines;
  $("#page-numbers").checked = s.pageNumbers;
  syncLayoutMode();
  $("#dpi").value = s.dpi;
  $("#dpi-out").textContent = `${s.dpi} (${s.dpi < 160 ? "fast, smaller file" : s.dpi >= 250 ? "sharpest" : "balanced"})`;
}

function bindControls() {
  renderPresetCards();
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
  $("#rows").onchange = (e) => update({ rows: clampInt(e.target.value), perPage: "custom" }, { preview: false });
  $("#cols").onchange = (e) => update({ cols: clampInt(e.target.value), perPage: "custom" }, { preview: false });
  $("#paper").onchange = (e) => update({ paper: e.target.value }, { preview: false });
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

  bindAreaTools();
  bindLayoutModes();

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

// ------------------------------------------------------------------ area tools (Remove logo, Protect area)
const AREA_HINTS = {
  logo: "Drag over the logo on the preview. The same spot is cleared on every page.",
  protect: "Drag over a diagram or photo to keep it exactly as on the slide. This page only, unless All pages is ticked.",
};

/** Open the drawing bar with a tool ("logo" or "protect"), switch tools, or close it (on = false). */
function setLogoMode(on, tool = state.areaTool) {
  state.logoMode = on;
  state.areaTool = tool;
  for (const b of document.querySelectorAll("#logo-btn, #protect-btn")) b.setAttribute("aria-pressed", String(on && b.dataset.tool === tool));
  document.querySelectorAll("#tool-seg [data-tool]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.tool === tool)));
  $("#logo-bar").hidden = !on;
  $("#canvas-wrap").classList.toggle("drawing", on);
  $("#area-hint").textContent = AREA_HINTS[tool];
  $("#protect-all-wrap").hidden = tool !== "protect";
  $("#logo-shape").value = tool === "protect" ? state.protectShape : state.logo?.shape || "ellipse";
  if (on && state.compare) $("#compare-btn").click();
  positionLogoBox();
}

/** A box given as fractions of the page, placed over the preview canvas (CSS pixels inside the wrap). */
function boxStyle(f) {
  const c = $("#preview").getBoundingClientRect();
  const wrap = $("#canvas-wrap");
  const w = wrap.getBoundingClientRect();
  return {
    left: `${c.left - w.left + f.x * c.width + wrap.scrollLeft}px`,
    top: `${c.top - w.top + f.y * c.height + wrap.scrollTop}px`,
    width: `${f.width * c.width}px`,
    height: `${f.height * c.height}px`,
  };
}

const protectOnPage = (key) => state.protect.filter((b) => !b.page || b.page === key);

/** Draw the logo box and this page's Protect Area boxes over the preview while a tool is open. */
function positionLogoBox() {
  const box = $("#logo-box");
  const L = state.logo;
  if (!state.logoMode || !L) box.hidden = true;
  else {
    box.hidden = false;
    box.classList.toggle("ellipse", L.shape !== "rectangle");
    Object.assign(box.style, boxStyle({ x: L.x / 100, y: L.y / 100, width: L.width / 100, height: L.height / 100 }));
  }
  const layer = $("#protect-layer");
  const page = state.pages[state.current];
  if (!state.logoMode || !page) { layer.replaceChildren(); return; }
  layer.replaceChildren(...[...protectOnPage(page.key), ...(state.drawingProtect ? [state.drawingProtect] : [])].map((b) => {
    const d = document.createElement("div");
    d.className = `protect-box${b.shape === "ellipse" ? " ellipse" : ""}`;
    Object.assign(d.style, boxStyle(b));
    const badge = document.createElement("span");
    badge.className = "area-badge";
    badge.textContent = b.page ? "Keep" : "Keep · all pages";
    d.append(badge);
    if (b !== state.drawingProtect) {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "area-del";
      del.textContent = "×";
      del.setAttribute("aria-label", "Delete this protected area");
      del.onclick = () => removeProtect(b);
      d.append(del);
    }
    return d;
  }));
}

function areasChanged() {
  positionLogoBox();
  schedulePreview();
  refreshPresetThumbs();
  markEditedThumbs();
}

function removeProtect(b) {
  state.protect = state.protect.filter((x) => x !== b);
  areasChanged();
}

/** Thumbnails of pages with their own edits or Protect Area boxes get a marker. */
function markEditedThumbs() {
  for (const li of document.querySelectorAll(".thumb")) {
    const p = state.pages.find((x) => x.key === li.dataset.key);
    li.classList.toggle("edited", !!p && (!!pageEdit(p) || state.protect.some((b) => b.page === p.key)));
  }
}

function bindLogoDrawing() {
  const canvas = $("#preview");
  let start = null;
  const frac = (ev) => {
    const r = canvas.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) };
  };
  const rectFrom = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) });
  canvas.addEventListener("pointerdown", (ev) => {
    if (!state.logoMode) return;
    start = frac(ev);
    if (state.areaTool === "logo") state.logoBefore = state.logo; // restored by Undo, or if the system cancels the gesture
    canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!start) return;
    const r = rectFrom(start, frac(ev));
    if (state.areaTool === "logo") state.logo = { x: r.x * 100, y: r.y * 100, width: r.width * 100, height: r.height * 100, shape: $("#logo-shape").value };
    else state.drawingProtect = { ...r, shape: state.protectShape, page: $("#protect-all").checked ? null : state.pages[state.current].key };
    positionLogoBox();
  });
  canvas.addEventListener("pointerup", () => {
    if (!start) return;
    start = null;
    if (state.areaTool === "logo") {
      if (state.logo && (state.logo.width < 0.5 || state.logo.height < 0.5)) state.logo = state.logoBefore;
    } else {
      const b = state.drawingProtect;
      state.drawingProtect = null;
      if (b && b.width >= 0.005 && b.height >= 0.005) state.protect.push(b);
    }
    areasChanged();
  });
  // a scroll, system gesture or second finger interrupts the drag: end it and keep what was there
  canvas.addEventListener("pointercancel", () => {
    if (!start) return;
    start = null;
    if (state.areaTool === "logo") state.logo = state.logoBefore;
    state.drawingProtect = null;
    positionLogoBox();
  });
}

function bindAreaTools() {
  for (const b of document.querySelectorAll("#logo-btn, #protect-btn")) {
    b.onclick = () => setLogoMode(!(state.logoMode && state.areaTool === b.dataset.tool), b.dataset.tool);
  }
  document.querySelectorAll("#tool-seg [data-tool]").forEach((b) => { b.onclick = () => setLogoMode(true, b.dataset.tool); });
  $("#logo-done").onclick = () => setLogoMode(false);
  $("#logo-clear").onclick = () => {
    if (state.areaTool === "logo") { state.logoBefore = state.logo; state.logo = null; }
    else { const key = state.pages[state.current]?.key; state.protect = state.protect.filter((b) => b.page && b.page !== key); }
    areasChanged();
  };
  $("#area-undo").onclick = () => {
    if (state.areaTool === "logo") { const prev = state.logoBefore; state.logoBefore = state.logo; state.logo = prev; }
    else state.protect.pop();
    areasChanged();
  };
  $("#logo-shape").onchange = (e) => {
    if (state.areaTool === "protect") { state.protectShape = e.target.value; return; }
    if (state.logo) { state.logo.shape = e.target.value; areasChanged(); }
  };
  bindLogoDrawing();
}

// ------------------------------------------------------------------ sheet preview
const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  return n;
}

/** Width ÷ height of the first slide that will print (16:9 before any file is open). */
function deckAspect() {
  const first = (state.pages.find((p) => p.include) || state.pages[0])?.size;
  return first ? first[0] / first[1] : 16 / 9;
}

/**
 * A sheet as SVG nodes, drawn from the very placement and shapes the PDF writer uses (layout.js), so a card,
 * the live preview and the printed page always match. SVG is y-down: y becomes H - y.
 * mini: the small card version (no margin line, every third note line, strokes in screen pixels).
 */
function sheetNodes(g, aspect, { mini = false } = {}) {
  const [W, H] = g.sheet;
  const px = (w) => ({ "stroke-width": w, "vector-effect": "non-scaling-stroke" });
  const nodes = [svgEl("rect", { class: "sheet-paper", x: 0, y: 0, width: W, height: H, rx: mini ? 14 : 3, ...px(mini ? 1 : 1.5) })];
  if (!mini) {
    const m = marginPt(g.marginMm);
    nodes.push(svgEl("rect", { class: "sheet-margin", x: m, y: m, width: W - 2 * m, height: H - 2 * m, "stroke-dasharray": "6 5", ...px(1) }));
  }
  for (const d of sheetDecor(g, { mini })) {
    if (d.t === "rect") nodes.push(svgEl("rect", { class: "sheet-zone", x: d.x, y: H - d.y - d.h, width: d.w, height: d.h, rx: d.r || 0, ...px(mini ? 1 : 1.2) }));
    else if (d.t === "line") nodes.push(svgEl("line", { class: d.fill ? "sheet-fill" : "sheet-decor", x1: d.x1, y1: H - d.y1, x2: d.x2, y2: H - d.y2, "stroke-dasharray": d.dash ? d.dash.join(" ") : null, "stroke-linecap": d.cap || null, ...px(d.cap ? (mini ? 1.6 : 2) : 1) }));
    else if (d.t === "text" && !mini) { const t = svgEl("text", { class: "sheet-num", x: d.x, y: H - d.y, "font-size": 11, "font-family": "system-ui" }); t.textContent = d.text; nodes.push(t); }
  }
  for (let k = 0; k < g.per; k++) {
    const pl = placeOnSheet(k, aspect * 100, 100, g);
    nodes.push(svgEl("rect", { class: "sheet-slot", x: pl.x, y: H - pl.y - pl.height, width: pl.width, height: pl.height, rx: mini ? 6 : 1.5, ...px(1) }));
    const size = Math.min(mini ? 120 : 28, pl.height * 0.45, pl.width * 0.45);
    const t = svgEl("text", { class: "sheet-num", x: pl.x + pl.width / 2, y: H - pl.y - pl.height / 2 + size * 0.36, "text-anchor": "middle", "font-size": size, "font-family": "system-ui", "font-weight": mini ? 600 : null });
    t.textContent = String(k + 1);
    nodes.push(t);
  }
  return nodes;
}

/** The wireframe cards for 1–4 slides per sheet, drawn from LAYOUT_TEMPLATES for the current orientation. */
function renderTemplateStrip(aspect) {
  const s = state.settings;
  const strip = $("#tpl-strip");
  const cards = ["1", "2", "3", "4"].includes(s.perPage) ? templatesFor(s.perPage, s.orientation) : [];
  strip.hidden = cards.length === 0;
  if (!cards.length) { strip.replaceChildren(); return; }
  const chosen = chosenTemplate(s).id;
  strip.replaceChildren(...cards.map((t) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tpl-card";
    b.dataset.tpl = t.id;
    b.title = t.label;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(t.id === chosen));
    b.setAttribute("aria-label", t.label);
    const g = resolveLayout(s, t);
    const svg = svgEl("svg", { viewBox: `-8 -8 ${g.sheet[0] + 16} ${g.sheet[1] + 16}`, "aria-hidden": "true", class: t.orientation });
    svg.replaceChildren(...sheetNodes(g, aspect, { mini: true }));
    const tick = document.createElement("span");
    tick.className = "tpl-check";
    tick.setAttribute("aria-hidden", "true");
    tick.append(svgEl("svg", { viewBox: "0 0 16 16" }));
    tick.firstChild.append(svgEl("path", { d: "M4 8.5l2.6 2.6L12 5.6" }));
    b.append(svg, tick);
    b.onclick = () => {
      if (t.id === chosen) return;
      update({ templates: { ...state.settings.templates, [`${t.slidesPerPage}-${t.orientation}`]: t.id } }, { preview: false });
      $(`#tpl-strip [data-tpl="${t.id}"]`)?.focus();
    };
    return b;
  }));
}

function drawSheetPreview() {
  const s = state.settings;
  const g = resolveLayout(s);
  const aspect = deckAspect();
  const included = state.pages.filter((p) => p.include);
  renderTemplateStrip(aspect);
  const svg = $("#sheet-svg");
  svg.setAttribute("viewBox", `-6 -6 ${g.sheet[0] + 12} ${g.sheet[1] + 12}`);
  svg.replaceChildren(...sheetNodes(g, aspect));
  svg.setAttribute("aria-label", `Sheet layout preview: ${g.template.label}${g.template.hasNotes ? `, ${s.notesFill === "blank" ? "blank" : s.notesFill === "dots" ? "dot grid" : "ruled"} note space` : ""}`);
  const sheets = Math.ceil(included.length / g.per);
  $("#sheet-caption").textContent = `${g.template.label} · ${included.length} slide${included.length === 1 ? "" : "s"} → ${sheets} sheet${sheets === 1 ? "" : "s"} · ${s.paper === "a4" ? "A4" : "Letter"} ${s.orientation}`;
  updateSavings(included.length, g.per);
}

/** "64 slides → 8 A4 sheets • 88% paper saved • ~₹112 saved (at ₹2/page)", live as pages and layouts change. */
function updateSavings(active, per) {
  const s = state.settings;
  const { sheetsNeeded, sheetsSaved, percentSaved, moneySaved } = paperSavings(active, per, s.costPerPage);
  const paper = s.paper === "a4" ? "A4" : "Letter";
  const money = (v) => `${s.currency}${s.currency.length > 1 ? " " : ""}${Number(v.toFixed(2)).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  const parts = [`${active} slide${active === 1 ? "" : "s"} → ${sheetsNeeded} ${paper} sheet${sheetsNeeded === 1 ? "" : "s"}`];
  if (sheetsSaved > 0) parts.push(`${percentSaved}% paper saved`, `~${money(moneySaved)} saved`);
  else if (s.filters.length) parts.push("Ink-saving mode ON");
  $("#savings-text").textContent = parts.join(" • ");
  const rate = $("#rate-btn");
  rate.hidden = sheetsSaved === 0;
  rate.textContent = `(at ${money(s.costPerPage)}/page)`;
  $("#savings").classList.toggle("ink", sheetsSaved === 0 && s.filters.length > 0);
}

function syncLayoutMode() {
  const s = state.settings;
  const t = chosenTemplate(s);
  document.querySelectorAll("#per-seg [data-per]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.per === s.perPage)));
  document.querySelectorAll("#orient-seg [data-orient]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.orient === s.orientation)));
  $("#custom-opts").hidden = s.perPage !== "custom";
  // a card fixes its own reading order; the order choice is for the plain grids
  $("#order-wrap").hidden = !t.grid || t.slidesPerPage < 2;
  $("#notes-bar").hidden = !t.hasNotes;
  $("#notes-header-label").textContent = `“${t.noteTitle}” header`;
  document.querySelectorAll("#fill-seg [data-fill]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.fill === s.notesFill)));
  $("#notes-header").checked = s.notesHeader;
  document.querySelectorAll("#rate-edit [data-rate]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.rate === s.costPerPage)));
  if (document.activeElement !== $("#rate-input")) $("#rate-input").value = s.costPerPage;
  $("#currency").value = s.currency;
}

function bindLayoutModes() {
  const opts = { preview: false };
  document.querySelectorAll("#per-seg [data-per]").forEach((b) => { b.onclick = () => update({ perPage: b.dataset.per }, opts); });
  document.querySelectorAll("#orient-seg [data-orient]").forEach((b) => { b.onclick = () => update({ orientation: b.dataset.orient }, opts); });
  document.querySelectorAll("#fill-seg [data-fill]").forEach((b) => { b.onclick = () => update({ notesFill: b.dataset.fill }, opts); });
  $("#notes-header").onchange = (e) => update({ notesHeader: e.target.checked }, opts);
  const rateEdit = $("#rate-edit");
  $("#rate-btn").onclick = () => { rateEdit.hidden = !rateEdit.hidden; $("#rate-btn").setAttribute("aria-expanded", String(!rateEdit.hidden)); };
  document.querySelectorAll("#rate-edit [data-rate]").forEach((b) => { b.onclick = () => update({ costPerPage: +b.dataset.rate }, opts); });
  $("#rate-input").oninput = (e) => {
    const v = Number(e.target.value);
    if (e.target.value !== "" && Number.isFinite(v) && v >= 0 && v <= 1000) update({ costPerPage: v }, opts);
  };
  $("#currency").onchange = (e) => update({ currency: CURRENCIES.includes(e.target.value) ? e.target.value : "₹" }, opts);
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
    const { bytes, pipeline, sheets } = await exportPdf(pages, { ...state.settings, filters: withInvert(state.settings.filters), invertAll: state.settings.invert === "all", logo: state.logo, pageEdits: state.pageEdits, protect: state.protect }, {
      pool, signal: exportAbort.signal,
      onProgress: ({ done, total, stage }) => {
        const pct = Math.round((done / total) * 100);
        $("#progress-bar").style.width = `${pct}%`;
        $("#progress-meter").setAttribute("aria-valuenow", pct);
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
    $("#progress-meter").setAttribute("aria-valuenow", 0);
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

/** A screenshot (or a copied file) pasted anywhere on the page joins the queue. */
let pasteCount = 0;
function bindPaste() {
  document.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.items || [])].filter((it) => it.kind === "file").map((it) => it.getAsFile()).filter(Boolean);
    if (!files.length) return;
    e.preventDefault();
    addFiles(files.map((f) => {
      if (isPdf(f) || !isImage(f) || (f.name && !/^image\.\w+$/i.test(f.name))) return f;
      const ext = IMAGE_TYPES[f.type] === "jpeg" ? "jpg" : IMAGE_TYPES[f.type] || "png";
      return new File([f], `Pasted screenshot ${++pasteCount}.${ext}`, { type: f.type });
    }));
  });
}

bindLanding();
bindPaste();
bindControls();
syncControls();

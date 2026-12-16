import { FilterPool, IMAGE_TYPES, PdfOpenError, exportPdf, openImage, openPdf, protectRegions, renderPage } from "./engine.js?v=1d61fa4e02";
import { INK_WINDOW } from "./filters.js?v=1d61fa4e02";
import { DEFAULT_PRESET, NOTE_FILLS, PAPER, PRESETS, PRESET_FILTERS, PRINT_PRESETS, chosenPreset, isMobileDevice, marginPt, paperSavings, placeOnSheet, presetById, presetFor, presetsFor, renderScale, resolveLayout, sheetDecor, slotDecor } from "./layout.js?v=1d61fa4e02";

const PRESET_IDS = PRINT_PRESETS.map((p) => p.id);
/** The wireframe cards of the first card picker (1–4 per sheet), as presets of the catalog. */
const OLD_CARDS = {
  "p1-center": "1s-classic-center", "p1-notes-below": "1s-top-rounded", "p1-lines-below": "1s-mid-rounded", "p1-notes-above": "1s-bottom-notes", "p1-notes-right": "1s-top-rounded",
  "l1-center": "1s-full-landscape", "l1-lines-below": "1s-top-notes", "l1-notes-right": "1s-top-notes", "l1-notes-left": "1s-top-notes",
  "p2-stacked": "2s-stacked-center", "p2-lines-below": "2s-top-rounded", "p2-lines-above": "2s-bottom-sharp", "p2-pair-notes": "2s-wide-notes", "p2-practice": "2s-top-rounded",
  "l2-notes-right": "2s-side-notes", "l2-notes-left": "2s-left-sharp-notes", "l2-side": "2s-side-by-side", "l2-side-notes-below": "2s-row-combined",
  "p3-stacked": "3s-3-slide-classic", "p3-strip-right": "3s-margin-notes", "p3-strip-left": "3s-left-margin", "p3-notes-right": "3s-margin-notes",
  "l3-notes-right": "3s-wide-side-notes", "l3-row": "3s-3-col-strip", "l3-row-notes-below": "3s-row-notes",
  "p4-2x2": "4s-portrait-2x2", "p4-2x2-lines": "4s-2x2-rounded", "p4-2x2-lines-col": "4s-down-rounded", "p4-stacked": "4s-4-stacked", "p4-notes-right": "4s-side-notes", "p4-notes-left": "4s-left-sharp",
  "l4-2x2": "4s-across-grid", "l4-2x2-col": "4s-down-grid", "l4-2x2-lines": "4s-across-notes", "l4-2x2-lines-col": "4s-down-sharp", "l4-notes-right": "4s-cornell-column",
};
/** The card each count and orientation showed first. */
const OLD_FIRST = { "1-portrait": "p1-center", "1-landscape": "l1-center", "2-portrait": "p2-stacked", "2-landscape": "l2-notes-right", "3-portrait": "p3-stacked", "3-landscape": "l3-notes-right", "4-portrait": "p4-2x2", "4-landscape": "l4-2x2" };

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
  paper: "a4", presetFilter: "all", presetId: DEFAULT_PRESET, lastPresetId: DEFAULT_PRESET, rows: 2, cols: 3, orientation: "landscape", margin: 5, order: "horizontal",
  dpi: 200, cutLines: false, pageNumbers: false,
  notesFillStyle: "ruled", showNotesHeader: true, costPerPage: 2, currency: "₹",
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
  const mid = { ...raw, ...migrateLayout(raw) };
  const s = { ...mid, ...migratePreset(mid) };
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
    presetFilter: oneOf(s.presetFilter, PRESET_FILTERS),
    presetId: oneOf(s.presetId, [...PRESET_IDS, "custom"]),
    lastPresetId: oneOf(s.lastPresetId, PRESET_IDS),
    rows: int(s.rows, 1, 8),
    cols: int(s.cols, 1, 8),
    orientation: oneOf(s.orientation, ["portrait", "landscape"]),
    margin: num(s.margin, 2.5, 10),
    order: oneOf(s.order, ["horizontal", "vertical"]),
    dpi: num(s.dpi, 100, 300),
    cutLines: bool(s.cutLines),
    pageNumbers: bool(s.pageNumbers),
    notesFillStyle: oneOf(s.notesFillStyle, NOTE_FILLS),
    showNotesHeader: bool(s.showNotesHeader),
    costPerPage: num(s.costPerPage, 0, 1000),
    currency: oneOf(s.currency, CURRENCIES),
  };
  // a custom grid is only kept whole: one bad dimension resets it
  if (clean.rows === undefined || clean.cols === undefined) { clean.rows = clean.cols = undefined; if (clean.presetId === "custom") clean.presetId = undefined; }
  const out = { ...DEFAULTS, filters: [...DEFAULTS.filters] };
  for (const [k, v] of Object.entries(clean)) if (v !== undefined) out[k] = v;
  // the filter always shows the chosen layout: Custom goes with the Custom pill, a preset with All or its own count
  if (out.presetId === "custom") out.presetFilter = "custom";
  else {
    const p = presetById(out.presetId);
    if (out.presetFilter === "custom" || (out.presetFilter !== "all" && String(p.slides) !== out.presetFilter)) out.presetFilter = "all";
    out.orientation = p.orientation;
    out.order = p.order === "down" ? "vertical" : "horizontal";
  }
  return out;
}
/** Saves from the first card picker (a count, a card per count and orientation, notesFill) become a preset. */
function migratePreset(s) {
  if (s.presetId !== undefined || s.perPage === undefined) return {};
  const out = {};
  if (typeof s.notesFill === "string") out.notesFillStyle = s.notesFill;
  if (typeof s.notesHeader === "boolean") out.showNotesHeader = s.notesHeader;
  const orient = s.orientation === "landscape" ? "landscape" : "portrait";
  const per = String(s.perPage);
  let id = null;
  if (per === "custom") return { ...out, presetId: "custom", presetFilter: "custom" };
  if (["1", "2", "3", "4"].includes(per)) {
    const key = `${per}-${orient}`;
    const card = s.templates && typeof s.templates === "object" && typeof s.templates[key] === "string" && Object.hasOwn(OLD_CARDS, s.templates[key]) ? s.templates[key] : OLD_FIRST[key];
    id = OLD_CARDS[card];
  } else if (per === "6") id = orient === "landscape" ? "6s-landscape-2x3" : s.order === "vertical" ? "6s-down-3x2" : "6s-across-3x2";
  else if (per === "8") id = orient === "landscape" ? "8s-landscape-2x4" : s.order === "vertical" ? "8s-down-4x2" : "8s-portrait-4x2";
  if (!id) return out;
  return { ...out, presetId: id, lastPresetId: id, presetFilter: "all" };
}

/** Saves from before the layout cards: grid chips, Note-Taking and Question Practice become a count and a card. */
function migrateLayout(s) {
  if (s.perPage !== undefined || s.presetId !== undefined) return {};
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
  $("#rows").onchange = (e) => update({ rows: clampInt(e.target.value), ...toCustom() }, { preview: false });
  $("#cols").onchange = (e) => update({ cols: clampInt(e.target.value), ...toCustom() }, { preview: false });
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

/** The preset cards for the current filter, drawn from PRINT_PRESETS at the deck's own slide shape. */
let carouselKey = "", carouselShown = "";
function renderPresetCarousel(aspect) {
  const s = state.settings;
  const custom = s.presetFilter === "custom";
  const list = custom ? [] : presetsFor(s.presetFilter);
  $("#preset-count").textContent = custom ? "Custom grid" : `${list.length} preset${list.length === 1 ? "" : "s"}`;
  $("#preset-carousel").hidden = custom;
  const track = $("#preset-track");
  const chosen = s.presetId;
  // rebuild only when what the cards draw changes; a new choice just moves the checked state
  const key = [s.presetFilter, aspect.toFixed(4), s.paper, s.margin, s.notesFillStyle, s.showNotesHeader].join("|");
  if (key !== carouselKey) {
    carouselKey = key;
    track.replaceChildren(...list.map((p) => presetCard(p, aspect)));
    carouselShown = "";
  }
  for (const b of track.children) {
    const on = b.dataset.preset === chosen;
    b.setAttribute("aria-checked", String(on));
    b.tabIndex = on ? 0 : -1;
  }
  // nothing chosen in this list (it cannot happen through the controls): the first card takes the tab stop
  if (track.children.length && !track.querySelector('[tabindex="0"]')) track.children[0].tabIndex = 0;
  if (!custom && chosen !== carouselShown) { carouselShown = chosen; revealCard(track.querySelector(`[data-preset="${chosen}"]`)); }
  syncCarouselNav();
}

function presetCard(p, aspect) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "preset-card";
  b.dataset.preset = p.id;
  b.setAttribute("role", "radio");
  b.setAttribute("aria-label", `${p.name}, ${p.subtitle}`);
  const badge = document.createElement("span");
  badge.className = "preset-badge";
  badge.textContent = p.badge;
  const g = resolveLayout(state.settings, p);
  const svg = svgEl("svg", { viewBox: `-8 -8 ${g.sheet[0] + 16} ${g.sheet[1] + 16}`, "aria-hidden": "true", class: `preset-mini ${p.orientation}` });
  svg.replaceChildren(...sheetNodes(g, aspect, { mini: true }));
  const name = document.createElement("span");
  name.className = "preset-name";
  name.textContent = p.name;
  const sub = document.createElement("span");
  sub.className = "preset-sub";
  sub.textContent = p.subtitle;
  b.append(badge, svg, name, sub);
  b.onclick = () => choosePreset(p);
  return b;
}

/** Scroll the track (not the page) so a card is in view. */
function revealCard(card) {
  if (!card) return;
  const track = $("#preset-track");
  const left = card.offsetLeft, right = left + card.offsetWidth; // the track is the cards' offset parent
  if (left < track.scrollLeft || right > track.scrollLeft + track.clientWidth) track.scrollLeft = Math.max(0, left - (track.clientWidth - card.offsetWidth) / 2);
}

function syncCarouselNav() {
  const t = $("#preset-track");
  const max = t.scrollWidth - t.clientWidth;
  // a few pixels of slack: scroll snapping can park the strip just off 0 or the end
  $("#car-prev").disabled = t.scrollLeft <= 4;
  $("#car-next").disabled = t.scrollLeft >= max - 4;
}

function choosePreset(p) {
  const s = state.settings;
  if (p.id === s.presetId) return;
  update({ presetId: p.id, lastPresetId: p.id, orientation: p.orientation, order: p.order === "down" ? "vertical" : "horizontal" }, { preview: false });
  $(`#preset-track [data-preset="${p.id}"]`)?.focus({ preventScroll: true });
}

/** Leave the catalog for a Custom grid, remembering the preset to come back to. */
function toCustom() {
  const s = state.settings;
  return { presetId: "custom", presetFilter: "custom", ...(s.presetId !== "custom" ? { lastPresetId: s.presetId } : {}) };
}

function drawSheetPreview() {
  const s = state.settings;
  const g = resolveLayout(s);
  const aspect = deckAspect();
  const included = state.pages.filter((p) => p.include);
  renderPresetCarousel(aspect);
  const svg = $("#sheet-svg");
  svg.setAttribute("viewBox", `-6 -6 ${g.sheet[0] + 12} ${g.sheet[1] + 12}`);
  svg.replaceChildren(...sheetNodes(g, aspect));
  svg.setAttribute("aria-label", `Sheet layout preview: ${g.preset.name}${g.preset.hasNotes ? `, ${g.fill === "blank" ? "blank" : g.fill === "dots" ? "dot grid" : "ruled"} note space` : ""}`);
  const sheets = Math.ceil(included.length / g.per);
  $("#sheet-caption").textContent = `${g.preset.custom ? g.preset.name : `${g.preset.badge} ${g.preset.name}`} · ${included.length} slide${included.length === 1 ? "" : "s"} → ${sheets} sheet${sheets === 1 ? "" : "s"} · ${s.paper === "a4" ? "A4" : "Letter"} ${g.preset.orientation}`;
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
  const p = chosenPreset(s);
  document.querySelectorAll("#preset-filter [data-filter]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.filter === s.presetFilter)));
  document.querySelectorAll("#orient-seg [data-orient]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.orient === p.orientation)));
  $("#custom-opts").hidden = !p.custom;
  // a preset fixes its own reading order; the order choice is for the Custom grid
  $("#order-wrap").hidden = !p.custom || p.slides < 2;
  $("#notes-bar").hidden = !p.hasNotes;
  $("#notes-header-wrap").hidden = !p.hasHeader;
  document.querySelectorAll("#fill-seg [data-fill]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.fill === s.notesFillStyle)));
  $("#notes-header").checked = s.showNotesHeader;
  document.querySelectorAll("#rate-edit [data-rate]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.rate === s.costPerPage)));
  if (document.activeElement !== $("#rate-input")) $("#rate-input").value = s.costPerPage;
  $("#currency").value = s.currency;
}

/** A filter pill: All keeps the chosen preset; a count keeps it if it fits, else picks that count's first preset. */
function chooseFilter(filter) {
  const s = state.settings;
  if (filter === s.presetFilter) return;
  if (filter === "custom") return update(toCustom(), { preview: false });
  const back = s.presetId === "custom" ? s.lastPresetId : s.presetId;
  const list = presetsFor(filter);
  const keep = list.find((p) => p.id === back) || list.find((p) => p.id === s.lastPresetId) || list[0];
  update({ presetFilter: filter, presetId: keep.id, lastPresetId: keep.id, orientation: keep.orientation, order: keep.order === "down" ? "vertical" : "horizontal" }, { preview: false });
}

/** Orientation: the Custom grid just turns; a preset moves to its nearest twin in that orientation (same count, same kind). */
function chooseOrientation(orientation) {
  const s = state.settings;
  const p = chosenPreset(s);
  if (p.custom) return update({ orientation }, { preview: false });
  if (p.orientation === orientation) return;
  const twins = PRINT_PRESETS.filter((q) => q.slides === p.slides && q.orientation === orientation);
  // the closest kind: notes or not, the same number of note zones, then the same box style and reading order
  const score = (q) => (q.hasNotes === p.hasNotes) * 8 + (q.noteZones.length === p.noteZones.length) * 4 + (q.boxStyle === p.boxStyle) * 2 + (q.order === p.order);
  const twin = twins.reduce((best, q) => (!best || score(q) > score(best) ? q : best), null);
  if (twin) choosePreset(twin);
}

function bindCarousel() {
  const track = $("#preset-track");
  const step = () => Math.max(120, track.clientWidth * 0.8);
  $("#car-prev").onclick = () => track.scrollBy({ left: -step(), behavior: "smooth" });
  $("#car-next").onclick = () => track.scrollBy({ left: step(), behavior: "smooth" });
  track.addEventListener("scroll", syncCarouselNav, { passive: true });
  addEventListener("resize", syncCarouselNav);
  // a mouse wheel scrolls the strip sideways while it can still move that way; then the page scrolls on
  track.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.ctrlKey) return;
    const max = track.scrollWidth - track.clientWidth;
    if ((e.deltaY < 0 && track.scrollLeft <= 0) || (e.deltaY > 0 && track.scrollLeft >= max - 1)) return;
    e.preventDefault();
    track.scrollLeft += e.deltaY;
  }, { passive: false });
  // one tab stop for the whole strip; arrow keys, Home and End move the choice like a radio group
  track.addEventListener("keydown", (e) => {
    const cards = [...track.children];
    const i = cards.indexOf(document.activeElement);
    if (i < 0) return;
    const j = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: cards.length - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    const card = cards[Math.max(0, Math.min(cards.length - 1, j))];
    card.click();
    card.focus({ preventScroll: true });
    revealCard(card);
  });
}

function bindLayoutModes() {
  const opts = { preview: false };
  document.querySelectorAll("#preset-filter [data-filter]").forEach((b) => { b.onclick = () => chooseFilter(b.dataset.filter); });
  document.querySelectorAll("#orient-seg [data-orient]").forEach((b) => { b.onclick = () => chooseOrientation(b.dataset.orient); });
  document.querySelectorAll("#fill-seg [data-fill]").forEach((b) => { b.onclick = () => update({ notesFillStyle: b.dataset.fill }, opts); });
  $("#notes-header").onchange = (e) => update({ showNotesHeader: e.target.checked }, opts);
  bindCarousel();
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

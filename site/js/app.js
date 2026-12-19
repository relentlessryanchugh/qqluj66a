import { FilterPool, IMAGE_TYPES, PdfOpenError, exportPdf, openImage, openPdf, renderPage } from "./engine.js?v=770d395ae9";
import { MAX_MASKS, boundsOf, cleanMask, cleanZone, findObjectBox, moveZone, shiftMask, simplifyPath, toPolygon, zoneRegions, zonesOn } from "./zones.js?v=770d395ae9";
import { findShift, greyImage, makeTemplate, sameShape, trackSize } from "./track.js?v=770d395ae9";
import { registerServiceWorker, takeSharedFiles } from "./pwa.js?v=770d395ae9";
import { track } from "./analytics.js?v=770d395ae9";
import { INK_WINDOW, TUNE_DEFAULT, TUNE_RANGE, tuneActive } from "./filters.js?v=770d395ae9";
import { DEFAULT_PRESET, NOTE_FILLS, NUM_CORNERS, NUM_STYLES, PAPER, PRESETS, PRESET_FILTERS, PRINT_PRESETS, chosenPreset, isMobileDevice, marginPt, notePageDecor, paperSavings, placeOnSheet, presetById, presetFor, presetsFor, resolveLayout, DPI_CHOICES, QUALITIES, effectiveDpi, inkWindowFor, snapDpi, sheetDecor, slideNumberDecor, slotDecor } from "./layout.js?v=770d395ae9";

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
// v2 adds the slide number options. A v1 save is read once, checked and copied to v2; v1 itself is left as it was.
const STORE_KEY = "settings.v2";
const V1_KEY = "settings.v1";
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
  dpi: 200, quality: "high", tune: { ...TUNE_DEFAULT }, cutLines: false, pageNumbers: false,
  notesFillStyle: "ruled", showNotesHeader: true, costPerPage: 2, currency: "₹",
  slideNumbers: false, slideNumStart: 1, slideNumPos: "br", slideNumStyle: "pill",
};
const CURRENCIES = ["₹", "$", "€", "£", "Rs"];

const state = {
  sources: [], pages: [], current: 0, nextId: 1,
  settings: loadSettings(), pageEdits: {}, compare: false, logoMode: false,
  // page zones (Protect, Invert, White-out) and logo masks: see zones.js. zoom: 1 = the page fits the stage
  zones: [], masks: [], zoom: 1,
};
let pool = null;
let exportAbort = null;

// ------------------------------------------------------------------ settings
function loadSettings() {
  let saved = {}, migrate = false;
  try {
    const v2 = localStorage.getItem(STORE_KEY);
    if (v2 === null) {
      const v1 = localStorage.getItem(V1_KEY);
      migrate = v1 !== null;
      saved = JSON.parse(v1 || "{}");
    } else saved = JSON.parse(v2);
  } catch (err) {
    console.warn("Saved settings could not be read; using defaults.", err);
  }
  const s = sanitizeSettings(saved);
  if (migrate) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch (err) { console.warn("Settings could not be moved to v2.", err); }
  }
  return s;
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
    // older saves held a 100–300 slider value: it becomes the nearest of 150, 200 and 300
    dpi: typeof s.dpi === "number" && Number.isFinite(s.dpi) ? snapDpi(s.dpi) : undefined,
    quality: oneOf(s.quality, QUALITIES),
    tune: cleanTune(s.tune),
    cutLines: bool(s.cutLines),
    pageNumbers: bool(s.pageNumbers),
    notesFillStyle: oneOf(s.notesFillStyle, NOTE_FILLS),
    showNotesHeader: bool(s.showNotesHeader),
    costPerPage: num(s.costPerPage, 0, 1000),
    currency: oneOf(s.currency, CURRENCIES),
    slideNumbers: bool(s.slideNumbers),
    slideNumStart: int(s.slideNumStart, 0, 9999),
    slideNumPos: oneOf(s.slideNumPos, NUM_CORNERS),
    slideNumStyle: oneOf(s.slideNumStyle, NUM_STYLES),
  };
  // a custom grid is only kept whole: one bad dimension resets it
  if (clean.rows === undefined || clean.cols === undefined) { clean.rows = clean.cols = undefined; if (clean.presetId === "custom") clean.presetId = undefined; }
  const out = { ...DEFAULTS, filters: [...DEFAULTS.filters], tune: { ...DEFAULTS.tune } };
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
/** Fine-tune values, each a whole number within its range; anything else is 0. */
function cleanTune(t) {
  if (!t || typeof t !== "object" || Array.isArray(t)) return undefined;
  const out = {};
  for (const [k, [lo, hi]] of Object.entries(TUNE_RANGE)) out[k] = Number.isInteger(t[k]) && t[k] >= lo && t[k] <= hi ? t[k] : 0;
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
  const pagesBefore = state.pages.length;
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
  // counts only: never names or contents
  track("upload", { files: files.length, pdfs: files.filter(isPdf).length, images: files.filter((f) => !isPdf(f)).length, pages: state.pages.length - pagesBefore, failed: failures.length });
  if (failures.length) track("error", { stage: "open", count: failures.length });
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
  state.zones = state.zones.filter((z) => !gone.has(z.page));
  state.masks = state.masks.map((m) => (gone.has(m.ref) ? { ...m, ref: null } : m)); // a mask whose page went stays in its spot
  state.pages = state.pages.filter((p) => p.source !== src);
  if (src.doc) src.doc.loadingTask.destroy().catch((err) => console.error(`Closing ${src.name} failed`, err));
  if (!state.pages.some((p) => !p.blank)) { location.reload(); return; } // only note pages left: start again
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
    const masks = svgEl("svg", { class: "thumb-masks", viewBox: "0 0 1 1", preserveAspectRatio: "none", "aria-hidden": "true" });
    const miss = document.createElement("span");
    miss.className = "miss-tag";
    miss.textContent = "Mask missed";
    li.append(canvas, masks, num, box, miss);
    if (p.blank) {
      li.classList.add("note");
      box.setAttribute("aria-label", `Include note page ${i + 1}`);
      const tag = document.createElement("span");
      tag.className = "note-tag";
      tag.textContent = "Notes";
      const del = document.createElement("button");
      del.type = "button";
      del.className = "note-del";
      del.textContent = "×";
      del.title = "Remove this note page";
      del.setAttribute("aria-label", `Remove note page ${i + 1}`);
      del.onclick = (ev) => { ev.stopPropagation(); removeNotePage(p.key); };
      li.append(tag, del);
    }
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
  drawAllThumbMasks();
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

// ------------------------------------------------------------------ note pages
// A note page is a blank page added after a slide. It takes a slide's place on the sheet (the size of the slide it
// follows) and prints with the sheet's note style: blank, ruled lines or a dot grid. Pages are only kept for this
// session, like zones; the export draws them as vectors (engine.js).
let noteSeq = 1;
let noteKey = "";
/** The slide nearest to page i (itself, else the closest before, else after), for things only a slide can show. */
function nearestSlide(i) {
  for (let k = i; k >= 0; k--) if (state.pages[k] && !state.pages[k].blank) return state.pages[k];
  return state.pages.slice(i + 1).find((p) => !p.blank) || null;
}

/** Draw a note page onto a canvas as it will print: its slot's frame and lines, at the scale of the current layout. */
function drawNotePage(ctx, w, h, size) {
  const g = resolveLayout(state.settings);
  const pl = placeOnSheet(0, size[0], size[1], g);
  const k = w / pl.width;
  const H = pl.height;
  ctx.save();
  for (const d of notePageDecor({ x: 0, y: 0, width: pl.width, height: H }, g)) {
    ctx.strokeStyle = `rgb(${Math.round(d.g * 255)} ${Math.round(d.g * 255)} ${Math.round(d.g * 255)})`;
    if (d.t === "rect") {
      ctx.lineWidth = Math.max(1, d.lw * k * 1.5);
      const i = ctx.lineWidth / 2;
      ctx.beginPath();
      ctx.roundRect(i, i, w - 2 * i, h - 2 * i, d.r * k);
      ctx.stroke();
    } else if (d.t === "line") {
      ctx.lineWidth = Math.max(1, d.w * k * (d.cap ? 1.4 : 1));
      ctx.lineCap = d.cap || "butt";
      ctx.setLineDash(d.dash ? d.dash.map((v) => v * k) : []);
      ctx.beginPath();
      ctx.moveTo(d.x1 * k, (H - d.y1) * k);
      ctx.lineTo(d.x2 * k, (H - d.y2) * k);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** What a note page's drawing depends on: when it changes, the note thumbnails and preview are drawn again. */
function notePageKey() {
  const s = state.settings;
  return [s.notesFillStyle, chosenPreset(s).id, s.rows, s.cols, s.paper, s.margin, s.orientation].join("|");
}
function redrawNotePages() {
  const key = notePageKey();
  if (key === noteKey) return;
  noteKey = key;
  for (const p of state.pages) {
    if (!p.blank) continue;
    const canvas = thumbCanvases.get(p.key);
    if (canvas?.dataset.done) renderPage(p.source, 0, { width: 220, canvas });
    if (baseCache.key === p.key) baseCache.key = null;
  }
  if (curPage()?.blank) schedulePreview();
}

/** Add a note page after the selected page, and select it. */
function insertNotePage() {
  const after = curPage();
  if (!after) return;
  const id = `n${noteSeq++}`;
  const size = [...after.size];
  const page = { source: { id, kind: "blank", name: "Note page", pageCount: 1, pageSizes: [size] }, index: 0, size, include: true, key: `${id}:0`, blank: true };
  page.source.draw = (ctx, w, h) => drawNotePage(ctx, w, h, size);
  state.pages.splice(state.current + 1, 0, page);
  renderThumbs();
  drawSheetPreview();
  selectPage(state.current + 1);
}

function removeNotePage(key) {
  const i = state.pages.findIndex((p) => p.key === key);
  if (i < 0 || !state.pages[i].blank) return;
  const canvas = thumbCanvases.get(key);
  if (canvas) canvas.width = canvas.height = 0;
  thumbCanvases.delete(key);
  if (baseCache.key === key) Object.assign(baseCache, { key: null, width: 0, img: null, boxes: null });
  state.pages.splice(i, 1);
  const cur = state.current > i ? state.current - 1 : Math.min(state.current, state.pages.length - 1);
  renderThumbs();
  drawSheetPreview();
  selectPage(cur);
  document.querySelector(".thumb.current input")?.focus({ preventScroll: true });
}

/** Editing, masks and Compare are for slides: off on a note page. */
function syncNoteTools() {
  const note = !!curPage()?.blank;
  if (note && editor.open) openEditor(false);
  if (note && state.logoMode) setLogoMode(false);
  for (const id of ["#edit-btn", "#logo-btn", "#compare-btn"]) {
    const b = $(id);
    b.dataset.title ??= b.title;
    b.disabled = note;
    b.title = note ? "Not for note pages" : b.dataset.title;
  }
}

// ------------------------------------------------------------------ preview
function pageEdit(page) {
  const e = state.pageEdits[page.key];
  return e && ((e.invertMode && e.invertMode !== "auto") || e.brightnessOffset || e.contrastOffset || e.deepenInk || e.skipLogoRemoval || e.skipAutoPreserve) ? e : null;
}

/** Style filters plus invert, as the pipeline expects them. */
function withInvert(filters, s = state.settings) {
  return s.invert === "off" ? filters.filter((f) => f !== "invert") : FILTER_ORDER.filter((f) => f === "invert" || filters.includes(f));
}

function filterMessage(page, filters, renderWidth, imageBoxes = null) {
  const s = state.settings;
  return {
    tune: tuneActive(s.tune) ? s.tune : undefined,
    filters: withInvert(filters),
    imageBoxes,
    invertAll: s.invert === "all",
    preserveImages: s.preserve,
    inkWeight: s.ink,
    windowSize: inkWindowFor(INK_WINDOW[s.ink] || 34, renderWidth, page.size[0]), // as in export, at any DPI
    masks: masksFor(page),
    finalTouch: touchFor(page, withInvert(filters)),
  };
}

/** The page's own edits plus its zones (Protect zones only when a style changes pixels). */
function touchFor(page, filters) {
  const edit = pageEdit(page);
  const regions = zoneRegions(state.zones, page.key, filters.length > 0 && edit?.invertMode !== "keep-original");
  return regions.length ? { ...(edit || {}), regions } : edit || undefined;
}

function needsWork(msg) {
  return msg.filters.length || msg.masks.length || msg.finalTouch || msg.tune;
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
  syncSaveAgain();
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
    // zoomed in, the page is rendered bigger so small text stays sharp
    const width = Math.max(480, Math.min(state.zoom > 1 ? 2800 : 1800, Math.round((wrap.clientWidth - 40) * (window.devicePixelRatio || 1) * state.zoom)));
    const base = await baseImage(page, width);
    if (ctl.signal.aborted) return;
    const t0 = performance.now();
    // a note page prints as drawn: no style, mask or zone touches it
    const msg = page.blank ? null : filterMessage(page, state.settings.filters, base.width, baseCache.key === page.key ? baseCache.boxes : null);
    const img = msg && needsWork(msg) ? await pool.run(base, msg, { signal: ctl.signal, urgent: true }) : base;
    if (ctl.signal.aborted) return;
    if (img.maskShifts && msg && storeShifts(page.key, msg.masks, img.maskShifts)) { positionLogoBox(); drawThumbMasks(page); syncLogoBar(); }
    $("#preview").dataset.filterMs = String(Math.round(performance.now() - t0)); // wait + filter, as the user sees it
    $("#preview").dataset.workMs = String(Math.round(img.filterMs ?? 0)); // the filter alone
    Object.assign(shownCache, { key: page.key, width, img });
    paintPreview(state.compare ? base : img);
  } catch (err) {
    if (err?.name !== "AbortError") console.error(err);
  } finally {
    if (!ctl.signal.aborted) $("#preview-busy").hidden = true;
  }
}

function paintPreview(img) {
  const canvas = $("#preview");
  const resized = canvas.width !== img.width || canvas.height !== img.height;
  if (resized) { canvas.width = img.width; canvas.height = img.height; }
  canvas.getContext("2d").putImageData(img, 0, 0);
  if (resized) fitPreview();
}

/** Scale the preview canvas (CSS size) to fit the stage without cropping, times the zoom. */
function fitPreview() {
  const canvas = $("#preview");
  const wrap = $("#canvas-wrap");
  if (!canvas.width) return;
  const availW = wrap.clientWidth - 40, availH = wrap.clientHeight - 40;
  const k = Math.min(availW / canvas.width, availH > 120 ? availH / canvas.height : Infinity) * state.zoom;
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
  editor.selected = null;
  editor.hint = "";
  syncNoteTools();
  syncEditor();
  syncLogoBar();
  positionLogoBox();
  schedulePreview();
  refreshPresetThumbs();
}

function updatePageLabel() {
  const p = state.pages[state.current];
  $("#page-label").textContent = p ? `${p.blank ? "Note page" : "Page"} ${state.current + 1} of ${state.pages.length}` : "";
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
  const page = nearestSlide(state.current);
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
  $("#slide-numbers").checked = s.slideNumbers;
  $("#num-opts").hidden = !s.slideNumbers;
  if (document.activeElement !== $("#num-start")) $("#num-start").value = s.slideNumStart;
  $("#num-pos").value = s.slideNumPos;
  document.querySelectorAll("#num-style [data-numstyle]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.numstyle === s.slideNumStyle)));
  syncLayoutMode();
  syncSetups();
  syncQuality();
}

const TUNE_KEYS = Object.keys(TUNE_RANGE);
const signed = (v) => (v > 0 ? `+${v}` : String(v));
function syncQuality() {
  const s = state.settings;
  document.querySelectorAll("#dpi-seg [data-dpi]").forEach((b) => b.setAttribute("aria-checked", String(Number(b.dataset.dpi) === s.dpi)));
  // Black & White pages are saved as lossless PNG, so the JPEG quality choice does nothing there
  const lossless = s.filters.includes("threshold");
  document.querySelectorAll("#quality-seg [data-quality]").forEach((b) => { b.setAttribute("aria-checked", String(b.dataset.quality === s.quality)); b.disabled = lossless; });
  $("#quality-seg").classList.toggle("disabled", lossless);
  const built = Math.round(effectiveDpi(s.dpi, state.pages.length, isMobileDevice()));
  $("#dpi-note").textContent = [
    "Dots per inch on the printed sheet. Higher is crisper, with a bigger file.",
    lossless ? "Black & White is saved without loss, so Images has no effect." : "",
    built < s.dpi ? `This ${isMobileDevice() ? "device" : "document"} is built at ${built} DPI to stay within memory.` : "",
  ].filter(Boolean).join(" ");
  for (const k of TUNE_KEYS) {
    const input = $(`#tune-${k}`);
    if (Number(input.value) !== s.tune[k]) input.value = s.tune[k];
    $(`#tune-${k}-out`).textContent = k === "sharpen" ? String(s.tune[k]) : signed(s.tune[k]);
  }
  const on = tuneActive(s.tune);
  $("#tune-on").hidden = !on;
  $("#tune-reset").disabled = !on;
}

function bindControls() {
  renderPresetCards();
  bindSetups();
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
  $("#slide-numbers").onchange = (e) => update({ slideNumbers: e.target.checked }, { preview: false });
  $("#num-start").oninput = (e) => {
    const v = Number(e.target.value);
    e.target.setCustomValidity(Number.isInteger(v) && v >= 0 && v <= 9999 ? "" : "Use a whole number from 0 to 9999.");
    if (e.target.value !== "" && !e.target.validationMessage) update({ slideNumStart: v }, { preview: false });
  };
  $("#num-start").onchange = (e) => { if (e.target.validationMessage) e.target.reportValidity(); };
  $("#num-pos").onchange = (e) => update({ slideNumPos: NUM_CORNERS.includes(e.target.value) ? e.target.value : "br" }, { preview: false });
  document.querySelectorAll("#num-style [data-numstyle]").forEach((b) => { b.onclick = () => update({ slideNumStyle: b.dataset.numstyle }, { preview: false }); });
  $("#add-note").onclick = insertNotePage;
  document.querySelectorAll("#dpi-seg [data-dpi]").forEach((b) => { b.onclick = () => update({ dpi: snapDpi(b.dataset.dpi) }, { preview: false }); });
  document.querySelectorAll("#quality-seg [data-quality]").forEach((b) => { b.onclick = () => update({ quality: b.dataset.quality }, { preview: false }); });
  for (const k of TUNE_KEYS) $(`#tune-${k}`).oninput = (e) => update({ tune: { ...state.settings.tune, [k]: Math.round(Number(e.target.value)) || 0 } });
  $("#tune-reset").onclick = () => { update({ tune: { ...TUNE_DEFAULT } }); $("#tune-brightness").focus(); };

  $("#prev-page").onclick = () => selectPage(state.current - 1);
  $("#next-page").onclick = () => selectPage(state.current + 1);
  $("#select-all").onclick = () => { state.pages.forEach((p) => { p.include = true; }); renderThumbs(); drawSheetPreview(); };
  $("#select-none").onclick = () => { state.pages.forEach((p) => { p.include = false; }); renderThumbs(); drawSheetPreview(); };
  $("#range-input").onchange = (e) => applyRange(e.target.value);
  $("#range-input").oninput = (e) => e.target.setCustomValidity("");

  bindCompare();
  bindZoom();
  bindEditor();
  bindEditorKeys();
  bindAreaTools();
  bindLayoutModes();

  $("#export-btn").onclick = doExport;
  $("#share-btn").onclick = shareSaved;
  $("#save-again").onclick = saveAgain;
  $("#start-over").onclick = startOver;
  $("#cancel-btn").onclick = () => exportAbort?.abort();

  window.addEventListener("keydown", (e) => {
    if ($("#workspace").hidden || e.target.closest("input, select, textarea")) return;
    if (e.key === "ArrowRight") selectPage(state.current + 1);
    if (e.key === "ArrowLeft") selectPage(state.current - 1);
  });
  let resizeTimer = 0;
  window.addEventListener("resize", () => { fitPreview(); clearTimeout(resizeTimer); resizeTimer = setTimeout(schedulePreview, 200); });
}

// ------------------------------------------------------------------ undo / redo (page edits, zones, logo masks)
const history = { past: [], future: [] };
const snap = () => JSON.stringify({ pageEdits: state.pageEdits, zones: state.zones, masks: state.masks });
/** Remember the state before a change, so Undo can bring it back. */
function checkpoint() {
  history.past.push(snap());
  if (history.past.length > 200) history.past.shift();
  history.future.length = 0;
  syncUndo();
}
function travel(from, to) {
  if (!from.length) return;
  to.push(snap());
  const s = JSON.parse(from.pop());
  state.pageEdits = s.pageEdits || {};
  state.zones = (s.zones || []).map(cleanZone).filter(Boolean);
  state.masks = (s.masks || []).map(cleanMask).filter(Boolean);
  if (![...state.zones, ...state.masks].some((z) => z.id === editor.selected)) editor.selected = null;
  syncUndo();
  editsChanged();
}
const undo = () => travel(history.past, history.future);
const redo = () => travel(history.future, history.past);
function syncUndo() {
  $("#undo-btn").disabled = $("#area-undo").disabled = !history.past.length;
  $("#redo-btn").disabled = !history.future.length;
}

// ------------------------------------------------------------------ page editor (Final Touch)
const TONES = ["auto", "skip-invert", "force-invert", "keep-original"];
const ZONE_TOOLS = ["select", "auto", "protect", "invert", "whiteout"];
const ZONE_NAME = { protect: "Protect", invert: "Invert", whiteout: "White-out", logo: "Mask" };
const ZONE_HINTS = {
  select: "Click a zone to select it. Drag it to move, drag a handle to resize, or use the arrow keys.",
  auto: "Click a photo or diagram to protect it.",
  protect: "Drag over an area to keep it exactly as on the slide.",
  invert: "Drag over an area to flip only that part, like a dark snippet on a white page.",
  whiteout: "Drag over a stray mark or header to erase it on this page.",
};
const editor = { open: false, tool: "auto", shape: "rectangle", selected: null, drag: null, draft: null, hint: "" };
let zoneSeq = 1;
const curPage = () => state.pages[state.current];
const newZoneId = () => `z${zoneSeq++}`;

/** Change this page's own settings (tone, sliders, toggles); an empty edit is dropped. */
function setPageEdit(patch) {
  const page = curPage();
  if (!page) return;
  state.pageEdits[page.key] = { ...(state.pageEdits[page.key] || {}), ...patch };
  if (!pageEdit(page)) delete state.pageEdits[page.key];
  editsChanged();
}

let presetThumbTimer = 0;
/** Something a page shows changed: redraw the overlay, controls, thumbnail badges and preview. */
function editsChanged() {
  syncEditor();
  syncLogoBar();
  positionLogoBox();
  markEditedThumbs();
  drawAllThumbMasks();
  scheduleTracking();
  schedulePreview();
  clearTimeout(presetThumbTimer);
  presetThumbTimer = setTimeout(refreshPresetThumbs, 300);
}

function openEditor(on) {
  if (on && state.logoMode) setLogoMode(false);
  editor.open = on;
  editor.selected = null;
  $("#editor").hidden = !on;
  $("#edit-btn").setAttribute("aria-pressed", String(on));
  syncEditor();
  positionLogoBox();
  fitPreview(); // the editor takes room from the stage
}

function syncEditor() {
  const page = curPage();
  if (!page) return;
  const e = state.pageEdits[page.key] || {};
  const tone = e.invertMode || "auto";
  document.querySelectorAll("#tone-seg [data-tone]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.tone === tone)));
  $("#pe-deepen").checked = !!e.deepenInk;
  $("#pe-skip-logo").checked = !!e.skipLogoRemoval;
  $("#pe-skip-auto").checked = !!e.skipAutoPreserve;
  $("#pe-bright").value = e.brightnessOffset || 0;
  $("#pe-contrast").value = e.contrastOffset || 0;
  $("#pe-bright-out").textContent = String(e.brightnessOffset || 0);
  $("#pe-contrast-out").textContent = String(e.contrastOffset || 0);
  document.querySelectorAll("#zone-tool [data-tool]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.tool === editor.tool)));
  document.querySelectorAll("#zone-shape [data-shape]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.shape === editor.shape)));
  const draws = ["protect", "invert", "whiteout"].includes(editor.tool);
  $("#zone-shape").hidden = !draws;
  $("#zone-all-wrap").hidden = editor.tool !== "protect" && editor.tool !== "auto";
  $("#zone-hint").textContent = editor.hint || ZONE_HINTS[editor.tool];
  $("#canvas-wrap").classList.toggle("drawing", state.logoMode || (editor.open && editor.tool !== "select"));
  if (state.logoMode) return; // the zone controls below are hidden
  // this page's zones as a list, so they can be reached and changed from the keyboard too
  const zones = zonesOn(state.zones, page.key);
  const count = {};
  $("#zone-list").replaceChildren(...zones.map((z) => {
    count[z.kind] = (count[z.kind] || 0) + 1;
    const b = document.createElement("button");
    b.type = "button";
    b.className = `zone-chip zone-${z.kind}`;
    b.dataset.zone = z.id;
    b.textContent = `${ZONE_NAME[z.kind]} ${count[z.kind]}${z.page ? "" : " · all pages"}`;
    b.setAttribute("aria-pressed", String(z.id === editor.selected));
    b.onclick = () => selectZone(z.id === editor.selected ? null : z.id);
    return b;
  }));
  const sel = state.zones.find((z) => z.id === editor.selected);
  $("#zone-dup").disabled = $("#zone-del").disabled = !sel;
  $("#zone-poly").disabled = !sel || sel.shape === "polygon";
  const edited = !!pageEdit(page) || state.zones.some((z) => z.page === page.key);
  $("#pe-reset").disabled = !edited;
}

/** Select a zone (editor open) or a logo mask (Remove logo open), or nothing. */
function selectZone(id) {
  editor.selected = id;
  syncEditor();
  syncLogoBar();
  positionLogoBox();
  if (id) $(`${state.logoMode ? "#mask-list" : "#zone-list"} [data-zone="${id}"]`)?.focus({ preventScroll: true });
}

// zones (editor) and logo masks (Remove logo) share the overlay, the pointer and the keys
const layerOn = () => editor.open || state.logoMode;
/** What the overlay shows on a page: its zones, or every logo mask where it lands on that page. */
const shownItems = (key) => (state.logoMode ? state.masks.map((m) => shownMask(m, key)) : zonesOn(state.zones, key));
const itemById = (id) => (curPage() ? shownItems(curPage().key).find((z) => z.id === id) : null);
/** Put back a changed zone or mask. A mask moved or reshaped here is now anchored on this page. */
function putItem(z) {
  if (!state.logoMode) { setZone(z); return; }
  const m = cleanMask({ ...z, ref: curPage().key });
  if (m) state.masks = state.masks.map((x) => (x.id === m.id ? m : x));
}

function setZone(z) {
  state.zones = state.zones.map((x) => (x.id === z.id ? z : x));
}

function addZone(z) {
  const clean = cleanZone(z);
  if (!clean) return null;
  checkpoint();
  state.zones = [...state.zones, clean];
  editor.selected = clean.id;
  editsChanged();
  return clean;
}

function deleteZone(id = editor.selected) {
  if (!id) return;
  checkpoint();
  state.zones = state.zones.filter((z) => z.id !== id);
  state.masks = state.masks.filter((z) => z.id !== id);
  editor.selected = null;
  editsChanged();
}

function duplicateZone() {
  const z = state.zones.find((x) => x.id === editor.selected);
  if (!z) return;
  const off = Math.min(0.02, 1 - z.x - z.width, 1 - z.y - z.height);
  addZone({ ...moveZone(z, off, off), id: newZoneId() });
}

let nudgeAt = 0;
function nudgeZone(dx, dy) {
  const z = itemById(editor.selected);
  if (!z) return;
  if (performance.now() - nudgeAt > 700) checkpoint(); // a run of key presses is one Undo step
  nudgeAt = performance.now();
  putItem(moveZone(z, dx, dy));
  editsChanged();
}

function resetPage() {
  const page = curPage();
  if (!page || (!state.pageEdits[page.key] && !state.zones.some((z) => z.page === page.key))) return;
  checkpoint();
  delete state.pageEdits[page.key];
  state.zones = state.zones.filter((z) => z.page !== page.key);
  editor.selected = null;
  editsChanged();
}

/** Click to protect: find the picture or diagram under (fx, fy) on the page as rendered for the preview. */
function protectAt(fx, fy) {
  const page = curPage();
  if (baseCache.key !== page.key || !baseCache.img) { editor.hint = "One moment: the page is still loading."; syncEditor(); return; }
  const box = findObjectBox(baseCache.img, fx, fy, baseCache.boxes || []);
  if (!box) {
    editor.hint = "Nothing stands out there. Pick Protect and drag a box over it instead.";
    syncEditor();
    return;
  }
  editor.hint = "Protected. Drag the corners to adjust, or make it a free shape.";
  addZone({ id: newZoneId(), kind: "protect", shape: "rectangle", x: box.x, y: box.y, width: box.width, height: box.height, page: $("#zone-all").checked ? null : page.key });
}

// ------------------------------------------------------------------ overlay: zones and logo masks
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

function zoneShape(z) {
  return shapeEl(z, { class: `zone zone-${z.kind}${z.id === editor.selected ? " sel" : ""}`, "data-zone": z.id, "vector-effect": "non-scaling-stroke" });
}

/** A zone or mask as an SVG shape in a 0–1 viewBox. */
function shapeEl(z, attrs) {
  if (z.shape === "polygon") return svgEl("polygon", { ...attrs, points: z.points.map((p) => `${p.x},${p.y}`).join(" ") });
  if (z.shape === "ellipse") return svgEl("ellipse", { ...attrs, cx: z.x + z.width / 2, cy: z.y + z.height / 2, rx: z.width / 2, ry: z.height / 2 });
  return svgEl("rect", { ...attrs, x: z.x, y: z.y, width: z.width, height: z.height });
}

function handle(name, x, y, label) {
  const h = document.createElement("span");
  h.className = "zone-handle";
  h.dataset.handle = name;
  h.title = label;
  h.style.left = `${x * 100}%`;
  h.style.top = `${y * 100}%`;
  return h;
}

/** Draw this page's zones (while the editor is open) or the logo masks where they land on it (while Remove logo is open). */
function positionLogoBox() {
  const layer = $("#zone-layer");
  const page = curPage();
  layer.hidden = !layerOn() || !page || state.compare || !$("#preview").width;
  if (layer.hidden) { layer.replaceChildren(); return; }
  Object.assign(layer.style, boxStyle({ x: 0, y: 0, width: 1, height: 1 }));
  const zones = [...shownItems(page.key), ...(editor.draft ? [editor.draft] : [])];
  const svg = svgEl("svg", { class: "zone-svg", viewBox: "0 0 1 1", preserveAspectRatio: "none", "aria-hidden": "true" });
  svg.append(...zones.map(zoneShape));
  const nodes = [svg];
  const count = {};
  for (const z of zones) {
    count[z.kind] = (count[z.kind] || 0) + 1;
    const tag = document.createElement("span");
    tag.className = `area-badge zone-tag zone-${z.kind}`;
    tag.textContent = z === editor.draft ? ZONE_NAME[z.kind]
      : z.kind === "logo" ? `Mask ${count.logo}${missedOn(page.key, z.id) ? " · not found here" : ""}`
      : `${ZONE_NAME[z.kind]} ${count[z.kind]}${z.page ? "" : " · all pages"}`;
    tag.style.left = `${z.x * 100}%`;
    tag.style.top = `${z.y * 100}%`;
    nodes.push(tag);
  }
  const sel = zones.find((z) => z.id === editor.selected);
  if (sel && sel.shape === "polygon") sel.points.forEach((p, i) => nodes.push(handle(`v${i}`, p.x, p.y, "Drag to move this point")));
  else if (sel) {
    const { x, y, width: w, height: h } = sel;
    nodes.push(handle("nw", x, y, "Drag to resize"), handle("ne", x + w, y, "Drag to resize"), handle("sw", x, y + h, "Drag to resize"), handle("se", x + w, y + h, "Drag to resize"));
  }
  layer.replaceChildren(...nodes);
}

/** Thumbnails of pages with their own edits or zones get an "Edited" badge. */
function markEditedThumbs() {
  for (const li of document.querySelectorAll(".thumb")) {
    const p = state.pages.find((x) => x.key === li.dataset.key);
    const edited = !!p && (!!pageEdit(p) || state.zones.some((z) => z.page === p.key));
    li.classList.toggle("edited", edited);
    labelThumb(li);
  }
}

/** A thumbnail's page number, read out with what is special about the page. */
function labelThumb(li) {
  const num = li.querySelector(".num");
  num?.setAttribute("aria-label", `Page ${num.textContent}${li.classList.contains("edited") ? ", edited" : ""}${li.classList.contains("mask-miss") ? ", a logo mask was not found" : ""}`);
}

// ------------------------------------------------------------------ pointer: draw, select, move, resize, pan
/** Keep getting a pointer's moves while it is down; a pointer that has already gone (or a synthetic event) is ignored. */
function setCapture(el, ev) {
  try { el.setPointerCapture(ev.pointerId); } catch { /* no active pointer with that id */ }
}
function framePoint(ev) {
  const r = $("#preview").getBoundingClientRect();
  return { x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) };
}
const rectFrom = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) });
const zoomed = () => { const w = $("#canvas-wrap"); return w.scrollWidth > w.clientWidth + 1 || w.scrollHeight > w.clientHeight + 1; };

function bindStagePointer() {
  const wrap = $("#canvas-wrap");
  wrap.addEventListener("pointerdown", (ev) => {
    if (!curPage() || (ev.pointerType === "mouse" && ev.button !== 0 && ev.button !== 1)) return;
    const f = framePoint(ev);
    const onHandle = ev.target.closest?.("[data-handle]");
    const onZone = ev.target.closest?.("[data-zone]");
    let drag = null;
    const full = state.logoMode && state.masks.length >= MAX_MASKS;
    if (ev.button === 1 || (!layerOn() && zoomed())) drag = { kind: "pan" };
    else if (!layerOn()) return;
    else if (onHandle) drag = { kind: "resize", handle: onHandle.dataset.handle, zone: itemById(editor.selected) };
    else if (onZone && onZone.dataset.zone !== editor.draft?.id) {
      selectZone(onZone.dataset.zone);
      drag = { kind: "move", zone: itemById(onZone.dataset.zone) };
    } else if ((!state.logoMode && editor.tool === "select") || full) {
      if (editor.selected) selectZone(null);
      if (full) { editor.hint = `${MAX_MASKS} masks is the most there can be. Delete one to draw another.`; syncLogoBar(); }
      if (!zoomed()) return;
      drag = { kind: "pan" };
    } else if (!state.logoMode && editor.tool === "auto") drag = { kind: "click" };
    else {
      if (editor.selected) selectZone(null);
      const page = curPage();
      const shape = state.logoMode ? $("#logo-shape").value : editor.shape;
      drag = { kind: shape === "polygon" ? "lasso" : "draw", points: [f] };
      editor.draft = { id: newZoneId(), kind: state.logoMode ? "logo" : editor.tool, shape, x: f.x, y: f.y, width: 0, height: 0, points: shape === "polygon" ? [f] : undefined, page: state.logoMode || (editor.tool === "protect" && $("#zone-all").checked) ? null : page.key };
    }
    if (!drag || (drag.kind !== "pan" && drag.kind !== "click" && drag.kind !== "draw" && drag.kind !== "lasso" && !drag.zone)) return;
    Object.assign(drag, { id: ev.pointerId, start: f, cx: ev.clientX, cy: ev.clientY, sl: wrap.scrollLeft, st: wrap.scrollTop, changed: false });
    editor.drag = drag;
    setCapture(wrap, ev);
    if (drag.kind === "pan") wrap.classList.add("panning");
    ev.preventDefault();
  });

  wrap.addEventListener("pointermove", (ev) => {
    const d = editor.drag;
    if (!d || ev.pointerId !== d.id) return;
    const f = framePoint(ev);
    if (d.kind === "pan") { wrap.scrollLeft = d.sl - (ev.clientX - d.cx); wrap.scrollTop = d.st - (ev.clientY - d.cy); return; }
    if (d.kind === "click") return;
    if (d.kind === "draw") { Object.assign(editor.draft, rectFrom(d.start, f)); positionLogoBox(); return; }
    if (d.kind === "lasso") {
      const last = d.points[d.points.length - 1];
      if (Math.hypot(f.x - last.x, f.y - last.y) < 0.003) return;
      d.points.push(f);
      editor.draft = { ...editor.draft, points: d.points.slice(), ...boundsOf(d.points) };
      positionLogoBox();
      return;
    }
    if (!d.changed) { checkpoint(); d.changed = true; } // the first real change of a move or resize is one Undo step
    let z = d.zone;
    if (d.kind === "move") z = moveZone(d.zone, f.x - d.start.x, f.y - d.start.y);
    else if (d.handle.startsWith("v")) {
      const points = d.zone.points.map((p, i) => (`v${i}` === d.handle ? f : p));
      z = { ...d.zone, points, ...boundsOf(points) };
    } else {
      const { x, y, width: w, height: h } = d.zone;
      const fixed = { x: d.handle.includes("w") ? x + w : x, y: d.handle.includes("n") ? y + h : y };
      z = { ...d.zone, ...rectFrom(fixed, f) };
      if (z.shape === "polygon") z = d.zone; // polygons resize by their points
    }
    putItem(z);
    positionLogoBox();
    schedulePreview();
  });

  const end = (ev, cancelled) => {
    const d = editor.drag;
    if (!d || ev.pointerId !== d.id) return;
    editor.drag = null;
    wrap.classList.remove("panning");
    if (cancelled) { editor.draft = null; positionLogoBox(); return; }
    const f = framePoint(ev);
    if (d.kind === "click" && Math.hypot(ev.clientX - d.cx, ev.clientY - d.cy) < 6) protectAt(f.x, f.y);
    else if (d.kind === "draw" || d.kind === "lasso") {
      const draft = editor.draft;
      editor.draft = null;
      if (d.kind === "lasso" && d.points.length >= 3) Object.assign(draft, { points: simplifyPath(d.points), ...boundsOf(simplifyPath(d.points)) });
      if (draft.width >= 0.008 && draft.height >= 0.008) { editor.hint = ""; draft.kind === "logo" ? addMask(draft) : addZone(draft); }
      else positionLogoBox();
    } else if (d.changed) editsChanged();
  };
  wrap.addEventListener("pointerup", (ev) => end(ev, false));
  wrap.addEventListener("pointercancel", (ev) => end(ev, true));
  wrap.addEventListener("wheel", (ev) => {
    if (!ev.ctrlKey) return;
    ev.preventDefault();
    stepZoom(ev.deltaY < 0 ? 1 : -1);
  }, { passive: false });
}

// ------------------------------------------------------------------ Remove logo: up to 8 masks that follow small shifts
const LOGO_HINT = "Drag over a logo or watermark on the preview. It is cleared on every page, and each mask follows its logo if it shifts a little.";
function setLogoMode(on) {
  if (on && editor.open) openEditor(false);
  state.logoMode = on;
  editor.selected = null;
  editor.hint = "";
  $("#logo-btn").setAttribute("aria-pressed", String(on));
  $("#logo-bar").hidden = !on;
  $("#canvas-wrap").classList.toggle("drawing", on);
  if (on) setCompare(false);
  syncLogoBar();
  positionLogoBox();
  fitPreview();
}

function addMask(draft) {
  if (state.masks.length >= MAX_MASKS) return null;
  const m = cleanMask({ ...draft, ref: curPage().key, track: true });
  if (!m) return null;
  checkpoint();
  state.masks = [...state.masks, m];
  editor.selected = m.id;
  editsChanged();
  return m;
}

/** Change one mask without moving its anchor (the Follow toggle). */
function patchMask(id, patch) {
  checkpoint();
  state.masks = state.masks.map((m) => (m.id === id ? { ...m, ...patch } : m));
  editsChanged();
}

/** The pages a mask is applied to: every page but those set to Original or to skip the logo masks. */
function masked(page) {
  if (page.blank) return false;
  const e = state.pageEdits[page.key];
  return !(e?.skipLogoRemoval || e?.invertMode === "keep-original");
}

/** Whether mask `id` was searched for on page `key` and not found. */
function missedOn(key, id) {
  const m = state.masks.find((x) => x.id === id);
  const s = m && knownShift(key, m);
  return !!s && !s.found && !s.na;
}

function maskStatus(m) {
  if (!m.track) return "Same spot on every page";
  if (!m.ref || !pageByKey(m.ref)) return "Move it once to follow again";
  const t = tplCache.get(maskKey(m));
  if (t === null) return "Nothing inside to follow: same spot";
  const pages = state.pages.filter(masked);
  let found = 0, searched = 0, waiting = 0;
  for (const p of pages) {
    const sh = knownShift(p.key, m);
    if (!sh) waiting++;
    else if (!sh.na) { searched++; if (sh.found) found++; }
  }
  if (waiting) return `Looking… ${pages.length - waiting} of ${pages.length} pages`;
  return found === searched ? `Found on all ${searched} page${searched === 1 ? "" : "s"}` : `Found on ${found} of ${searched} pages`;
}

function syncLogoBar() {
  if (!state.logoMode) return;
  $("#mask-list").replaceChildren(...state.masks.map((m, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "zone-chip zone-logo";
    b.dataset.zone = m.id;
    b.textContent = `Mask ${i + 1}`;
    b.setAttribute("aria-pressed", String(m.id === editor.selected));
    b.onclick = () => selectZone(m.id === editor.selected ? null : m.id);
    return b;
  }));
  const sel = state.masks.find((m) => m.id === editor.selected);
  $("#mask-sel").classList.toggle("off", !sel); // hidden but keeping its room (no jump while drawing)
  if (sel) {
    $("#mask-track").checked = sel.track;
    $("#mask-poly").disabled = sel.shape === "polygon";
    $("#mask-status").textContent = maskStatus(sel);
    $("#mask-status").title = sel.track ? "Where it is not found, the mask stays where you drew it. Next miss shows those pages." : "";
  }
  $("#logo-clear").disabled = !state.masks.length;
  $("#mask-miss").disabled = nextMiss() < 0;
  const full = state.masks.length >= MAX_MASKS;
  $("#area-hint").textContent = editor.hint || (full ? `${MAX_MASKS} masks: the most there can be. Delete one to draw another.` : LOGO_HINT);
}

/** The next page (after the current one, wrapping round) where a mask was not found, or -1. */
function nextMiss() {
  const n = state.pages.length;
  for (let k = 1; k <= n; k++) {
    const page = state.pages[(state.current + k) % n];
    if (masked(page) && state.masks.some((m) => missedOn(page.key, m.id))) return (state.current + k) % n;
  }
  return -1;
}

function bindAreaTools() {
  $("#logo-btn").onclick = () => setLogoMode(!state.logoMode);
  $("#logo-done").onclick = () => setLogoMode(false);
  $("#logo-clear").onclick = () => { if (!state.masks.length) return; checkpoint(); state.masks = []; editor.selected = null; editsChanged(); };
  $("#area-undo").onclick = undo;
  $("#mask-track").onchange = (e) => { if (editor.selected) patchMask(editor.selected, { track: e.target.checked }); };
  $("#mask-del").onclick = () => deleteZone();
  $("#mask-poly").onclick = () => {
    const z = itemById(editor.selected);
    if (!z || z.shape === "polygon") return;
    checkpoint();
    putItem(toPolygon(z));
    editor.hint = "Drag the points to follow the logo's outline.";
    editsChanged();
  };
  $("#mask-miss").onclick = () => { const i = nextMiss(); if (i >= 0) selectPage(i); };
}

// ------------------------------------------------------------------ logo masks: templates and tracking (track.js)
// A mask's template is the grey picture under it on the page it was drawn on (its ref page). Every other page is
// searched for it once, in the background, at a small size; the result moves the mask on that page in the preview,
// the thumbnails and the export alike.
const STILL = Object.freeze({ dx: 0, dy: 0, score: 1, found: true });
const maskKey = (m) => `${m.ref}|${[m.x, m.y, m.width, m.height].map((v) => v.toFixed(4)).join(",")}`;
const tplCache = new Map();   // maskKey -> template, null (nothing to follow), or a promise while it is made
const greyCache = new Map();  // `${pageKey}|${W}x${H}` -> grey image of a page, the most recent up to GREY_BYTES
const GREY_BYTES = 24 * 1048576; // about 160 slides at 512 × 288: a second mask on a long deck renders nothing again
let greyBytes = 0;
const shiftCache = new Map(); // `${pageKey}|${maskKey}` -> { dx, dy, score, found, na? }
const pageByKey = (key) => state.pages.find((p) => p.key === key);

/** Where mask m lands on page `key`: its own spot on its ref page or when it does not follow, else the search result (null: not searched yet). */
function knownShift(key, m) {
  if (!m.track || !m.ref || m.ref === key || tplCache.get(maskKey(m)) === null) return STILL;
  return shiftCache.get(`${key}|${maskKey(m)}`) || null;
}
const shownMask = (m, key) => { const s = knownShift(key, m); return shiftMask(m, s?.found ? s : null); };

/** The masks for one page's filter job: each with its shift there, or its template for the worker to search with. */
function masksFor(page) {
  if (!masked(page)) return [];
  return state.masks.map((m) => {
    const shift = knownShift(page.key, m);
    const t = shift ? null : tplCache.get(maskKey(m));
    return { ...m, shift, tpl: t instanceof Promise ? null : t || null };
  });
}

/** Keep the shifts a filter job found. Returns whether any was new. */
function storeShifts(key, masks, shifts) {
  let added = false;
  masks.forEach((m, k) => {
    const s = shifts?.[k];
    const ck = `${key}|${maskKey(m)}`;
    if (s && !m.shift && m.tpl && !shiftCache.has(ck)) { shiftCache.set(ck, s); added = true; }
  });
  return added;
}

/** A page at the tracking size, as a grey image (rendered once, kept while the cache has room). */
async function trackGrey(page, W, H) {
  const k = `${page.key}|${W}x${H}`;
  if (greyCache.has(k)) { const g = greyCache.get(k); greyCache.delete(k); greyCache.set(k, g); return g; }
  const { ctx, canvas } = await renderPage(page.source, page.index, { width: W });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  canvas.width = canvas.height = 0;
  const g = greyImage(img.data, img.width, img.height, W, H);
  greyCache.set(k, g);
  greyBytes += g.length;
  while (greyBytes > GREY_BYTES && greyCache.size > 1) {
    const [oldest, old] = greyCache.entries().next().value;
    greyCache.delete(oldest);
    greyBytes -= old.length;
  }
  return g;
}

/** The template of a mask, made once from its ref page. */
async function ensureTemplate(m) {
  const k = maskKey(m);
  if (tplCache.has(k)) return tplCache.get(k);
  const ref = pageByKey(m.ref);
  if (!ref) return null;
  const [W, H] = trackSize(ref.size[0], ref.size[1]);
  const job = trackGrey(ref, W, H).then((g) => makeTemplate(g, W, H, m), (err) => { console.error("Mask template failed", err); return null; });
  tplCache.set(k, job);
  const t = await job;
  tplCache.set(k, t);
  return t;
}

let trackGen = 0, trackTimer = 0;
function scheduleTracking() {
  clearTimeout(trackTimer);
  trackTimer = setTimeout(runTracking, 300);
}

/** Search every page for every following mask that has not been searched for there yet, the current page first. */
async function runTracking() {
  const gen = ++trackGen;
  const live = new Set(state.masks.map(maskKey));
  for (const k of shiftCache.keys()) if (!live.has(k.slice(k.indexOf("|") + 1))) shiftCache.delete(k);
  for (const k of tplCache.keys()) if (!live.has(k)) tplCache.delete(k);
  if (!state.masks.length) { greyCache.clear(); greyBytes = 0; }
  const follow = state.masks.filter((m) => m.track && m.ref);
  const tpls = await Promise.all(follow.map(ensureTemplate));
  if (gen !== trackGen) return;
  syncLogoBar();
  const n = state.pages.length;
  for (let k = 0; k < n; k++) {
    const page = state.pages[(state.current + k) % n];
    if (!page) return;
    if (page.blank) continue;
    const todo = follow.map((m, i) => [m, tpls[i]]).filter(([m, t]) => t && !knownShift(page.key, m));
    if (!todo.length) continue;
    for (const [m, t] of todo) {
      const ck = `${page.key}|${maskKey(m)}`;
      if (!sameShape(page.size[0], page.size[1], t.W, t.H)) { shiftCache.set(ck, { dx: 0, dy: 0, score: 0, found: false, na: true }); continue; }
      let g = null;
      try { g = await trackGrey(page, t.W, t.H); } catch (err) { console.error(`Mask search on page ${page.index + 1} failed`, err); }
      if (gen !== trackGen) return;
      if (!shiftCache.has(ck)) shiftCache.set(ck, g ? findShift(g, t.W, t.H, t) : { dx: 0, dy: 0, score: 0, found: false, na: true });
    }
    drawThumbMasks(page);
    if (page === curPage()) { positionLogoBox(); schedulePreview(); }
    if (k % 4 === 0) syncLogoBar();
    await new Promise((r) => setTimeout(r, 0)); // keep the page responsive between renders
  }
  syncLogoBar();
}

/** The mask outlines on one thumbnail, where each mask lands on that page; a dashed outline where it was not found. */
function drawThumbMasks(page) {
  const li = document.querySelector(`.thumb[data-key="${page.key}"]`);
  const svg = li?.querySelector(".thumb-masks");
  if (!svg) return;
  const on = masked(page);
  let missed = 0;
  svg.replaceChildren(...(on ? state.masks : []).map((m) => {
    const s = knownShift(page.key, m);
    const miss = !!s && !s.found && !s.na;
    if (miss) missed++;
    return shapeEl(shiftMask(m, s?.found ? s : null), { class: `m${miss ? " miss" : ""}${s ? "" : " pending"}`, "vector-effect": "non-scaling-stroke" });
  }));
  li.classList.toggle("mask-miss", missed > 0);
  labelThumb(li);
}
const drawAllThumbMasks = () => state.pages.forEach(drawThumbMasks);

function bindEditor() {
  $("#edit-btn").onclick = () => openEditor(!editor.open);
  $("#edit-done").onclick = () => openEditor(false);
  document.querySelectorAll("#tone-seg [data-tone]").forEach((b) => {
    b.onclick = () => { checkpoint(); setPageEdit({ invertMode: b.dataset.tone }); };
  });
  const toggle = (id, key) => { $(id).onchange = (e) => { checkpoint(); setPageEdit({ [key]: e.target.checked }); }; };
  toggle("#pe-deepen", "deepenInk");
  toggle("#pe-skip-logo", "skipLogoRemoval");
  toggle("#pe-skip-auto", "skipAutoPreserve");
  // a slider drag is one Undo step: remember the state when it starts
  for (const [id, key] of [["#pe-bright", "brightnessOffset"], ["#pe-contrast", "contrastOffset"]]) {
    let sliding = false;
    $(id).oninput = (e) => { if (!sliding) { checkpoint(); sliding = true; } setPageEdit({ [key]: Number(e.target.value) }); };
    $(id).onchange = () => { sliding = false; };
  }
  $("#pe-reset").onclick = resetPage;
  document.querySelectorAll("#zone-tool [data-tool]").forEach((b) => {
    b.onclick = () => { editor.tool = b.dataset.tool; editor.hint = ""; syncEditor(); };
  });
  document.querySelectorAll("#zone-shape [data-shape]").forEach((b) => {
    b.onclick = () => { editor.shape = b.dataset.shape; syncEditor(); };
  });
  $("#zone-dup").onclick = duplicateZone;
  $("#zone-del").onclick = () => deleteZone();
  $("#zone-poly").onclick = () => {
    const z = state.zones.find((x) => x.id === editor.selected);
    if (!z || z.shape === "polygon") return;
    checkpoint();
    setZone(toPolygon(z));
    editor.hint = "Drag the points to follow the outline.";
    editsChanged();
  };
  $("#undo-btn").onclick = undo;
  $("#redo-btn").onclick = redo;
  bindStagePointer();
  syncUndo();
}

// ------------------------------------------------------------------ compare and zoom
const shownCache = { key: null, width: 0, img: null }; // the last filtered preview, so Compare can switch back at once
function setCompare(on) {
  if (state.compare === on) return;
  state.compare = on;
  $("#compare-btn").setAttribute("aria-pressed", String(on));
  $("#compare-tag").hidden = !on;
  const page = curPage();
  const img = on ? (baseCache.key === page?.key ? baseCache.img : null) : (shownCache.key === page?.key && shownCache.width === baseCache.width ? shownCache.img : null);
  if (img) paintPreview(img);
  else schedulePreview();
  positionLogoBox();
}

function bindCompare() {
  const btn = $("#compare-btn");
  btn.addEventListener("pointerdown", (ev) => { setCapture(btn, ev); setCompare(true); });
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) btn.addEventListener(t, () => setCompare(false));
  btn.addEventListener("keydown", (ev) => { if ((ev.key === "Enter" || ev.key === " ") && !ev.repeat) { ev.preventDefault(); setCompare(true); } });
  btn.addEventListener("keyup", (ev) => { if (ev.key === "Enter" || ev.key === " ") setCompare(false); });
  btn.addEventListener("click", (ev) => ev.preventDefault());
}

const ZOOMS = [1, 1.5, 2, 3, 4];
/** Zoom the preview (1 = fit the stage), keeping the point at the centre of the view where it is. */
function setZoom(z) {
  z = Math.min(4, Math.max(1, z));
  const wrap = $("#canvas-wrap"), canvas = $("#preview");
  const fx = canvas.offsetWidth ? (wrap.scrollLeft + wrap.clientWidth / 2 - canvas.offsetLeft) / canvas.offsetWidth : 0.5;
  const fy = canvas.offsetHeight ? (wrap.scrollTop + wrap.clientHeight / 2 - canvas.offsetTop) / canvas.offsetHeight : 0.5;
  state.zoom = z;
  fitPreview();
  wrap.scrollLeft = canvas.offsetLeft + fx * canvas.offsetWidth - wrap.clientWidth / 2;
  wrap.scrollTop = canvas.offsetTop + fy * canvas.offsetHeight - wrap.clientHeight / 2;
  $("#zoom-level").textContent = `${Math.round(z * 100)}%`;
  $("#zoom-out").disabled = z <= 1;
  $("#zoom-in").disabled = z >= 4;
  $("#canvas-wrap").classList.toggle("zoomed", z > 1);
  positionLogoBox();
  schedulePreview(); // a sharper render for the new size
}
function stepZoom(dir) {
  const i = ZOOMS.findIndex((z) => z >= state.zoom - 1e-6);
  setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? 0 : i) + dir))]);
}
function bindZoom() {
  $("#zoom-in").onclick = () => stepZoom(1);
  $("#zoom-out").onclick = () => stepZoom(-1);
  $("#zoom-fit").onclick = () => setZoom(1);
  $("#zoom-out").disabled = true;
}

/** Keys: Space holds Compare; Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y undo and redo; with a zone selected, arrows nudge and Delete removes it. */
function bindEditorKeys() {
  const typing = (t) => t.closest?.("input:not([type=checkbox]):not([type=range]), select, textarea");
  window.addEventListener("keydown", (e) => {
    if ($("#workspace").hidden || typing(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
    if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); stepZoom(1); return; }
    if (mod && e.key === "-") { e.preventDefault(); stepZoom(-1); return; }
    if (e.key === " " && !e.repeat && (e.target === document.body || e.target.closest("#canvas-wrap"))) { e.preventDefault(); setCompare(true); return; }
    if (!layerOn() || !editor.selected || e.target.closest("input, select, textarea")) return;
    const step = e.shiftKey ? 0.02 : 0.005;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) { e.preventDefault(); e.stopImmediatePropagation(); nudgeZone(...moves[e.key]); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteZone(); }
    else if (e.key === "Escape") selectZone(null);
  }, true);
  window.addEventListener("keyup", (e) => { if (e.key === " " && state.compare) setCompare(false); });
  window.addEventListener("blur", () => setCompare(false));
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
    if (!mini && g.slideNums) {
      for (const d of slideNumberDecor(pl, g.slideNums.start + k, g.slideNums)) {
        if (d.t === "rect") nodes.push(svgEl("rect", { class: "sheet-badge", x: d.x, y: H - d.y - d.h, width: d.w, height: d.h, rx: d.r, ...px(1) }));
        else { const n = svgEl("text", { class: d.badge || g.slideNums.style === "pill" ? "sheet-badge-num" : "sheet-badge-num plain", x: d.x, y: H - d.y, "font-size": d.size, "font-family": "Helvetica, Arial, sans-serif" }); n.textContent = d.text; nodes.push(n); }
      }
    }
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
  syncSaveAgain();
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
  const notes = included.filter((p) => p.blank).length, slides = included.length - notes;
  const what = `${slides} slide${slides === 1 ? "" : "s"}${notes ? ` + ${notes} note page${notes === 1 ? "" : "s"}` : ""}`;
  $("#sheet-caption").textContent = `${g.preset.custom ? g.preset.name : `${g.preset.badge} ${g.preset.name}`} · ${what} → ${sheets} sheet${sheets === 1 ? "" : "s"} · ${s.paper === "a4" ? "A4" : "Letter"} ${g.preset.orientation}`;
  updateSavings(slides, g.per, notes);
  syncLayoutMode();
  redrawNotePages();
}

/** "64 slides → 8 A4 sheets • 88% paper saved • ~₹112 saved (at ₹2/page)", live as pages and layouts change. */
function updateSavings(active, per, notes = 0) {
  const s = state.settings;
  const { sheetsNeeded, sheetsSaved, percentSaved, moneySaved } = paperSavings(active, per, s.costPerPage, active + notes);
  const paper = s.paper === "a4" ? "A4" : "Letter";
  const money = (v) => `${s.currency}${s.currency.length > 1 ? " " : ""}${Number(v.toFixed(2)).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  const parts = [`${active} slide${active === 1 ? "" : "s"}${notes ? ` + ${notes} note page${notes === 1 ? "" : "s"}` : ""} → ${sheetsNeeded} ${paper} sheet${sheetsNeeded === 1 ? "" : "s"}`];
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
  // the note style is for note zones and for note pages
  $("#notes-bar").hidden = !p.hasNotes && !state.pages.some((x) => x.blank && x.include);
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

// ------------------------------------------------------------------ saved setups
// A setup is a named set of settings: style, layout, numbers and sharpness (not the price per page). Built-in ones
// set only what their name promises; the student's own keep everything, in localStorage["setups.v1"].
const SETUP_KEY = "setups.v1";
const MAX_SETUPS = 20;
const SETUP_FIELDS = ["filters", "invert", "preserve", "ink", "paper", "presetId", "rows", "cols", "orientation", "margin", "order", "dpi", "quality", "tune", "cutLines", "pageNumbers", "notesFillStyle", "showNotesHeader", "slideNumbers", "slideNumStart", "slideNumPos", "slideNumStyle"];
const BUILT_IN_SETUPS = [
  { id: "b:8up", name: "8-up revision", s: { filters: ["posterize", "grayscale"], invert: "auto", preserve: true, presetId: "8s-portrait-4x2", margin: 5, cutLines: false, pageNumbers: true, slideNumbers: true, slideNumStyle: "pill", slideNumPos: "br" } },
  { id: "b:3up", name: "3-up with ruled lines", s: { filters: ["posterize"], invert: "auto", preserve: true, presetId: "3s-wide-side-notes", notesFillStyle: "ruled", showNotesHeader: true, margin: 7.5, slideNumbers: true, slideNumStyle: "pill", slideNumPos: "tl" } },
  { id: "b:ink", name: "Max ink saving", s: { filters: ["posterize", "grayscale", "threshold"], invert: "auto", preserve: true, ink: "fine" } },
];

function loadSetups() {
  let raw = [];
  try { raw = JSON.parse(localStorage.getItem(SETUP_KEY) || "[]"); } catch (err) { console.warn("Saved setups could not be read.", err); }
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const x of raw.slice(0, MAX_SETUPS)) {
    const name = cleanSetupName(x?.name);
    if (!name || !x.s || typeof x.s !== "object" || out.some((o) => sameName(o.name, name)) || BUILT_IN_SETUPS.some((b) => sameName(b.name, name))) continue;
    out.push({ id: `u:${out.length + 1}:${Date.now().toString(36)}`, name, s: pickSetup(sanitizeSettings(x.s)) });
  }
  return out;
}
function saveSetups() {
  try { localStorage.setItem(SETUP_KEY, JSON.stringify(setups.map(({ name, s }) => ({ name, s })))); return true; } catch (err) { console.warn("Setups could not be saved.", err); return false; }
}
const cleanSetupName = (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 40) : "");
const sameName = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
const pickSetup = (s) => Object.fromEntries(SETUP_FIELDS.map((k) => [k, Array.isArray(s[k]) ? [...s[k]] : s[k]]));
const allSetups = () => [...BUILT_IN_SETUPS, ...setups];
const setupById = (id) => allSetups().find((x) => x.id === id) || null;
let setups = loadSetups();
let activeSetup = null; // the setup picked last: it stays shown while the settings still match it
let setupUndo = null;
const sameValue = (a, b) => (Array.isArray(a) ? Array.isArray(b) && a.join() === b.join()
  : a && typeof a === "object" ? !!b && typeof b === "object" && Object.keys({ ...a, ...b }).every((k) => a[k] === b[k]) : a === b);
/** Whether the settings now are what setup x sets (custom-grid fields only count on a custom grid). */
function setupMatches(x, s = state.settings) {
  const custom = (x.s.presetId ?? s.presetId) === "custom";
  return Object.entries(x.s).every(([k, v]) => (!custom && ["rows", "cols", "orientation", "order"].includes(k)) || sameValue(s[k], v));
}
function shownSetup() {
  if (activeSetup && setupById(activeSetup) && setupMatches(setupById(activeSetup))) return setupById(activeSetup);
  // the student's own setups fix every setting, so one that matches says more than a built-in that sets only a few
  return [...setups, ...BUILT_IN_SETUPS].find((x) => setupMatches(x)) || null;
}

function renderSetups() {
  const sel = $("#setup-select");
  const group = (label, list) => {
    const g = document.createElement("optgroup");
    g.label = label;
    g.append(...list.map((x) => new Option(x.name, x.id)));
    return g;
  };
  sel.replaceChildren(new Option("Current settings", ""), group("Built in", BUILT_IN_SETUPS), ...(setups.length ? [group("Yours", setups)] : []));
  syncSetups();
}
function syncSetups() {
  const shown = shownSetup();
  $("#setup-select").value = shown?.id || "";
  const mine = shown && !shown.id.startsWith("b:");
  const name = cleanSetupName($("#setup-name").value);
  $("#setup-rename").disabled = !mine || !name || name === shown.name;
  $("#setup-delete").disabled = !mine;
  const why = shown && !mine ? "Built-in setups can't be changed" : "Pick one of your setups first";
  $("#setup-rename").title = mine ? `Rename “${shown.name}” to the name typed above` : why;
  $("#setup-delete").title = mine ? `Delete “${shown.name}”` : why;
}
/** A message under the setups, with Undo when there is something to take back. */
function setupHint(text, undo = null) {
  setupUndo = undo;
  $("#setup-msg").textContent = text;
  $("#setup-undo").hidden = !undo;
  $("#setup-hint").hidden = !text;
}

function applySetup(id) {
  const x = setupById(id);
  if (!x) return;
  const before = { ...state.settings, filters: [...state.settings.filters] };
  const next = sanitizeSettings({ ...state.settings, ...x.s });
  if (next.presetId !== "custom") next.lastPresetId = next.presetId;
  activeSetup = id;
  update(next, { presets: true });
  setupHint(`Using “${x.name}”.`, () => { activeSetup = null; update(before, { presets: true }); setupHint(""); });
}

function saveSetup() {
  const input = $("#setup-name");
  const name = cleanSetupName(input.value);
  if (!name) { setupHint("Type a name for this setup first."); input.focus(); return; }
  if (BUILT_IN_SETUPS.some((b) => sameName(b.name, name))) { setupHint(`“${name}” is a built-in setup. Pick another name.`); return; }
  const old = setups.find((x) => sameName(x.name, name));
  if (!old && setups.length >= MAX_SETUPS) { setupHint(`You can keep ${MAX_SETUPS} setups. Delete one to save another.`); return; }
  const prev = setups.map((x) => ({ ...x }));
  const s = pickSetup(state.settings);
  if (old) setups = setups.map((x) => (x === old ? { ...x, name, s } : x));
  else setups = [...setups, { id: `u:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 6)}`, name, s }];
  activeSetup = old?.id || setups[setups.length - 1].id;
  const ok = saveSetups();
  input.value = "";
  renderSetups();
  setupHint(ok ? `${old ? "Updated" : "Saved"} “${name}”.` : "Saved for now, but this browser won't keep it after you leave.", ok ? () => { setups = prev; saveSetups(); renderSetups(); setupHint(""); } : null);
}

function renameSetup() {
  const x = shownSetup();
  const name = cleanSetupName($("#setup-name").value);
  if (!x || x.id.startsWith("b:") || !name) return;
  if (allSetups().some((o) => o !== x && sameName(o.name, name))) { setupHint(`There is already a setup called “${name}”.`); return; }
  const oldName = x.name;
  setups = setups.map((o) => (o === x ? { ...o, name } : o));
  activeSetup = x.id;
  saveSetups();
  $("#setup-name").value = "";
  renderSetups();
  setupHint(`Renamed “${oldName}” to “${name}”.`, () => { setups = setups.map((o) => (o.id === x.id ? { ...o, name: oldName } : o)); saveSetups(); renderSetups(); setupHint(""); });
}

function deleteSetup() {
  const x = shownSetup();
  if (!x || x.id.startsWith("b:")) return;
  const at = setups.indexOf(x);
  setups = setups.filter((o) => o !== x);
  if (activeSetup === x.id) activeSetup = null;
  saveSetups();
  renderSetups();
  setupHint(`Deleted “${x.name}”. Your settings stay as they are.`, () => { setups = [...setups.slice(0, at), x, ...setups.slice(at)]; activeSetup = x.id; saveSetups(); renderSetups(); setupHint(""); });
}

function bindSetups() {
  renderSetups();
  $("#setup-select").onchange = (e) => {
    if (e.target.value) applySetup(e.target.value);
    else syncSetups(); // "Current settings" is not something to switch to
  };
  $("#setup-save").onclick = saveSetup;
  $("#setup-name").oninput = syncSetups;
  $("#setup-name").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); saveSetup(); } };
  $("#setup-rename").onclick = renameSetup;
  $("#setup-delete").onclick = deleteSetup;
  $("#setup-undo").onclick = () => { const u = setupUndo; setupUndo = null; u?.(); };
  // another tab changed the setups: show the same list here
  addEventListener("storage", (e) => { if (e.key === SETUP_KEY) { setups = loadSetups(); renderSetups(); } });
}

// ------------------------------------------------------------------ sheets saved card and Share
// Real counts only: pages that went in (slides, photos, screenshots; not note pages), sheets that came out, and
// the difference. No ink or toner estimates.
let savedShare = null;
function showSavedCard(pagesIn, sheetsOut) {
  const saved = Math.max(0, pagesIn - sheetsOut);
  $("#saved-in").textContent = String(pagesIn);
  $("#saved-out").textContent = String(sheetsOut);
  $("#saved-saved").textContent = String(saved);
  $("#saved-card").hidden = false;
  savedShare = { pagesIn, sheetsOut, saved };
  const btn = $("#share-btn");
  btn.hidden = true;
  if (!navigator.canShare) return;
  // offer Share only where this browser can share an image file
  sharePng(savedShare).then((file) => {
    if (savedShare?.pagesIn !== pagesIn || savedShare?.sheetsOut !== sheetsOut) return;
    savedShare.file = file;
    btn.hidden = !navigator.canShare({ files: [file] });
  }, (err) => console.warn("Share image could not be made", err));
}

const shareText = ({ pagesIn, sheetsOut, saved }) => (saved > 0
  ? `I printed ${pagesIn} slides on ${sheetsOut} sheet${sheetsOut === 1 ? "" : "s"} with HipedUp and saved ${saved} sheet${saved === 1 ? "" : "s"} of paper.`
  : `I turned ${pagesIn} slide${pagesIn === 1 ? "" : "s"} into a print-ready PDF with HipedUp.`);

/** A small brand card (800 × 420 PNG) with the three numbers. Drawn here; nothing is fetched. */
async function sharePng({ pagesIn, sheetsOut, saved }) {
  await Promise.all(['700 60px "Space Grotesk"', '500 24px "Inter"'].map((f) => document.fonts.load(f).catch(() => null)));
  const c = document.createElement("canvas");
  c.width = 800; c.height = 420;
  const g = c.getContext("2d");
  g.fillStyle = "#0E0E12";
  g.fillRect(0, 0, c.width, c.height);
  // the Rising H mark, from favicon.svg's shapes
  g.save();
  g.translate(48, 40);
  g.scale(0.9, 0.9);
  g.fillStyle = "#C6FF3D";
  for (const d of ["M8.5 22h7a2.5 2.5 0 0 1 2.5 2.5v31a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 6 55.5v-31A2.5 2.5 0 0 1 8.5 22z", "M42.5 16h7a2.5 2.5 0 0 1 2.5 2.5v37a2.5 2.5 0 0 1-2.5 2.5h-7a2.5 2.5 0 0 1-2.5-2.5v-37a2.5 2.5 0 0 1 2.5-2.5z", "M34 19L46 4L58 19Z", "M16 45.1L42 30.9L42 40.9L16 55.1Z"]) g.fill(new Path2D(d));
  g.restore();
  g.fillStyle = "#F6F6F1";
  g.font = '700 34px "Space Grotesk", system-ui, sans-serif';
  g.fillText("hipedup", 112, 82);
  const stat = (x, value, label, lime) => {
    g.fillStyle = lime ? "#C6FF3D" : "#F6F6F1";
    g.font = '700 76px "Space Grotesk", system-ui, sans-serif';
    g.fillText(String(value), x, 250);
    g.fillStyle = "#B9BAC2";
    g.font = '500 24px "Inter", system-ui, sans-serif';
    g.fillText(label, x, 292);
  };
  stat(56, pagesIn, "pages in", false);
  stat(306, sheetsOut, "sheets out", false);
  stat(556, saved, "sheets saved", true);
  g.fillStyle = "#B9BAC2";
  g.font = '500 22px "Inter", system-ui, sans-serif';
  g.fillText("Dark slides, printed on white · hipedup.com", 56, 372);
  const blob = await new Promise((ok) => c.toBlob(ok, "image/png"));
  c.width = c.height = 0;
  return new File([blob], "hipedup-sheets-saved.png", { type: "image/png" });
}

async function shareSaved() {
  const s = savedShare;
  if (!s?.file) return;
  try {
    await navigator.share({ files: [s.file], title: "HipedUp", text: shareText(s), url: "https://hipedup.com/" });
    track("share", { saved: s.saved });
  } catch (err) {
    if (err?.name !== "AbortError") console.warn("Sharing failed", err);
  }
}

// ------------------------------------------------------------------ export
function formatBytes(n) {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// ------------------------------------------------------------------ saving
// Where the browser has a Save dialog (desktop Chrome and Edge), the student picks the place before the PDF is
// built: the dialog may only open straight after a click. Everywhere else the PDF downloads as before.
const canPickFile = () => typeof window.showSaveFilePicker === "function" && !isMobileDevice() && window.self === window.top;

/** A file handle, null to download instead, or false when the student closed the dialog. */
async function pickSaveTarget(name) {
  if (!canPickFile()) return null;
  try {
    return await window.showSaveFilePicker({ suggestedName: name, types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }] });
  } catch (err) {
    if (err?.name === "AbortError") return false;
    console.warn("The Save dialog is not available here; downloading instead.", err);
    return null;
  }
}

/** Write to the picked file, or download if that fails. Returns the name it was saved under. */
async function saveBlob(blob, name, target) {
  if (target) {
    try {
      const out = await target.createWritable();
      await out.write(blob);
      await out.close();
      return target.name;
    } catch (err) {
      console.warn("Could not write to the chosen file; downloading instead.", err);
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return name;
}

/** After a cancelled or failed build, the file the Save dialog created is removed if nothing was written to it. */
async function dropEmptyFile(target) {
  try {
    if (target?.remove && (await target.getFile()).size === 0) await target.remove();
  } catch (err) {
    console.warn("Could not remove the empty file", err);
  }
}

function exportName() {
  const base = (state.sources[0]?.name || "notes").replace(/\.pdf$/i, "");
  return `${base}${state.sources.length > 1 ? "-merged" : ""}-print.pdf`;
}

// The last PDF, kept so it can be saved again without building it again, until anything that changes it does.
let lastExport = null; // { blob, name, sig }
function exportSignature() {
  const { costPerPage, currency, presetFilter, lastPresetId, ...s } = state.settings;
  return JSON.stringify([s, state.pages.filter((p) => p.include).map((p) => p.key), state.pageEdits, state.zones, state.masks]);
}
function syncSaveAgain() {
  if (!lastExport) return;
  const fresh = lastExport.sig === exportSignature();
  $("#save-again").hidden = !fresh;
  if (!fresh) lastExport = null; // a newer PDF has to be built: let this one go
}
async function saveAgain() {
  if (!lastExport) return;
  const { blob, name } = lastExport;
  const target = await pickSaveTarget(name);
  if (target === false) return;
  const saved = await saveBlob(blob, name, target);
  const result = $("#export-result");
  result.hidden = false;
  result.className = "result";
  result.textContent = `Saved ${saved} again.`;
}

function startOver() {
  const edits = Object.keys(state.pageEdits).length || state.zones.length || state.masks.length;
  if (edits && !window.confirm("Remove all files and page edits? Your settings stay.")) return;
  location.reload(); // files live only in this tab, so a fresh page is a clean start
}

async function doExport() {
  if (exportAbort) return; // already building
  const pages = state.pages.filter((p) => p.include);
  const result = $("#export-result");
  if (!pages.length) { result.hidden = false; result.className = "result fail"; result.textContent = "Tick at least one page to export."; return; }
  const name = exportName();
  const target = await pickSaveTarget(name);
  if (target === false) return; // the Save dialog was closed: nothing to build
  const btn = $("#export-btn");
  btn.disabled = true;
  result.hidden = true;
  $("#saved-card").hidden = true;
  $("#after-export").hidden = true;
  lastExport = null;
  const notes = pages.filter((p) => p.blank).length;
  track("export_start", { pages: pages.length - notes, notes, per: resolveLayout(state.settings).per, filters: state.settings.filters.length });
  $("#progress").hidden = false;
  exportAbort = new AbortController();
  const started = performance.now();
  try {
    // masks that follow shifts need their templates; pages not searched yet are searched as they are exported
    const tpls = await Promise.all(state.masks.map((m) => (m.track && m.ref ? ensureTemplate(m) : null)));
    const masks = state.masks.map((m, k) => ({ ...m, tpl: tpls[k] || null }));
    const onMaskShifts = (key, shifts) => {
      const page = pageByKey(key);
      if (page && storeShifts(key, masks.map((m) => ({ ...m, shift: knownShift(key, m) })), shifts)) drawThumbMasks(page);
    };
    const { bytes, pipeline, sheets } = await exportPdf(pages, {
      ...state.settings, filters: withInvert(state.settings.filters), invertAll: state.settings.invert === "all", pageEdits: state.pageEdits, zones: state.zones,
      masks, maskShift: knownShift, onMaskShifts,
    }, {
      pool, signal: exportAbort.signal,
      onProgress: ({ done, total, stage }) => {
        const pct = Math.round((done / total) * 100);
        $("#progress-bar").style.width = `${pct}%`;
        $("#progress-meter").setAttribute("aria-valuenow", pct);
        $("#progress-text").textContent = /sav/i.test(stage) ? "Saving the PDF…" : `Page ${Math.min(done + 1, total)} of ${total}`;
      },
    });
    const blob = new Blob([bytes], { type: "application/pdf" });
    const saved = await saveBlob(blob, name, target);
    const seconds = (performance.now() - started) / 1000;
    lastExport = { blob, name: saved, sig: exportSignature() };
    $("#after-export").hidden = false;
    $("#save-again").hidden = false;
    result.className = "result";
    result.textContent = `Saved ${saved}: ${sheets} sheet${sheets === 1 ? "" : "s"}, ${formatBytes(bytes.length)}, in ${seconds.toFixed(1)} s${pipeline === "vector" ? ". Text stays as vectors." : "."}`;
    showSavedCard(pages.length - notes, sheets);
    track("export_done", { pages: pages.length - notes, sheets, seconds, pipeline });
  } catch (err) {
    if (target) await dropEmptyFile(target);
    result.className = "result fail";
    result.textContent = err?.name === "AbortError" ? "Export cancelled." : `Export failed: ${err?.message || err}`;
    if (err?.name === "AbortError") track("export_cancelled", { pages: pages.length - notes });
    else { console.error(err); track("error", { stage: "export" }); }
  } finally {
    // focus was on Cancel, which is about to hide: put it back on the button that starts an export
    const refocus = $("#progress").contains(document.activeElement) || document.activeElement === document.body || document.activeElement === btn;
    result.hidden = false;
    btn.disabled = false;
    if (refocus) btn.focus();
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
registerServiceWorker();
// opened from another app's Share menu: load what was shared, as if it had been dropped
takeSharedFiles().then((files) => {
  if (files === null) return;
  if (files.length) addFiles(files);
  else showLoadError("Nothing could be opened from that share. Add the file here instead.");
});

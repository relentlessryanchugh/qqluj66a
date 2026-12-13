import { FilterPool, exportPdf, openPdf, renderPage } from "./engine.js";
import { INK_WINDOW } from "./filters.js";
import { LAYOUTS, PRESETS, isMobileDevice, placeSlide, presetFor, renderScale, sheetSize } from "./layout.js";

const $ = (sel) => document.querySelector(sel);
const STORE_KEY = "settings.v1";
const DEFAULTS = {
  filters: [...PRESETS.color.filters], preserve: true, ink: "fine",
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
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    return { ...DEFAULTS, ...saved, filters: Array.isArray(saved.filters) ? saved.filters : [...DEFAULTS.filters] };
  } catch { return { ...DEFAULTS }; }
}
function saveSettings() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state.settings)); } catch { /* private mode */ }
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
      const first = await src.doc.getPage(1);
      const vp = first.getViewport({ scale: 1 });
      src.aspect = vp.width / vp.height;
      src.pageSize = [vp.width, vp.height];
      state.sources.push(src);
      for (let i = 0; i < src.pageCount; i++) state.pages.push({ source: src, index: i, include: true, key: `${src.id}:${i}` });
    } catch (err) {
      failures.push(`${file.name}: ${/password/i.test(err?.message || "") ? "password-protected" : "couldn't be opened"}`);
    }
  }
  document.body.style.cursor = "";
  if (failures.length) showLoadError(failures.join(" · "));
  if (state.pages.length) enterWorkspace();
}

function removeSource(id) {
  const keepCurrent = state.pages[state.current]?.key;
  state.sources = state.sources.filter((s) => s.id !== id);
  state.pages = state.pages.filter((p) => p.source.id !== id);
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
    thumbQueue = thumbQueue.then(() => renderPage(page.source, page.index, { width: 220, canvas })).catch(() => {});
  }
}, { root: null, rootMargin: "200px" });

let dragKey = null;
function renderThumbs() {
  const ol = $("#thumbs");
  const items = state.pages.map((p, i) => {
    const li = document.createElement("li");
    li.className = "thumb";
    li.dataset.key = p.key;
    li.draggable = true;
    li.classList.toggle("off", !p.include);
    li.classList.toggle("current", i === state.current);
    li.style.setProperty("--ar", String(p.source.aspect || 16 / 9));
    let canvas = thumbCanvases.get(p.key);
    if (!canvas) { canvas = document.createElement("canvas"); thumbCanvases.set(p.key, canvas); }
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
    li.ondragend = () => { dragKey = null; li.classList.remove("dragging"); ol.querySelectorAll(".drop-before").forEach((n) => n.classList.remove("drop-before")); };
    li.ondragover = (ev) => { if (!dragKey || dragKey === p.key) return; ev.preventDefault(); ol.querySelectorAll(".drop-before").forEach((n) => n.classList.remove("drop-before")); li.classList.add("drop-before"); };
    li.ondrop = (ev) => { ev.preventDefault(); movePage(dragKey, p.key); };
    if (!canvas.dataset.done) thumbObserver.observe(li);
    return li;
  });
  ol.replaceChildren(...items);
  updateCount();
}

function movePage(fromKey, beforeKey) {
  if (!fromKey || fromKey === beforeKey) return;
  const currentKey = state.pages[state.current]?.key;
  const from = state.pages.findIndex((p) => p.key === fromKey);
  const [moved] = state.pages.splice(from, 1);
  const to = state.pages.findIndex((p) => p.key === beforeKey);
  state.pages.splice(to, 0, moved);
  state.current = state.pages.findIndex((p) => p.key === currentKey);
  renderThumbs();
  updatePageLabel();
}

function applyRange(text) {
  const wanted = new Set();
  for (const part of text.split(",")) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let n = Math.min(a, b); n <= Math.max(a, b); n++) wanted.add(n);
  }
  if (!wanted.size) return;
  state.pages.forEach((p, i) => { p.include = wanted.has(i + 1); });
  renderThumbs();
  drawSheetPreview();
}

// ------------------------------------------------------------------ preview
function pageEdit(page) {
  const e = state.pageEdits[page.key];
  return e && ((e.invertMode && e.invertMode !== "auto") || e.brightnessOffset || e.contrastOffset) ? e : null;
}

function filterMessage(page, filters, renderWidth) {
  const s = state.settings;
  const exportWidth = page.source.pageSize[0] * renderScale(state.pages.length, s.dpi, isMobileDevice());
  const ink = INK_WINDOW[s.ink] || 34;
  return {
    filters,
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

let previewToken = 0;
let previewTimer = 0;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updatePreview, 60);
}

async function updatePreview() {
  const token = ++previewToken;
  const page = state.pages[state.current];
  if (!page) return;
  $("#preview-busy").hidden = false;
  try {
    const wrap = $("#canvas-wrap");
    const width = Math.max(480, Math.min(1800, Math.round((wrap.clientWidth - 40) * (window.devicePixelRatio || 1))));
    let img = await baseImage(page, width);
    if (token !== previewToken) return;
    if (!state.compare) {
      const msg = filterMessage(page, state.settings.filters, img.width);
      if (needsWork(msg)) img = await pool.run(img, msg);
    }
    if (token !== previewToken) return;
    const canvas = $("#preview");
    canvas.width = img.width;
    canvas.height = img.height;
    canvas.getContext("2d").putImageData(img, 0, 0);
    fitPreview();
  } catch (err) {
    console.error(err);
  } finally {
    if (token === previewToken) $("#preview-busy").hidden = true;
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
let presetToken = 0;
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
  const token = ++presetToken;
  const page = state.pages[state.current];
  if (!page || !pool) return;
  const { ctx, canvas } = await renderPage(page.source, page.index, { width: 360 });
  if (token !== presetToken) return;
  const base = ctx.getImageData(0, 0, canvas.width, canvas.height);
  await Promise.all(Object.entries(PRESETS).map(async ([id, p]) => {
    const msg = filterMessage(page, p.filters, base.width);
    const img = needsWork(msg) ? await pool.run(base, msg) : base;
    if (token !== presetToken) return;
    const c = document.querySelector(`.preset[data-preset="${id}"] canvas`);
    c.width = img.width;
    c.height = img.height;
    c.style.setProperty("--ar", String(img.width / img.height));
    c.getContext("2d").putImageData(img, 0, 0);
  }));
}

// ------------------------------------------------------------------ controls
function syncControls() {
  const s = state.settings;
  const preset = presetFor(s.filters);
  document.querySelectorAll(".preset").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.preset === preset)));
  document.querySelectorAll("[data-filter]").forEach((cb) => { cb.checked = s.filters.includes(cb.dataset.filter); });
  $("#preserve").checked = s.preserve;
  $("#preserve").disabled = !s.filters.includes("invert");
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
      update({ filters: ["invert", "posterize", "grayscale", "threshold"].filter((x) => f.has(x)) });
    };
  });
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
  const pct = (ev) => {
    const r = canvas.getBoundingClientRect();
    return { x: Math.min(100, Math.max(0, ((ev.clientX - r.left) / r.width) * 100)), y: Math.min(100, Math.max(0, ((ev.clientY - r.top) / r.height) * 100)) };
  };
  canvas.addEventListener("pointerdown", (ev) => {
    if (!state.logoMode) return;
    start = pct(ev);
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
}

// ------------------------------------------------------------------ sheet preview
function drawSheetPreview() {
  const s = state.settings;
  const svg = $("#sheet-svg");
  const sheet = sheetSize(s.paper, s.orientation);
  const included = state.pages.filter((p) => p.include);
  const aspect = (included[0] || state.pages[0])?.source.aspect || 16 / 9;
  const per = s.rows * s.cols;
  const geom = { sheet, rows: s.rows, cols: s.cols, marginMm: s.margin, order: s.order };
  const [W, H] = sheet;
  const ns = "http://www.w3.org/2000/svg";
  const el = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  svg.setAttribute("viewBox", `-6 -6 ${W + 12} ${H + 12}`);
  const nodes = [el("rect", { x: 0, y: 0, width: W, height: H, fill: "#fff", stroke: "#c9ccd6", "stroke-width": 2, rx: 3 })];
  const m = Math.min(10, Math.max(2.5, s.margin)) * 2.83464567;
  nodes.push(el("rect", { x: m, y: m, width: W - 2 * m, height: H - 2 * m, fill: "none", stroke: "#ff5a36", "stroke-dasharray": "6 5", "stroke-width": 1.2, opacity: 0.6 }));
  for (let k = 0; k < per; k++) {
    const pl = placeSlide(k, aspect * 100, 100, geom);
    nodes.push(el("rect", { x: pl.x, y: H - pl.y - pl.height, width: pl.width, height: pl.height, fill: "#e9ebf2", stroke: "#9aa0b4", "stroke-width": 1.2 }));
    const t = el("text", { x: pl.x + pl.width / 2, y: H - pl.y - pl.height / 2 + 9, "text-anchor": "middle", "font-size": Math.min(28, pl.height / 3), fill: "#6b7080", "font-family": "system-ui" });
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
    const { bytes, pipeline, sheets } = await exportPdf(pages, { ...state.settings, logo: state.logo, pageEdits: state.pageEdits }, {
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

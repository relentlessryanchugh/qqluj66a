// Sheet geometry, render scale and encoder settings.

export const MM = 2.83464567; // points per millimetre
export const PAPER = {
  a4: { label: "A4", size: [595.28, 841.89] },
  letter: { label: "Letter", size: [612, 792] },
};
export const MAX_SIDE_PX = 4096;

export function sheetSize(paper = "a4", orientation = "portrait") {
  const [w, h] = (PAPER[paper] || PAPER.a4).size;
  return orientation === "landscape" ? [h, w] : [w, h];
}

export function marginPt(mm) {
  const v = Number(mm) || 5;
  return Math.min(10, Math.max(2.5, v)) * MM;
}

// ------------------------------------------------------------------ print layouts
/*
 * One registry drives the layout cards, the live sheet preview and the PDF writer, so all three always agree.
 * Every box is [x, y, w, h] as fractions (0–1) of the printable area (the sheet inside its margins),
 * measured from the top-left corner. A slide is scaled to fit its box (aspect kept) and centred in it,
 * or pushed to the box's top or bottom edge when the template says `align`. Note zones are drawn as faint
 * vector boxes with ruled lines, a dot grid or nothing inside. `cuts` are where scissors go (dashed lines,
 * drawn only with "Cut lines between slides"). Each orientation has its own set, as a portrait sheet and a
 * landscape sheet suit different arrangements.
 */
export const PER_PAGE = ["1", "2", "3", "4", "6", "8", "custom"];
export const NOTE_FILLS = ["blank", "ruled", "dots"];
const G = 0.03; // gap between neighbouring areas
const HALF = (1 - G) / 2;
const RULE_MM = 6.5, DOT_MM = 5, HEADER_MM = 7, ZONE_PAD_MM = 3;
/** n equal horizontal bands between y0 and y1: [[y, h], ...] */
const bands = (n, y0 = 0, y1 = 1) => { const h = (y1 - y0 - G * (n - 1)) / n; return Array.from({ length: n }, (_, i) => [y0 + i * (h + G), h]); };
/** dashed cut lines in the gaps between bands, from x0 to x1 */
const bandCuts = (n, x0 = 0, x1 = 1) => bands(n).slice(0, -1).map(([y, h]) => [x0, y + h + G / 2, x1, y + h + G / 2]);
const T = (id, orientation, label, slideBoxes, noteZones = [], extra = {}) =>
  ({ id, orientation, slidesPerPage: slideBoxes.length, label, slideBoxes, noteZones, hasNotes: noteZones.length > 0, align: "center", noteTitle: "Notes", cuts: [], ...extra });
/** a 2 × 2 block of slides whose rows are `rowH` tall inside each band, with an optional strip of lines under each row */
function twoByTwo(id, orientation, label, { lines = 0, byColumn = false } = {}) {
  const rows = bands(2), boxes = [], zones = [], cuts = [[0.5, 0, 0.5, 1]];
  for (const [y, h] of rows) {
    const sh = lines ? h * (1 - lines - 0.03) : h;
    boxes.push([0, y, HALF, sh], [1 - HALF, y, HALF, sh]);
    if (lines) zones.push([0, y + h * (1 - lines), 1, h * lines]);
  }
  cuts.push(...bandCuts(2));
  if (lines) cuts[0] = [0.5, rows[0][0], 0.5, rows[0][0] + rows[0][1] * (1 - lines - 0.03)], cuts.push([0.5, rows[1][0], 0.5, rows[1][0] + rows[1][1] * (1 - lines - 0.03)]);
  const order = byColumn ? [0, 2, 1, 3] : [0, 1, 2, 3];
  return T(id, orientation, label, order.map((i) => boxes[i]), zones, { cuts, align: lines ? "bottom" : "center" });
}

export const LAYOUT_TEMPLATES = [
  // ---------------- portrait sheets
  T("p1-center", "portrait", "Slide, full page", [[0, 0, 1, 1]]),
  T("p1-notes-below", "portrait", "Slide on top, notes below", [[0, 0, 1, 0.4]], [[0, 0.43, 1, 0.57]], { align: "top" }),
  T("p1-lines-below", "portrait", "Slide, a few lines below", [[0, 0, 1, 0.76]], [[0, 0.8, 1, 0.2]]),
  T("p1-notes-above", "portrait", "Notes on top, slide below", [[0, 0.6, 1, 0.4]], [[0, 0, 1, 0.57]], { align: "bottom" }),
  T("p1-notes-right", "portrait", "Slide with a notes column", [[0, 0, 0.62, 1]], [[0.65, 0, 0.35, 1]]),

  T("p2-stacked", "portrait", "2 stacked", bands(2).map(([y, h]) => [0, y, 1, h]), [], { cuts: bandCuts(2) }),
  T("p2-lines-below", "portrait", "2 stacked, lines under each", bands(2).map(([y, h]) => [0, y, 1, h * 0.74]), bands(2).map(([y, h]) => [0, y + h * 0.77, 1, h * 0.23]), { align: "bottom", cuts: bandCuts(2) }),
  T("p2-lines-above", "portrait", "2 stacked, lines above each", bands(2).map(([y, h]) => [0, y + h * 0.26, 1, h * 0.74]), bands(2).map(([y, h]) => [0, y, 1, h * 0.23]), { align: "top", cuts: bandCuts(2) }),
  T("p2-pair-notes", "portrait", "2 side by side, notes below", [[0, 0, HALF, 0.22], [1 - HALF, 0, HALF, 0.22]], [[0, 0.25, 1, 0.75]], { align: "top", cuts: [[0.5, 0, 0.5, 0.22]] }),
  T("p2-practice", "portrait", "Question practice: rough work under each", bands(2).map(([y, h]) => [0, y, 1, h * 0.46]), bands(2).map(([y, h]) => [0, y + h * 0.5, 1, h * 0.5]), { align: "top", noteTitle: "Rough work", cuts: bandCuts(2) }),

  T("p3-stacked", "portrait", "3 stacked", bands(3).map(([y, h]) => [0, y, 1, h]), [], { cuts: bandCuts(3) }),
  T("p3-strip-right", "portrait", "3 stacked, margin strip right", bands(3).map(([y, h]) => [0, y, 0.8, h]), [[0.83, 0, 0.17, 1]], { cuts: bandCuts(3, 0, 0.8) }),
  T("p3-strip-left", "portrait", "3 stacked, margin strip left", bands(3).map(([y, h]) => [0.2, y, 0.8, h]), [[0, 0, 0.17, 1]], { cuts: bandCuts(3, 0.2, 1) }),
  T("p3-notes-right", "portrait", "3 slides, notes beside each", bands(3).map(([y, h]) => [0, y, 0.48, h]), bands(3).map(([y, h]) => [0.52, y, 0.48, h]), { cuts: bandCuts(3) }),

  twoByTwo("p4-2x2", "portrait", "2 × 2 grid"),
  twoByTwo("p4-2x2-lines", "portrait", "2 × 2, lines under each row", { lines: 0.3 }),
  twoByTwo("p4-2x2-lines-col", "portrait", "2 × 2 down the columns, lines under each row", { lines: 0.3, byColumn: true }),
  T("p4-stacked", "portrait", "4 stacked", bands(4).map(([y, h]) => [0, y, 1, h]), [], { cuts: bandCuts(4) }),
  T("p4-notes-right", "portrait", "4 stacked, notes column right", bands(4).map(([y, h]) => [0, y, 0.55, h]), [[0.58, 0, 0.42, 1]], { cuts: bandCuts(4, 0, 0.55) }),
  T("p4-notes-left", "portrait", "4 stacked, notes column left", bands(4).map(([y, h]) => [0.45, y, 0.55, h]), [[0, 0, 0.42, 1]], { cuts: bandCuts(4, 0.45, 1) }),

  // ---------------- landscape sheets
  T("l1-center", "landscape", "Slide, full page", [[0, 0, 1, 1]]),
  T("l1-lines-below", "landscape", "Slide, a few lines below", [[0, 0, 1, 0.78]], [[0, 0.82, 1, 0.18]]),
  T("l1-notes-right", "landscape", "Slide with a notes column", [[0, 0, 0.64, 1]], [[0.67, 0, 0.33, 1]]),
  T("l1-notes-left", "landscape", "Notes column, then slide", [[0.36, 0, 0.64, 1]], [[0, 0, 0.33, 1]]),

  T("l2-notes-right", "landscape", "2 stacked, notes column right", bands(2).map(([y, h]) => [0, y, 0.6, h]), [[0.63, 0, 0.37, 1]], { cuts: bandCuts(2, 0, 0.6) }),
  T("l2-notes-left", "landscape", "2 stacked, notes column left", bands(2).map(([y, h]) => [0.4, y, 0.6, h]), [[0, 0, 0.37, 1]], { cuts: bandCuts(2, 0.4, 1) }),
  T("l2-side", "landscape", "2 side by side", [[0, 0, HALF, 1], [1 - HALF, 0, HALF, 1]], [], { cuts: [[0.5, 0, 0.5, 1]] }),
  T("l2-side-notes-below", "landscape", "2 side by side, notes below", [[0, 0, HALF, 0.42], [1 - HALF, 0, HALF, 0.42]], [[0, 0.46, 1, 0.54]], { align: "top", cuts: [[0.5, 0, 0.5, 0.42]] }),

  T("l3-notes-right", "landscape", "3 stacked, notes column right", bands(3).map(([y, h]) => [0, y, 0.45, h]), [[0.48, 0, 0.52, 1]], { cuts: bandCuts(3, 0, 0.45) }),
  T("l3-row", "landscape", "3 in a row", [0, 1, 2].map((i) => [i * (1 + G) / 3, 0, (1 - 2 * G) / 3, 1]), [], { cuts: [1, 2].map((i) => [i / 3, 0, i / 3, 1]) }),
  T("l3-row-notes-below", "landscape", "3 in a row, notes below", [0, 1, 2].map((i) => [i * (1 + G) / 3, 0, (1 - 2 * G) / 3, 0.3]), [[0, 0.34, 1, 0.66]], { align: "top", cuts: [1, 2].map((i) => [i / 3, 0, i / 3, 0.3]) }),

  twoByTwo("l4-2x2", "landscape", "2 × 2 grid"),
  twoByTwo("l4-2x2-col", "landscape", "2 × 2 down the columns", { byColumn: true }),
  twoByTwo("l4-2x2-lines", "landscape", "2 × 2, lines under each row", { lines: 0.26 }),
  twoByTwo("l4-2x2-lines-col", "landscape", "2 × 2 down the columns, lines under each row", { lines: 0.26, byColumn: true }),
  T("l4-notes-right", "landscape", "4 stacked, notes column right", bands(4).map(([y, h]) => [0, y, 0.3, h]), [[0.33, 0, 0.67, 1]], { cuts: bandCuts(4, 0, 0.3) }),
];
const BY_ID = new Map(LAYOUT_TEMPLATES.map((t) => [t.id, t]));
export const templateById = (id) => BY_ID.get(id) || null;
/** The cards shown for a choice of 1–4 slides per sheet on a sheet of this orientation. */
export const templatesFor = (per, orientation) => LAYOUT_TEMPLATES.filter((t) => t.slidesPerPage === Number(per) && t.orientation === orientation);
/** The standard N-up grids: 6 and 8 per sheet, 3 × 2 / 2 × 3 and 4 × 2 / 2 × 4 depending on the orientation. */
export function gridShape(per, orientation, rows = 1, cols = 1) {
  const portrait = orientation !== "landscape";
  if (per === "6") return portrait ? [3, 2] : [2, 3];
  if (per === "8") return portrait ? [4, 2] : [2, 4];
  return [rows, cols];
}
/** rows × cols cells with no gap (as the grid always printed), numbered across then down, or down then across. */
function gridTemplate(rows, cols, order, orientation) {
  const boxes = [];
  for (let k = 0; k < rows * cols; k++) {
    const row = order === "vertical" ? k % rows : Math.floor(k / cols);
    const col = order === "vertical" ? Math.floor(k / rows) : k % cols;
    boxes.push([col / cols, row / rows, 1 / cols, 1 / rows]);
  }
  const cuts = [];
  for (let r = 1; r < rows; r++) cuts.push([0, r / rows, 1, r / rows]);
  for (let c = 1; c < cols; c++) cuts.push([c / cols, 0, c / cols, 1]);
  return T(`grid-${rows}x${cols}`, orientation, `${rows} × ${cols} grid`, boxes, [], { cuts, grid: true });
}

/**
 * The chosen template for some settings: a card template for 1–4 per sheet (the remembered choice for that
 * count and orientation, else the first card), a grid for 6, 8 and custom.
 */
export function chosenTemplate(s) {
  const orientation = s.orientation === "landscape" ? "landscape" : "portrait";
  if (["1", "2", "3", "4"].includes(s.perPage)) {
    const t = templateById(s.templates?.[`${s.perPage}-${orientation}`]);
    return t && t.orientation === orientation && t.slidesPerPage === Number(s.perPage) ? t : templatesFor(s.perPage, orientation)[0];
  }
  const [rows, cols] = gridShape(s.perPage, orientation, s.rows, s.cols);
  return gridTemplate(rows, cols, s.order, orientation);
}

/** Everything the preview and the PDF writer need: { template, sheet, per, marginMm, fill, header, cutLines }. */
export function resolveLayout(s, template = chosenTemplate(s)) {
  return {
    template, per: template.slidesPerPage, sheet: sheetSize(s.paper, template.orientation), marginMm: s.margin,
    fill: NOTE_FILLS.includes(s.notesFill) ? s.notesFill : "ruled", header: s.notesHeader !== false, cutLines: !!s.cutLines,
  };
}

/** A normalised box in PDF points (origin bottom-left): { x, y, w, h }. */
export function boxToSheet([x, y, w, h], g) {
  const [W, H] = g.sheet, m = marginPt(g.marginMm);
  const PW = W - 2 * m, PH = H - 2 * m;
  return { x: m + x * PW, y: H - m - (y + h) * PH, w: w * PW, h: h * PH };
}

/** Where slide k of a sheet goes (PDF points, origin bottom-left): { x, y, width, height, box }. */
export function placeOnSheet(k, slideW, slideH, g) {
  const box = boxToSheet(g.template.slideBoxes[k], g);
  const fit = Math.min(box.w / slideW, box.h / slideH);
  const w = slideW * fit, h = slideH * fit;
  const al = g.template.align;
  const y = al === "top" ? box.y + box.h - h : al === "bottom" ? box.y : box.y + (box.h - h) / 2;
  return { k, x: box.x + (box.w - w) / 2, y, width: w, height: h, box };
}

/*
 * Vector shapes, as plain data both the PDF writer and the SVG previews draw. g is the grey level (0 black, 1 white):
 * { t: "line", x1, y1, x2, y2, w, g, dash?, cap? } | { t: "rect", x, y, w, h, lw, g, r? } | { t: "text", x, y, size, g, text }
 */
/** Note zones (border, header, lines or dots) and cut lines: drawn once per sheet. */
export function sheetDecor(g, { mini = false } = {}) {
  const out = [];
  const pad = ZONE_PAD_MM * MM;
  for (const z of g.template.noteZones) {
    const b = boxToSheet(z, g), top = b.y + b.h;
    out.push({ t: "rect", x: b.x, y: b.y, w: b.w, h: b.h, lw: 0.6, g: 0.75, r: 2.5 * MM, zone: true });
    let fillTop = top;
    // a "Notes" header where the zone is big enough to hold one and still leave room to write
    if (g.header && b.h >= 28 * MM && b.w >= 22 * MM) {
      const hh = HEADER_MM * MM;
      out.push({ t: "text", x: b.x + pad, y: top - hh + 2.2 * MM, size: 8, g: 0.42, text: g.template.noteTitle });
      out.push({ t: "line", x1: b.x, y1: top - hh, x2: b.x + b.w, y2: top - hh, w: 0.5, g: 0.75 });
      fillTop = top - hh;
    }
    const x0 = b.x + pad, x1 = b.x + b.w - pad;
    if (g.fill === "ruled") {
      const sp = RULE_MM * MM * (mini ? 3 : 1); // previews draw every third line, so the card still reads at 60 px
      for (let y = fillTop - sp; y >= b.y + pad * 0.6; y -= sp) out.push({ t: "line", x1: x0, y1: y, x2: x1, y2: y, w: 0.45, g: 0.82, fill: true });
    } else if (g.fill === "dots") {
      const sp = DOT_MM * MM * (mini ? 3 : 1);
      const cols = Math.floor((x1 - x0) / sp);
      const dx = x0 + (x1 - x0 - cols * sp) / 2;
      // a zero-length dash with round caps prints as a dot: one short operator per row of dots
      for (let y = fillTop - sp / 2 - pad * 0.4; y >= b.y + pad * 0.6; y -= sp) out.push({ t: "line", x1: dx, y1: y, x2: dx + cols * sp + 0.01, y2: y, w: 1, g: 0.78, dash: [0, sp], cap: "round", fill: true });
    }
  }
  if (g.cutLines) {
    for (const c of g.template.cuts) {
      const a = boxToSheet([c[0], c[1], 0, 0], g), z = boxToSheet([c[2], c[3], 0, 0], g);
      out.push({ t: "line", x1: a.x, y1: a.y, x2: z.x, y2: z.y, w: 0.4, g: 0.76, dash: [3, 3] });
    }
  }
  return out;
}

/** A hairline frame around each slide on sheets with note zones, so a white slide still has an edge. */
export function slotDecor(pl, g) {
  return g.template.hasNotes ? [{ t: "rect", x: pl.x, y: pl.y, w: pl.width, h: pl.height, lw: 0.5, g: 0.82 }] : [];
}

/** SVG path of a rounded rectangle, in a y-down frame whose origin is the rectangle's top-left corner. */
export function roundedRectPath(w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  return `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
}

/** Slides per sheet → sheets and savings, as shown beside the download button. */
export function paperSavings(activeSlides, slidesPerSheet, costPerPage) {
  const per = Math.max(1, slidesPerSheet | 0);
  const sheetsNeeded = Math.ceil(activeSlides / per);
  const sheetsSaved = Math.max(0, activeSlides - sheetsNeeded);
  const percentSaved = activeSlides > 0 ? Math.round((sheetsSaved / activeSlides) * 100) : 0;
  return { sheetsNeeded, sheetsSaved, percentSaved, moneySaved: sheetsSaved * costPerPage };
}

export function isMobileDevice() {
  const ua = navigator.userAgent.toLowerCase();
  if (/android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/.test(ua)) return true;
  if (navigator.maxTouchPoints > 0 && window.innerWidth < 1024) return true;
  return typeof navigator.deviceMemory === "number" && navigator.deviceMemory < 4;
}

/** pdf.js render scale for a given quality slider value (100–300). Long documents render smaller. */
export function renderScale(pageCount, dpi = 200, mobile = false) {
  const d = Math.min(300, Math.max(100, Number(dpi) || 200));
  const s = 1 + ((d - 100) / 200) * (mobile ? 1 : 2);
  if (mobile && pageCount > 150) return Math.max(s * 0.5, 0.75);
  if (mobile && pageCount > 100) return Math.max(s * 0.7, 0.9);
  if (pageCount > 200) return Math.max(s * 0.7, 1);
  if (pageCount > 100) return Math.max(s * 0.85, 1.25);
  return s;
}

export function jpegQuality(dpi = 200) {
  return 0.85 + ((Math.min(300, Math.max(100, Number(dpi) || 200)) - 100) / 200) * 0.1;
}

export function capViewport(w, h) {
  if (w <= MAX_SIDE_PX && h <= MAX_SIDE_PX) return { w: Math.floor(w), h: Math.floor(h), factor: 1 };
  const z = Math.min(MAX_SIDE_PX / w, MAX_SIDE_PX / h);
  return { w: Math.floor(w * z), h: Math.floor(h * z), factor: z };
}

/** "raster" (render + filters) or "vector" (embed original pages, invert via blend mode). */
export function pickPipeline(filters, preserve, hasPageEdits) {
  if (hasPageEdits) return "raster";
  if (filters.length === 0) return "vector";
  if (filters.length === 1 && filters[0] === "invert" && !preserve) return "vector";
  return "raster";
}

export const PRESETS = {
  original: { label: "Original colours", filters: [] },
  color: { label: "Color", filters: ["posterize"] },
  grayscale: { label: "Grayscale", filters: ["posterize", "grayscale"] },
  bw: { label: "Black & White", filters: ["posterize", "grayscale", "threshold"] },
};

export function presetFor(filters) {
  const key = [...filters].sort().join(",");
  for (const [id, p] of Object.entries(PRESETS)) if ([...p.filters].sort().join(",") === key) return id;
  return null;
}

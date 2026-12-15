// Sheet geometry, render scale and encoder settings.

export const MM = 2.83464567; // points per millimetre
export const PAPER = {
  a4: { label: "A4", size: [595.28, 841.89] },
  letter: { label: "Letter", size: [612, 792] },
};
export const MAX_SIDE_PX = 4096;

export const LAYOUTS = [
  { id: "1", label: "1 per page", rows: 1, cols: 1, orientation: "landscape" },
  { id: "2", label: "2 per page", rows: 2, cols: 1, orientation: "portrait" },
  { id: "3", label: "3 per page", rows: 3, cols: 1, orientation: "portrait" },
  { id: "4", label: "4 per page", rows: 4, cols: 1, orientation: "portrait" },
  { id: "4g", label: "4 (2×2)", rows: 2, cols: 2, orientation: "landscape" },
  { id: "6", label: "6 per page", rows: 3, cols: 2, orientation: "portrait" },
  { id: "8", label: "8 per page", rows: 4, cols: 2, orientation: "portrait" },
];

export function sheetSize(paper = "a4", orientation = "portrait") {
  const [w, h] = (PAPER[paper] || PAPER.a4).size;
  return orientation === "landscape" ? [h, w] : [w, h];
}

export function marginPt(mm) {
  const v = Number(mm) || 5;
  return Math.min(10, Math.max(2.5, v)) * MM;
}

/** Position of slide `index` (0-based on its sheet), PDF coordinates (origin bottom-left). */
export function placeSlide(index, slideW, slideH, { sheet, rows, cols, marginMm = 5, order = "horizontal", hAlign = "center", vAlign = "center" }) {
  const [W, H] = sheet;
  const m = marginPt(marginMm);
  const cellW = (W - 2 * m) / cols, cellH = (H - 2 * m) / rows;
  const row = order === "vertical" ? index % rows : Math.floor(index / cols);
  const col = order === "vertical" ? Math.floor(index / rows) : index % cols;
  const fit = Math.min(cellW / slideW, cellH / slideH);
  const w = slideW * fit, h = slideH * fit;
  const ax = hAlign === "left" ? 0 : hAlign === "right" ? cellW - w : (cellW - w) / 2;
  const ay = vAlign === "top" ? cellH - h : vAlign === "bottom" ? 0 : (cellH - h) / 2;
  return { row, col, x: m + col * cellW + ax, y: H - m - (row + 1) * cellH + ay, width: w, height: h, cell: { x: m + col * cellW, y: H - m - (row + 1) * cellH, w: cellW, h: cellH } };
}

// ------------------------------------------------------------------ print layouts
export const LAYOUT_MODES = ["grid", "notes", "practice"];
export const NOTE_STYLES = ["ruled", "dots"];
const NOTE_GREY = 0.8; // #CCCCCC: faint on paper, never louder than pen ink
const RULE_MM = 6.5, DOT_MM = 5;

/**
 * Everything a sheet needs from the layout settings: { mode, sheet, per, rows, cols, ... }.
 * grid: rows × cols slides. notes: 3 or 4 slides down the left, note space on the right.
 * practice: 2 (1 × 2) or 4 (2 × 2) questions, slide on top, rough-work space below.
 */
export function layoutGeometry(s) {
  const mode = LAYOUT_MODES.includes(s.layoutMode) ? s.layoutMode : "grid";
  const sheet = sheetSize(s.paper, s.orientation);
  const base = { mode, sheet, marginMm: s.margin, order: s.order, cutLines: !!s.cutLines };
  if (mode === "notes") {
    const n = s.notesPer === 4 ? 4 : 3;
    return { ...base, per: n, rows: n, cols: 1, noteStyle: NOTE_STYLES.includes(s.noteStyle) ? s.noteStyle : "ruled" };
  }
  if (mode === "practice") {
    const four = s.practicePer === 4;
    return { ...base, per: four ? 4 : 2, rows: 2, cols: four ? 2 : 1 };
  }
  return { ...base, per: s.rows * s.cols, rows: s.rows, cols: s.cols };
}

/** Where slide k of a sheet goes (PDF points, origin bottom-left): { x, y, width, height, row, col, cell, notes? }. */
export function placeOnSheet(k, slideW, slideH, g) {
  if (g.mode === "grid") return placeSlide(k, slideW, slideH, g);
  const [W, H] = g.sheet;
  const m = marginPt(g.marginMm), pad = 2 * MM;
  const PW = W - 2 * m, PH = H - 2 * m;
  if (g.mode === "notes") {
    const bandH = PH / g.rows, leftW = PW * 0.48, rightW = PW * 0.48;
    const cell = { x: m, y: H - m - (k + 1) * bandH, w: PW, h: bandH };
    const fit = Math.min((leftW - 2 * pad) / slideW, (bandH - 2 * pad) / slideH);
    const w = slideW * fit, h = slideH * fit;
    return {
      row: k, col: 0, cell, width: w, height: h,
      x: m + pad + (leftW - 2 * pad - w) / 2, y: cell.y + (bandH - h) / 2,
      notes: { x: m + PW - rightW, y: cell.y + pad, w: rightW, h: bandH - 2 * pad },
    };
  }
  // practice: slide in the top 44% of the cell (top-aligned), the rest left blank for working
  const cellW = PW / g.cols, cellH = PH / g.rows;
  const row = g.cols > 1 && g.order === "vertical" ? k % g.rows : Math.floor(k / g.cols);
  const col = g.cols > 1 && g.order === "vertical" ? Math.floor(k / g.rows) : k % g.cols;
  const cell = { x: m + col * cellW, y: H - m - (row + 1) * cellH, w: cellW, h: cellH };
  const topH = cellH * 0.44;
  const fit = Math.min((cellW - 2 * pad) / slideW, (topH - 2 * pad) / slideH);
  const w = slideW * fit, h = slideH * fit;
  return { row, col, cell, width: w, height: h, x: cell.x + (cellW - w) / 2, y: cell.y + cellH - pad - h, split: cell.y + cellH - topH };
}

/**
 * Vector decoration of one placed slot, as plain shapes both the PDF writer and the preview draw:
 * { t: "line", x1, y1, x2, y2, w, g, dash?, cap? } | { t: "rect", x, y, w, h, lw, g } | { t: "text", x, y, size, g, text }.
 * g is the grey level (0 black, 1 white).
 */
export function slotDecor(pl, g) {
  const out = [];
  const pad = 2 * MM;
  if (g.mode === "notes") {
    out.push({ t: "rect", x: pl.x, y: pl.y, w: pl.width, h: pl.height, lw: 0.5, g: 0.82 });
    const n = pl.notes, top = n.y + n.h;
    if (g.noteStyle === "dots") {
      // a zero-length dash with round caps prints as a dot: one short operator per row of dots
      const sp = DOT_MM * MM;
      const cols = Math.floor(n.w / sp);
      const x0 = n.x + (n.w - cols * sp) / 2;
      for (let y = top - sp / 2; y >= n.y; y -= sp) out.push({ t: "line", x1: x0, y1: y, x2: x0 + cols * sp + 0.01, y2: y, w: 1.1, g: 0.72, dash: [0, sp], cap: "round" });
    } else {
      const sp = RULE_MM * MM;
      for (let y = top - sp; y >= n.y - 0.01; y -= sp) out.push({ t: "line", x1: n.x, y1: y, x2: n.x + n.w, y2: y, w: 0.5, g: NOTE_GREY });
    }
    // which notes belong to which slide: a thin rule under every band but the last
    if (pl.row < g.rows - 1) out.push({ t: "line", x1: pl.cell.x, y1: pl.cell.y, x2: pl.cell.x + pl.cell.w, y2: pl.cell.y, w: 0.6, g: 0.75, dash: g.cutLines ? [3, 3] : null });
    // a hairline between the slide column and the note column
    out.push({ t: "line", x1: n.x - pad, y1: n.y, x2: n.x - pad, y2: top, w: 0.4, g: 0.86 });
  } else if (g.mode === "practice") {
    const c = pl.cell;
    out.push({ t: "line", x1: c.x + pad, y1: pl.split, x2: c.x + c.w - pad, y2: pl.split, w: 0.5, g: NOTE_GREY });
    out.push({ t: "text", x: c.x + pad, y: pl.split - 9, size: 6.5, g: 0.62, text: "Rough work" });
  }
  if (g.cutLines && g.mode !== "notes") {
    const { cell } = pl, dash = [3, 3];
    if (pl.row < g.rows - 1) out.push({ t: "line", x1: cell.x, y1: cell.y, x2: cell.x + cell.w, y2: cell.y, w: 0.4, g: 0.76, dash });
    if (pl.col < g.cols - 1) out.push({ t: "line", x1: cell.x + cell.w, y1: cell.y, x2: cell.x + cell.w, y2: cell.y + cell.h, w: 0.4, g: 0.76, dash });
  }
  return out;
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

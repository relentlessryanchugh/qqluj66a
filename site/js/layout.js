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
  original: { label: "Original", filters: [] },
  color: { label: "Color", filters: ["invert", "posterize"] },
  grayscale: { label: "Grayscale", filters: ["invert", "posterize", "grayscale"] },
  bw: { label: "Black & White", filters: ["invert", "posterize", "grayscale", "threshold"] },
};

export function presetFor(filters) {
  const key = [...filters].sort().join(",");
  for (const [id, p] of Object.entries(PRESETS)) if ([...p.filters].sort().join(",") === key) return id;
  return null;
}

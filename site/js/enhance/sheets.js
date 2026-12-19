// A4 sheet geometry for the Notes Enhancer: layouts, paper patterns, separators and numbers as plain shapes that the
// live preview (canvas) and the PDF writer both draw, so what is shown is what prints. Units are PDF points, origin
// top left. Pure.
import { MM, sheetSize } from "../layout.js?v=2e24e37401";


/** rows: one entry per row, the number of slides in it; share: optional row heights. */
export const LAYOUTS = [
  { id: "1-large", per: 1, label: "1 large", rows: [1] },
  { id: "2-stacked", per: 2, label: "2 stacked", rows: [1, 1] },
  { id: "2-side", per: 2, label: "2 side by side", rows: [2] },
  { id: "3-stacked", per: 3, label: "3 stacked", rows: [1, 1, 1] },
  { id: "3-feature", per: 3, label: "1 large + 2 small", rows: [1, 2], share: [0.62, 0.38] },
  { id: "3-side", per: 3, label: "3 side by side", rows: [3] },
  { id: "4-grid", per: 4, label: "2×2 grid", rows: [2, 2] },
  { id: "4-stacked", per: 4, label: "4 stacked", rows: [1, 1, 1, 1] },
];
export const layoutById = (id) => LAYOUTS.find((l) => l.id === id) || LAYOUTS[0];
/** The layout to start from when the number of slides or the orientation changes. */
export const defaultLayout = (per, orientation) => ({ portrait: { 1: "1-large", 2: "2-stacked", 3: "3-stacked", 4: "4-stacked" }, landscape: { 1: "1-large", 2: "2-side", 3: "3-feature", 4: "4-grid" } })[orientation][per];
/** "2×2", "4×1": rows × columns, for the preview caption. */
export const layoutSize = (l) => `${l.rows.length}×${Math.max(...l.rows)}`;

export const PAPERS = [
  { id: "blank", label: "Blank", note: "Plain" },
  { id: "dots", label: "Dot Grid", note: "5 mm dots", mm: 5 },
  { id: "squared", label: "Squared", note: "5 mm graph", mm: 5 },
  { id: "narrow", label: "Narrow Ruled", note: "6 mm gaps", mm: 6 },
  { id: "wide", label: "Wide Ruled", note: "9 mm gaps", mm: 9 },
];
export const paperById = (id) => PAPERS.find((p) => p.id === id) || PAPERS[0];
export const SEPARATORS = [["none", "None"], ["lines", "Add lines"], ["sharp", "Sharp Border"], ["rounded", "Rounded Border"]];

const NUMBER_MM = 9; // room kept free at the bottom of the sheet for the page number

/** The boxes slides go into on one sheet: [{ x, y, w, h }]. */
export function slideBoxes(s) {
  const [W, H] = sheetSize("a4", s.orientation), layout = layoutById(s.layout);
  const m = s.margin * MM, gap = s.gap * MM, bottom = s.pageNumbers ? Math.max(m, NUMBER_MM * MM) : m;
  const width = W - 2 * m, height = H - m - bottom - gap * (layout.rows.length - 1);
  const out = [];
  let y = m;
  layout.rows.forEach((cols, r) => {
    const h = height * (layout.share ? layout.share[r] : 1 / layout.rows.length);
    const w = (width - gap * (cols - 1)) / cols;
    for (let c = 0; c < cols; c++) out.push({ x: m + c * (w + gap), y, w, h });
    y += h + gap;
  });
  return { W, H, boxes: out };
}

/** Where a slide of size w × h lands in a box: as large as fits, centred. */
export function fit(box, w, h) {
  const k = Math.min(box.w / w, box.h / h);
  return { x: box.x + (box.w - w * k) / 2, y: box.y + (box.h - h * k) / 2, w: w * k, h: h * k };
}

/**
 * The paper pattern over the whole sheet, true to scale: lines { t: "line", x1, y1, x2, y2, w, g } or rows of dots
 * { t: "dots", x, y, step, n, d, g } (g: grey level, 0 black to 1 white).
 */
export function paperShapes(id, W, H) {
  const p = paperById(id), out = [];
  if (!p.mm) return out;
  const step = p.mm * MM;
  if (id === "dots") {
    const n = Math.floor(W / step);
    for (let y = step; y < H - 1; y += step) out.push({ t: "dots", x: (W - (n - 1) * step) / 2, y, step, n, d: 1.1, g: 0.66 });
    return out;
  }
  for (let y = step; y < H - 1; y += step) out.push({ t: "line", x1: 0, y1: y, x2: W, y2: y, w: 0.4, g: 0.8 });
  if (id === "squared") for (let x = step; x < W - 1; x += step) out.push({ t: "line", x1: x, y1: 0, x2: x, y2: H, w: 0.4, g: 0.8 });
  return out;
}

/** Lines between slides, drawn in the middle of the gaps. */
export function separatorLines(s) {
  const { W, boxes } = slideBoxes(s), layout = layoutById(s.layout), out = [], m = s.margin * MM;
  let k = 0;
  layout.rows.forEach((cols) => {
    const b = boxes[k], prev = k ? boxes[k - 1] : null;
    if (prev) { const y = (prev.y + prev.h + b.y) / 2; out.push({ t: "line", x1: m, y1: y, x2: W - m, y2: y, w: 0.8, g: 0.35 }); }
    for (let c = 1; c < cols; c++) { const x = (boxes[k + c - 1].x + boxes[k + c - 1].w + boxes[k + c].x) / 2; out.push({ t: "line", x1: x, y1: b.y, x2: x, y2: b.y + b.h, w: 0.8, g: 0.35 }); }
    k += cols;
  });
  return out;
}

export const cornerRadius = (pl) => Math.min(3.5 * MM, pl.w * 0.05, pl.h * 0.09);

const DIGIT = 0.556; // every Helvetica digit and "#" is 0.556 em wide
/** "#12" on a small white badge in a slide's lower right corner. */
export function slideNumber(pl, n) {
  const text = `#${n}`, size = Math.max(6, Math.min(9, pl.h * 0.05)), w = text.length * DIGIT * size + size * 0.9, h = size * 1.5;
  const x = pl.x + pl.w - w - 3, y = pl.y + pl.h - h - 3;
  return [{ t: "badge", x, y, w, h }, { t: "text", x: x + size * 0.45, y: y + h / 2 + size * 0.35, size, text, g: 0.15 }];
}
/** The sheet's number, centred in the bottom margin. */
export function pageNumber(W, H, n) {
  const text = String(n), size = 9;
  return { t: "text", x: (W - text.length * DIGIT * size) / 2, y: H - 3.6 * MM, size, text, g: 0.3 };
}

export const DEFAULTS = Object.freeze({
  mode: "color", weight: "standard", preserve: true, maskOn: false, masks: [],
  paper: "blank", advanced: false, per: 1, orientation: "portrait", layout: "1-large", margin: 8, gap: 5,
  separator: "none", slideNumbers: false, pageNumbers: false, dpi: 200,
});

/** Saved settings checked field by field, so an old or damaged copy can never break the page. Masks are never saved. */
export function cleanSettings(raw) {
  const s = { ...DEFAULTS, masks: [] }, r = raw && typeof raw === "object" ? raw : {};
  const pick = (key, list) => { if (list.includes(r[key])) s[key] = r[key]; };
  pick("mode", ["color", "gray", "bw"]);
  pick("weight", ["fine", "standard", "deep"]);
  pick("paper", PAPERS.map((p) => p.id));
  pick("per", [1, 2, 3, 4]);
  pick("dpi", [150, 200, 300]);
  pick("orientation", ["portrait", "landscape"]);
  pick("separator", SEPARATORS.map(([v]) => v));
  for (const key of ["preserve", "advanced", "slideNumbers", "pageNumbers"]) if (typeof r[key] === "boolean") s[key] = r[key];
  if (Number.isFinite(r.margin)) s.margin = Math.min(25, Math.max(0, r.margin));
  if (Number.isFinite(r.gap)) s.gap = Math.min(20, Math.max(0, r.gap));
  s.layout = layoutById(r.layout).per === s.per ? layoutById(r.layout).id : defaultLayout(s.per, s.orientation);
  return s;
}

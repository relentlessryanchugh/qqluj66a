// What a sheet looks like around its slides: the paper pattern behind them and the lines between them. Plain shapes
// in PDF points (origin bottom-left, see layout.js), drawn by the PDF writer and by the sheet previews. Pure.
import { MM, boxToSheet, marginPt, sheetDecor } from "./layout.js?v=2b2ac5c1a8";

export const PAPER_STYLES = [
  { id: "blank", label: "Blank" },
  { id: "dots", label: "Dot Grid", mm: 5, note: "Dots every 5 mm" },
  { id: "squared", label: "Squared", mm: 5, note: "5 mm squares" },
  { id: "narrow", label: "Narrow Ruled", mm: 6, note: "Lines every 6 mm" },
  { id: "wide", label: "Wide Ruled", mm: 9, note: "Lines every 9 mm" },
];
export const SEPARATORS = [
  { id: "none", label: "None" },
  { id: "lines", label: "Lines", note: "A line between neighbouring slides" },
  { id: "sharp", label: "Sharp", note: "A border around every slide" },
  { id: "rounded", label: "Rounded", note: "A border with round corners around every slide" },
];

/** The pattern over a whole sheet of W × H points, true to scale from its top edge. */
export function paperShapes(id, W, H) {
  const style = PAPER_STYLES.find((p) => p.id === id), out = [];
  if (!style?.mm) return out;
  const step = style.mm * MM;
  if (id === "dots") {
    const n = Math.floor(W / step), x = (W - (n - 1) * step) / 2;
    // a zero-length dash with round caps prints as a dot: one short operator per row
    for (let y = H - step; y > 1; y -= step) out.push({ t: "line", x1: x, y1: y, x2: x + (n - 1) * step + 0.01, y2: y, w: 1.1, g: 0.66, dash: [0, step], cap: "round", fill: true });
    return out;
  }
  for (let y = H - step; y > 1; y -= step) out.push({ t: "line", x1: 0, y1: y, x2: W, y2: y, w: 0.4, g: 0.8, fill: true });
  if (id === "squared") for (let x = step; x < W - 1; x += step) out.push({ t: "line", x1: x, y1: 0, x2: x, y2: H, w: 0.4, g: 0.8, fill: true });
  return out;
}

/** Below the slides: the paper, then the note spaces. g: from resolveLayout. */
export const sheetUnder = (g) => [...paperShapes(g.paperStyle, ...g.sheet), ...sheetDecor(g)];

/** Above the slides: lines (solid) or cut lines (dashed) in the middle of the gaps. Solid ones do for cutting too. */
export function sheetOver(g) {
  const solid = g.separator === "lines";
  if (!solid && !g.cutLines) return [];
  return g.preset.cuts.map(([x1, y1, x2, y2]) => {
    const a = boxToSheet({ x: x1, y: y1, w: 0, h: 0 }, g), z = boxToSheet({ x: x2, y: y2, w: 0, h: 0 }, g);
    return { t: "line", x1: a.x, y1: a.y, x2: z.x, y2: z.y, ...(solid ? { w: 0.8, g: 0.35, solid: true } : { w: 0.4, g: 0.76, dash: [3, 3] }) };
  });
}

/** "n / total", or just "n", centred in the bottom margin, sized to fit it, so it never touches a slide. n: 0-based. */
export function sheetNumberDecor(g, s, n, total) {
  const m = marginPt(g.marginMm), size = Math.min(8, m * 0.75), text = s.pageNumberStyle === "plain" ? String(n + 1) : `${n + 1} / ${total}`;
  const w = [...text].reduce((sum, c) => sum + (/\d/.test(c) ? 0.556 : 0.278), 0) * size; // Helvetica: digits, space and slash
  const x = (g.sheet[0] - w) / 2, y = (m - 0.718 * size) / 2;
  const out = [{ t: "text", x, y, size, text, g: 0.46 }];
  if (g.paperStyle !== "blank") out.unshift({ t: "rect", x: x - 3, y: y - 1.5, w: w + 6, h: size + 1, g: 1, bg: 1 }); // clear of the paper's lines
  return out;
}

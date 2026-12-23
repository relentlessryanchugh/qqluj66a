// Sheet geometry, render scale and encoder settings.
import { BOOKLET_PRINT, paperSheets, printedSides } from "./booklet.js?v=7ba52ac73e";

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

export const MARGIN_MM = [3, 25]; // most printers cut off anything closer to the edge than 3 mm
export const GAP_MM = [0, 20];
const within = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
export const marginPt = (mm) => within(Number(mm) || 5, MARGIN_MM) * MM;

// ------------------------------------------------------------------ print layouts
/*
 * PRINT_PRESETS is the one list behind the layout cards, the live sheet preview and the PDF writer, so all three
 * always agree. Every box is { x, y, w, h } as fractions (0–1) of the printable area (the sheet inside its
 * margins), measured from the top-left corner. A slide box also carries n, the slide's number on the sheet
 * (1..N, across or down as the preset says). A slide is scaled to fit its box (aspect kept) and pushed toward
 * its note space (`align`), so a slide and its notes sit together. Note zones print as faint vector boxes,
 * rounded or sharp (`boxStyle`), with ruled lines, a dot grid or nothing inside; zones marked `header` get a
 * "Notes" bar when that option is on. `cuts` are where scissors go: dashed lines in the gaps, drawn only with
 * "Cut lines between slides".
 */
export const NOTE_FILLS = ["blank", "ruled", "dots"];
export const PRESET_FILTERS = ["all", "1", "2", "3", "4", "5", "6", "7", "8", "9", "custom"];
const G = 0.025; // automatic gap between neighbouring slides and rows, and beside note zones
const SG = 0.015; // gap between a slide and the strip of lines that belongs to it
const RULE_MM = 6.5, DOT_MM = 5, HEADER_MM = 7, ZONE_PAD_MM = 3, RADIUS_MM = 2.5;
const FULL = { x: 0, y: 0, w: 1, h: 1 };

/**
 * rows × cols slides inside `region`, numbered across (1 2 / 3 4) or down (1 3 / 2 4). Each row can carry a
 * strip of note space below (or above) its slides: `strip` is that strip's share of the row's height.
 * gx, gy: the gaps between columns and rows. regrid(gx, gy) is the same grid with other gaps.
 */
function grid(rows, cols, order = "across", region = FULL, { strip = 0, stripPos = "below", header = false, gx = G, gy = G } = {}) {
  const slideBoxes = [], noteZones = [], cuts = [];
  const regrid = (x, y) => grid(rows, cols, order, region, { strip, stripPos, header, gx: roomy(x, cols, region.w), gy: roomy(y, rows, region.h) });
  const rowH = (region.h - gy * (rows - 1)) / rows, colW = (region.w - gx * (cols - 1)) / cols;
  for (let r = 0; r < rows; r++) {
    const top = region.y + r * (rowH + gy);
    const stripH = strip ? rowH * strip : 0;
    const slideH = strip ? rowH - stripH - SG : rowH;
    const slideY = strip && stripPos === "above" ? top + stripH + SG : top;
    if (strip) noteZones.push({ x: region.x, y: stripPos === "above" ? top : top + rowH - stripH, w: region.w, h: stripH, header });
    for (let c = 0; c < cols; c++) {
      const n = order === "down" ? c * rows + r + 1 : r * cols + c + 1;
      slideBoxes.push({ x: region.x + c * (colW + gx), y: slideY, w: colW, h: slideH, n });
      if (c > 0) { const x = region.x + c * (colW + gx) - gx / 2; cuts.push([x, slideY, x, slideY + slideH]); }
    }
    if (r > 0) { const y = top - gy / 2; cuts.push([region.x, y, region.x + region.w, y]); }
  }
  slideBoxes.sort((a, b) => a.n - b.n);
  return { slideBoxes, noteZones, cuts, regrid };
}
/** A gap, kept small enough that n slides still get half of the room they share. */
const roomy = (gap, n, room) => (n > 1 ? Math.min(gap, room / 2 / (n - 1)) : gap);
/** One large slide with two small ones below it. */
function feature(gx = G, gy = G) {
  const large = (1 - gy) * 0.62, top = large + gy, w = (1 - gx) / 2, h = 1 - top;
  return {
    slideBoxes: [{ x: 0, y: 0, w: 1, h: large, n: 1 }, { x: 0, y: top, w, h, n: 2 }, { x: w + gx, y: top, w, h, n: 3 }],
    cuts: [[0, large + gy / 2, 1, large + gy / 2], [0.5, top, 0.5, 1]], regrid: (x, y) => feature(roomy(x, 2, 1), roomy(y, 2, 1)),
  };
}
/** A single note zone. */
const zone = (x, y, w, h, header = false) => ({ x, y, w, h, header });
/** A column of n slides and a full-height notes column beside it (right or left). */
function sideColumn(n, slideW, notesW, side = "right") {
  const g = grid(n, 1, "across", side === "right" ? { x: 0, y: 0, w: slideW, h: 1 } : { x: 1 - slideW, y: 0, w: slideW, h: 1 });
  g.noteZones.push(side === "right" ? zone(1 - notesW, 0, notesW, 1, true) : zone(0, 0, notesW, 1, true));
  g.align = { x: side === "right" ? "right" : "left", y: "center" };
  return g;
}
/** A row of n slides on top and one wide notes box below. */
function rowAndNotes(n, rowH, notesH) {
  const g = grid(1, n, "across", { x: 0, y: 0, w: 1, h: rowH });
  g.noteZones.push(zone(0, 1 - notesH, 1, notesH, true));
  g.align = { x: "center", y: "bottom" };
  return g;
}
const strips = (rows, cols, order, strip, stripPos = "below") =>
  ({ ...grid(rows, cols, order, FULL, { strip, stripPos }), align: { x: "center", y: stripPos === "above" ? "top" : "bottom" } });

const slug = (s) => s.toLowerCase().replace(/×/g, "x").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** name, subtitle, orientation, order, boxStyle, geometry */
function P(slides, name, subtitle, orientation, order, boxStyle, geo, id = slug(name)) {
  const { slideBoxes, noteZones = [], cuts = [], align = { x: "center", y: "center" }, regrid } = geo;
  return {
    id: `${slides}s-${id}`, slides, badge: `${slides}S`, name, subtitle, orientation, order,
    boxStyle: noteZones.length ? boxStyle : "none", slideBoxes, noteZones, cuts, align, regrid,
    hasNotes: noteZones.length > 0, hasHeader: noteZones.some((z) => z.header),
  };
}
const R = "rounded", S = "sharp", N = "none", PO = "portrait", LA = "landscape";

export const PRINT_PRESETS = [
  // ---- 1 slide
  P(1, "Classic Center", "1×1 · Portrait", PO, "across", N, grid(1, 1)),
  P(1, "Top + Rounded", "1×1 · Notes Box", PO, "across", R, { ...grid(1, 1, "across", { x: 0, y: 0, w: 1, h: 0.36 }), noteZones: [zone(0, 0.4, 1, 0.6, true)], align: { x: "center", y: "bottom" } }),
  P(1, "Top + Sharp", "1×1 · Notes Box", PO, "across", S, { ...grid(1, 1, "across", { x: 0, y: 0, w: 1, h: 0.36 }), noteZones: [zone(0, 0.4, 1, 0.6, true)], align: { x: "center", y: "bottom" } }),
  P(1, "Mid + Rounded", "1×1 · Notes Box", PO, "across", R, { ...grid(1, 1, "across", { x: 0, y: 0.155, w: 1, h: 0.38 }), noteZones: [zone(0, 0.565, 1, 0.28)], align: { x: "center", y: "bottom" } }),
  P(1, "Bottom + Notes", "1×1 · Notes Top", PO, "across", S, { ...grid(1, 1, "across", { x: 0, y: 0.62, w: 1, h: 0.38 }), noteZones: [zone(0, 0, 1, 0.58, true)], align: { x: "center", y: "top" } }),
  P(1, "Full Landscape", "1×1 · Landscape", LA, "across", N, grid(1, 1)),
  P(1, "Top + Notes", "1×1 · L · Round", LA, "across", R, { ...grid(1, 1, "across", { x: 0, y: 0, w: 1, h: 0.76 }), noteZones: [zone(0, 0.8, 1, 0.2)], align: { x: "center", y: "bottom" } }),
  // ---- 2 slides
  P(2, "Stacked Center", "2×1 · Portrait", PO, "across", N, grid(2, 1)),
  P(2, "Top + Rounded", "2×1 · Notes Box", PO, "across", R, strips(2, 1, "across", 0.28)),
  P(2, "Bottom + Sharp", "2×1 · Notes Top", PO, "across", S, strips(2, 1, "across", 0.28, "above")),
  P(2, "Side Notes", "2×1 · L · Round", LA, "across", R, sideColumn(2, 0.48, 0.48, "right")),
  P(2, "Left Sharp Notes", "2×1 · L · Sharp", LA, "across", S, sideColumn(2, 0.48, 0.48, "left")),
  P(2, "Side by Side", "1×2 · Landscape", LA, "across", N, grid(1, 2)),
  P(2, "Row + Combined", "1×2 · L · Round", LA, "across", R, rowAndNotes(2, 0.42, 0.54)),
  P(2, "Wide Notes", "1×2 · P · Round", PO, "across", R, rowAndNotes(2, 0.24, 0.72)),
  // ---- 3 slides
  P(3, "3-Slide Classic", "3×1 · Portrait", PO, "across", N, grid(3, 1)),
  P(3, "1 Large + 2 Small", "1+2 · Portrait", PO, "across", N, feature(), "large-portrait"),
  P(3, "Margin Notes", "3×1 · P · Round", PO, "across", R, sideColumn(3, 0.76, 0.2, "right")),
  P(3, "Left Margin", "3×1 · P · Sharp", PO, "across", S, sideColumn(3, 0.76, 0.2, "left")),
  P(3, "Wide Side Notes", "3×1 · L · Round", LA, "across", R, sideColumn(3, 0.34, 0.62, "right")),
  P(3, "3-Col Strip", "1×3 · Landscape", LA, "across", N, grid(1, 3)),
  P(3, "1 Large + 2 Small", "1+2 · Landscape", LA, "across", N, feature(), "large-landscape"),
  P(3, "Row + Notes", "1×3 · L · Round", LA, "across", R, rowAndNotes(3, 0.3, 0.66)),
  P(3, "Top + Big Notes", "1×3 · P · Round", PO, "across", R, rowAndNotes(3, 0.18, 0.78)),
  // ---- 4 slides
  P(4, "Across Grid", "2×2 · Landscape", LA, "across", N, grid(2, 2, "across")),
  P(4, "Down Grid", "2×2 · L · Down", LA, "down", N, grid(2, 2, "down")),
  P(4, "Across + Notes", "2×2 · L · Round", LA, "across", R, strips(2, 2, "across", 0.26)),
  P(4, "Down + Sharp", "2×2 · L · Sharp", LA, "down", S, strips(2, 2, "down", 0.26)),
  P(4, "Portrait 2×2", "2×2 · Portrait", PO, "across", N, grid(2, 2, "across")),
  P(4, "2×2 + Rounded", "2×2 · P · Round", PO, "across", R, strips(2, 2, "across", 0.45)),
  P(4, "Down + Rounded", "2×2 · P · Down", PO, "down", R, strips(2, 2, "down", 0.45)),
  P(4, "4 Stacked", "4×1 · Portrait", PO, "across", N, grid(4, 1)),
  P(4, "Side Notes", "4×1 · P · Round", PO, "across", R, sideColumn(4, 0.52, 0.45, "right")),
  P(4, "Left Sharp", "4×1 · P · Sharp", PO, "across", S, sideColumn(4, 0.52, 0.45, "left")),
  P(4, "Cornell Column", "4×1 · L · Round", LA, "across", R, sideColumn(4, 0.26, 0.71, "right")),
  // ---- 5 slides
  P(5, "5 Stacked", "5×1 · Portrait", PO, "across", N, grid(5, 1)),
  P(5, "Side Notes", "5×1 · P · Round", PO, "across", R, sideColumn(5, 0.44, 0.53, "right")),
  P(5, "Left Sharp", "5×1 · P · Sharp", PO, "across", S, sideColumn(5, 0.44, 0.53, "left")),
  P(5, "Wide Column", "5×1 · L · Round", LA, "across", R, sideColumn(5, 0.21, 0.76, "right")),
  P(5, "5-Col + Notes", "1×5 · L · Round", LA, "across", R, rowAndNotes(5, 0.22, 0.74)),
  // ---- 6 slides
  P(6, "Across 3×2", "3×2 · Portrait", PO, "across", N, grid(3, 2, "across")),
  P(6, "Down 3×2", "3×2 · P · Down", PO, "down", N, grid(3, 2, "down")),
  P(6, "Across + Notes", "3×2 · P · Round", PO, "across", R, strips(3, 2, "across", 0.3)),
  P(6, "Down + Sharp", "3×2 · P · Sharp", PO, "down", S, strips(3, 2, "down", 0.3)),
  P(6, "Landscape 2×3", "2×3 · Landscape", LA, "across", N, grid(2, 3, "across")),
  P(6, "Row + Rounded", "2×3 · L · Round", LA, "across", R, strips(2, 3, "across", 0.28)),
  P(6, "Side Column", "6×1 · P · Round", PO, "across", R, sideColumn(6, 0.34, 0.63, "right")),
  // ---- 7 slides
  P(7, "7 Stacked", "7×1 · Portrait", PO, "across", N, grid(7, 1)),
  P(7, "Side Notes", "7×1 · P · Round", PO, "across", R, sideColumn(7, 0.34, 0.63, "right")),
  P(7, "Left Sharp", "7×1 · P · Sharp", PO, "across", S, sideColumn(7, 0.34, 0.63, "left")),
  P(7, "Wide Column", "7×1 · L · Round", LA, "across", R, sideColumn(7, 0.18, 0.79, "right")),
  // ---- 8 slides
  P(8, "Portrait 4×2", "4×2 · Portrait", PO, "across", N, grid(4, 2, "across")),
  P(8, "Down 4×2", "4×2 · P · Down", PO, "down", N, grid(4, 2, "down")),
  P(8, "Row + Notes", "4×2 · P · Round", PO, "across", R, strips(4, 2, "across", 0.25)),
  P(8, "Landscape 2×4", "2×4 · Landscape", LA, "across", N, grid(2, 4, "across")),
  P(8, "Top + Rounded", "2×4 · L · Round", LA, "across", R, strips(2, 4, "across", 0.3)),
  // ---- 9 slides
  P(9, "Portrait 3×3", "3×3 · Portrait", PO, "across", N, grid(3, 3, "across")),
  P(9, "3×3 + Notes", "3×3 · P · Round", PO, "across", R, strips(3, 3, "across", 0.3)),
  P(9, "Landscape 3×3", "3×3 · Landscape", LA, "across", N, grid(3, 3, "across")),
  P(9, "Row + Notes", "3×3 · L · Round", LA, "across", R, strips(3, 3, "across", 0.3)),
];
export const DEFAULT_PRESET = "1s-full-landscape";
const BY_ID = new Map(PRINT_PRESETS.map((p) => [p.id, p]));
export const presetById = (id) => BY_ID.get(id) || null;
/** The presets a filter pill shows: all of them, or those for one slide count. A booklet page is always upright. */
export const presetsFor = (filter, booklet = false) => PRINT_PRESETS.filter((p) => (filter === "all" || String(p.slides) === filter) && !(booklet && p.orientation === "landscape"));
/** The preset most like p in the other orientation: the same count, then notes or not, note zones, box style and order. */
export function twinPreset(p, orientation) {
  if (p.orientation === orientation) return p;
  const score = (q) => (q.hasNotes === p.hasNotes) * 8 + (q.noteZones.length === p.noteZones.length) * 4 + (q.boxStyle === p.boxStyle) * 2 + (q.order === p.order);
  return PRINT_PRESETS.filter((q) => q.slides === p.slides && q.orientation === orientation).reduce((best, q) => (!best || score(q) > score(best) ? q : best), null);
}

/** A Custom rows × cols grid, numbered across or down. */
export function customPreset(rows, cols, order, orientation) {
  const g = grid(rows, cols, order === "vertical" || order === "down" ? "down" : "across");
  return { id: "custom", slides: rows * cols, badge: `${rows * cols}S`, name: `${rows} × ${cols} grid`, subtitle: "Custom", orientation, order: order === "vertical" ? "down" : "across", boxStyle: "none", ...g, align: { x: "center", y: "center" }, hasNotes: false, hasHeader: false, custom: true };
}

/** The preset some settings choose: a catalog preset, or the Custom grid. In a booklet a landscape one gives way to its upright twin. */
export function chosenPreset(s) {
  if (s.presetId === "custom") return customPreset(s.rows, s.cols, s.order, s.orientation === "landscape" && !s.booklet ? "landscape" : "portrait");
  const p = presetById(s.presetId) || presetById(DEFAULT_PRESET);
  return s.booklet ? twinPreset(p, "portrait") : p;
}

/** A layout with a gap in mm between its slides, or as designed when there is none (null: automatic). */
function withGap(preset, gap, [W, H], marginMm) {
  if (!Number.isFinite(gap)) return preset;
  const v = within(gap, GAP_MM) * MM, m = 2 * marginPt(marginMm);
  const { slideBoxes, noteZones = [], cuts } = preset.regrid(v / (W - m), v / (H - m));
  return { ...preset, slideBoxes, cuts, noteZones: noteZones.length ? noteZones : preset.noteZones };
}

/**
 * Everything the preview and the PDF writer need: the preset with its boxes, the sheet size and what is drawn on it.
 * booklet: false, or how it is printed. Then sheet is one booklet page, half of paper, the sheet that is printed.
 */
export function resolveLayout(s, preset = chosenPreset(s)) {
  const booklet = s.booklet ? (BOOKLET_PRINT.includes(s.bookletPrint) ? s.bookletPrint : "both") : false;
  const paper = sheetSize(s.paper, booklet ? "landscape" : preset.orientation), sheet = booklet ? [paper[0] / 2, paper[1]] : paper;
  return {
    booklet, paper,
    preset: withGap(preset, s.gap, sheet, s.margin), per: preset.slides, sheet, marginMm: s.margin, paperStyle: s.paperStyle || "blank", separator: s.separator || "none",
    fill: NOTE_FILLS.includes(s.notesFillStyle) ? s.notesFillStyle : "ruled", header: s.showNotesHeader !== false, cutLines: !!s.cutLines,
    slideNums: s.slideNumbers ? { start: Number.isInteger(s.slideNumStart) ? s.slideNumStart : 1, corner: NUM_CORNERS.includes(s.slideNumPos) ? s.slideNumPos : "br", style: NUM_STYLES.includes(s.slideNumStyle) ? s.slideNumStyle : "pill" } : null,
  };
}

/** A normalised box in PDF points (origin bottom-left): { x, y, w, h }. */
export function boxToSheet({ x, y, w, h }, g) {
  const [W, H] = g.sheet, m = marginPt(g.marginMm);
  const PW = W - 2 * m, PH = H - 2 * m;
  return { x: m + x * PW, y: H - m - (y + h) * PH, w: w * PW, h: h * PH };
}

/** Where slide k (0-based) of a sheet goes (PDF points, origin bottom-left): { x, y, width, height, box }. */
export function placeOnSheet(k, slideW, slideH, g) {
  const box = boxToSheet(g.preset.slideBoxes[k], g);
  const fit = Math.min(box.w / slideW, box.h / slideH);
  const w = slideW * fit, h = slideH * fit;
  const { x: ax, y: ay } = g.preset.align;
  const x = ax === "left" ? box.x : ax === "right" ? box.x + box.w - w : box.x + (box.w - w) / 2;
  const y = ay === "top" ? box.y + box.h - h : ay === "bottom" ? box.y : box.y + (box.h - h) / 2;
  return { k, x, y, width: w, height: h, box };
}

/*
 * Vector shapes, as plain data both the PDF writer and the SVG previews draw. g is the grey level (0 black, 1 white):
 * { t: "line", x1, y1, x2, y2, w, g, dash?, cap? } | { t: "rect", x, y, w, h, lw, g, r? } | { t: "text", x, y, size, g, text }
 */
/** Ruled and dotted note space covers the sheet's own paper pattern; blank note space lets it through. */
const noteGround = (g) => (g.fill !== "blank" && g.paperStyle && g.paperStyle !== "blank" ? 1 : undefined);
/** Note zones (border, header, lines or dots): drawn once per sheet. */
export function sheetDecor(g, { mini = false } = {}) {
  const out = [];
  const pad = ZONE_PAD_MM * MM;
  const r = g.preset.boxStyle === "rounded" ? RADIUS_MM * MM : 0;
  for (const z of g.preset.noteZones) {
    const b = boxToSheet(z, g), top = b.y + b.h;
    out.push({ t: "rect", x: b.x, y: b.y, w: b.w, h: b.h, lw: 0.6, g: 0.75, r, bg: noteGround(g), zone: true });
    let fillTop = top;
    // a "Notes" header bar where the zone asks for one and is big enough to hold it and still leave room to write
    if (z.header && g.header && b.h >= 28 * MM && b.w >= 22 * MM) {
      const hh = HEADER_MM * MM;
      out.push({ t: "text", x: b.x + pad, y: top - hh + 2.2 * MM, size: 8, g: 0.42, text: "Notes" });
      out.push({ t: "line", x1: b.x, y1: top - hh, x2: b.x + b.w, y2: top - hh, w: 0.5, g: 0.75 });
      fillTop = top - hh;
    }
    out.push(...noteFill(b, fillTop, g.fill, pad, mini ? 3 : 1));
  }
  return out;
}

/**
 * Ruled lines or a dot grid inside box b (PDF points) below fillTop, kept `pad` clear of the edges so they miss
 * rounded corners. every: draw every nth line or row (the small cards draw every third, so they still read).
 */
function noteFill(b, fillTop, fill, pad, every = 1) {
  const out = [];
  const x0 = b.x + pad, x1 = b.x + b.w - pad;
  if (fill === "ruled") {
    const sp = RULE_MM * MM * every;
    for (let y = fillTop - sp; y >= b.y + pad * 0.6; y -= sp) out.push({ t: "line", x1: x0, y1: y, x2: x1, y2: y, w: 0.45, g: 0.82, fill: true });
  } else if (fill === "dots") {
    const sp = DOT_MM * MM * every;
    const cols = Math.floor((x1 - x0) / sp);
    const dx = x0 + (x1 - x0 - cols * sp) / 2;
    // a zero-length dash with round caps prints as a dot: one short operator per row of dots
    for (let y = fillTop - sp / 2 - pad * 0.4; y >= b.y + pad * 0.6; y -= sp) out.push({ t: "line", x1: dx, y1: y, x2: dx + cols * sp + 0.01, y2: y, w: 1, g: 0.78, dash: [0, sp], cap: "round", fill: true });
  }
  return out;
}

/**
 * A blank note page in a slide's place (pl from placeOnSheet): a faint frame, rounded when the layout's note
 * boxes are, with the sheet's note style inside (blank, ruled lines or a dot grid) at the same spacing as the
 * note zones, so it prints like the rest of the sheet.
 */
export function notePageDecor(pl, g) {
  const b = { x: pl.x, y: pl.y, w: pl.width, h: pl.height };
  const r = g.preset.boxStyle === "rounded" ? Math.min(RADIUS_MM * MM, b.w / 6, b.h / 6) : 0;
  const pad = Math.min(ZONE_PAD_MM * MM, b.w / 8, b.h / 8);
  const [edge] = framed(g) ? slotDecor(pl, g) : [{ t: "rect", x: b.x, y: b.y, w: b.w, h: b.h, lw: 0.6, g: 0.75, r }];
  return [{ ...edge, bg: noteGround(g), zone: true }, ...noteFill(b, b.y + b.h, g.fill, pad)];
}

// ------------------------------------------------------------------ slide numbers
export const NUM_CORNERS = ["tl", "tr", "bl", "br"];
export const NUM_STYLES = ["plain", "pill", "hash"];
const DIGIT_EM = 0.556; // "#" and every digit of Helvetica is 556/1000 em wide, so a number's width is known without the font

/**
 * Slide number n inside a corner of a placed slide (pl from placeOnSheet), sized to the slide.
 * style "plain": grey digits; "pill": dark digits on a small white badge, readable on any slide; "hash": "#12" on one.
 */
export function slideNumberDecor(pl, n, { corner = "br", style = "pill" } = {}) {
  const text = style === "hash" ? `#${n}` : String(n);
  const size = Math.max(5.5, Math.min(9, pl.height * 0.06));
  const pill = style !== "plain";
  const padX = pill ? size * 0.45 : 0;
  const h = pill ? size * 1.4 : size;
  const w = text.length * DIGIT_EM * size + 2 * padX;
  const inset = Math.min(1.5 * MM, pl.width * 0.03, pl.height * 0.03);
  const x = corner[1] === "r" ? pl.x + pl.width - inset - w : pl.x + inset;
  const y = corner[0] === "t" ? pl.y + pl.height - inset - h : pl.y + inset;
  const out = pill ? [{ t: "rect", x, y, w, h, lw: 0.5, g: 0.55, r: h / 2, bg: 1, badge: true }] : [];
  // digits stand about 0.7 em tall on the baseline: centre them in the badge
  out.push({ t: "text", x: x + padX, y: y + (h - 0.7 * size) / 2, size, g: pill ? 0.12 : 0.3, text, num: true });
  return out;
}

const framed = (g) => g.separator === "sharp" || g.separator === "rounded";
/** Radius of a slide's corners: only the Rounded border has any. */
export const cornerRadius = (pl, g) => (g.separator === "rounded" ? Math.min(3.5 * MM, pl.width * 0.05, pl.height * 0.09) : 0);
/** The border around each slide; on sheets with note zones at least a hairline, so a white slide still has an edge. */
export function slotDecor(pl, g) {
  if (framed(g)) return [{ t: "rect", x: pl.x, y: pl.y, w: pl.width, h: pl.height, lw: 1, g: 0.2, r: cornerRadius(pl, g), frame: true }];
  return g.preset.hasNotes ? [{ t: "rect", x: pl.x, y: pl.y, w: pl.width, h: pl.height, lw: 0.5, g: 0.82 }] : [];
}

/** SVG path of a rounded rectangle, in a y-down frame whose origin is the rectangle's top-left corner. */
export function roundedRectPath(w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  return `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
}

/** Slides per page → sheets and savings, as shown beside the download button. A booklet has four pages on a sheet. */
export function paperSavings(activeSlides, slidesPerSheet, costPerPage, slots = activeSlides, booklet = false) {
  const per = Math.max(1, slidesPerSheet | 0);
  const pages = Math.ceil(slots / per); // note pages take slots too, but are not slides that would have been printed
  const sheetsNeeded = paperSheets(pages, booklet);
  // a sheet per slide is what printing without HipedUp would take
  const sheetsSaved = Math.max(0, activeSlides - sheetsNeeded);
  const percentSaved = activeSlides > 0 ? Math.round((sheetsSaved / activeSlides) * 100) : 0;
  // the price is for a printed side: a booklet saves more paper than print
  const printsSaved = Math.max(0, activeSlides - printedSides(pages, booklet));
  return { sheetsNeeded, sheetsSaved, percentSaved, printsSaved, moneySaved: printsSaved * costPerPage };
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

// ------------------------------------------------------------------ print resolution
// The DPI choice is dots per inch on paper: a slide shrunk into an 8-up cell needs far fewer pixels than one
// printed full page, so the render scale follows the size each slide is printed at.
export const QUALITIES = ["medium", "high"];
export const JPEG_QUALITY = { medium: 0.82, high: 0.92 };
const MOBILE_MAX_DPI = 200; // phones stop here to stay within memory

/** Older saves held any value from 100 to 300 (the "Sharpness" slider): the nearest choice. */
export function snapDpi(dpi) {
  const d = Number(dpi);
  if (!Number.isFinite(d)) return 200;
  return d < 175 ? 150 : d < 250 ? 200 : 300;
}

/** The DPI a document is actually built at: long documents and phones are capped to keep memory in check. */
export function effectiveDpi(dpi, pageCount, mobile = false) {
  let d = snapDpi(dpi);
  if (mobile) d = Math.min(d, MOBILE_MAX_DPI);
  if (mobile) return d * (pageCount > 150 ? 0.6 : pageCount > 100 ? 0.8 : 1);
  return d * (pageCount > 200 ? 0.75 : pageCount > 100 ? 0.9 : 1);
}

/**
 * pdf.js render scale (pixels per PDF point) that prints a page of sizePts at `dpi` in slot k of the sheet.
 * A page that would come out smaller than 0.5 px per point is kept at that, so thumbnails of big pages stay legible.
 */
export function exportScale(sizePts, geom, dpi, pageCount, mobile = false, k = 0) {
  const [w, h] = sizePts;
  const pl = placeOnSheet(k % geom.per, w, h, geom);
  return Math.max(0.5, (effectiveDpi(dpi, pageCount, mobile) / 72) * (pl.width / w));
}

/**
 * Black & White looks at a window of pixels around each one. Its size is set for a page rendered at 2 px per point
 * (the old default), so it is scaled to the pixels a page actually has: the same marks are kept at any DPI.
 */
export const inkWindowFor = (base, renderWidth, pageWidthPts) => Math.max(6, Math.round((base * renderWidth) / (2 * pageWidthPts)));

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

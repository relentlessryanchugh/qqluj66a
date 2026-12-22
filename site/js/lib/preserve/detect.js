// Preserve detection: which REGIONS of a page must keep their own look when the page is turned into black on white
// (photos, illustrations, diagrams, tables, boxed questions). Pure: pixels and PDF facts in, plain data out.
//
// Two sources are combined. The PDF's own structure (structure.js) gives exact boxes for embedded images, but an
// exported slide is often one flat image with no structure at all, so the pixels of a small render decide the rest:
//   1. the background is estimated, following gradients, and every pixel that differs from it is ink;
//   2. cells filled with ink (letters are too thin to fill one) are scored on saturation, colour variance, smooth
//      shading and edge directions; high-scoring cells that touch become photos, illustrations or cards;
//   3. outside those, what the ink encloses tells drawings (round or odd shapes), frames and tables (rectangles)
//      from handwriting, which encloses nothing larger than the inside of a letter.
import { PRESERVE_CONFIG } from "./config.js?v=e24992032d";
import { darkMargins } from "../../cutout.js?v=e24992032d";
import { boxArea, isFlattened, overlap } from "./structure.js?v=e24992032d";

const luminance = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const diff = (px, i, r, g, b) => Math.max(Math.abs(px[i] - r), Math.abs(px[i + 1] - g), Math.abs(px[i + 2] - b));

/** The most common colour, pixels near the page edge counting extra: { r, g, b, luminance }. */
export function estimateBackground(px, w, h, cfg = PRESERVE_CONFIG) {
  const count = new Float64Array(4096), sum = new Float64Array(4096 * 3);
  const bx = Math.max(1, Math.round(w * cfg.edgeBand)), by = Math.max(1, Math.round(h * cfg.edgeBand));
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const k = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
    const v = x < bx || y < by || x >= w - bx || y >= h - by ? cfg.edgeWeight : 1;
    count[k] += v; sum[k * 3] += px[i] * v; sum[k * 3 + 1] += px[i + 1] * v; sum[k * 3 + 2] += px[i + 2] * v;
  }
  // a colour on the border of two bins is split between them, so a bin is judged together with its neighbours
  let best = 0, bestN = -1;
  const around = (k, fn) => {
    const r = k >> 8, g = (k >> 4) & 15, b = k & 15;
    for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let db = -1; db <= 1; db++) {
      const R = r + dr, G = g + dg, B = b + db;
      if (R >= 0 && G >= 0 && B >= 0 && R < 16 && G < 16 && B < 16) fn((R << 8) | (G << 4) | B);
    }
  };
  for (let k = 0; k < 4096; k++) {
    if (!count[k]) continue;
    let n = count[k];
    around(k, (q) => { n += count[q]; });
    if (n > bestN) { bestN = n; best = k; }
  }
  let n = 0, r = 0, g = 0, b = 0;
  around(best, (q) => { n += count[q]; r += sum[q * 3]; g += sum[q * 3 + 1]; b += sum[q * 3 + 2]; });
  r /= n; g /= n; b /= n;
  return { r, g, b, luminance: luminance(r, g, b) };
}

/** The background colour of every cell, following slow changes across the page, and how noisy the background is. */
function backgroundField(px, w, h, bg, cfg) {
  const c = cfg.cell, gw = Math.ceil(w / c), gh = Math.ceil(h / c), n = gw * gh;
  const med = new Float32Array(n * 3), flat = new Uint8Array(n), noise = new Float32Array(n), v = [[], [], []];
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const k = gy * gw + gx;
    v[0].length = v[1].length = v[2].length = 0;
    for (let y = gy * c; y < Math.min(h, (gy + 1) * c); y++) for (let x = gx * c; x < Math.min(w, (gx + 1) * c); x++) {
      const i = (y * w + x) * 4;
      v[0].push(px[i]); v[1].push(px[i + 1]); v[2].push(px[i + 2]);
    }
    let spread = 0;
    for (let q = 0; q < 3; q++) {
      v[q].sort((a, b) => a - b);
      const m = v[q][v[q].length >> 1];
      med[k * 3 + q] = m;
      spread = Math.max(spread, v[q][Math.floor(v[q].length * 0.95)] - m, m - v[q][Math.floor(v[q].length * 0.05)]);
    }
    noise[k] = spread;
    if (spread <= cfg.flatSpread) flat[k] = 1;
  }
  const field = new Float32Array(n * 3), state = new Uint8Array(n); // 1 = background, 2 = filled in from its neighbours
  let queue = [];
  for (let k = 0; k < n; k++) {
    if (flat[k] && Math.max(Math.abs(med[k * 3] - bg.r), Math.abs(med[k * 3 + 1] - bg.g), Math.abs(med[k * 3 + 2] - bg.b)) <= cfg.bgTolerance) { state[k] = 1; queue.push(k); }
  }
  const each = (k, fn) => { const x = k % gw, y = (k - x) / gw; if (x) fn(k - 1); if (x < gw - 1) fn(k + 1); if (y) fn(k - gw); if (y < gh - 1) fn(k + gw); };
  for (let head = 0; head < queue.length; head++) {
    const k = queue[head];
    each(k, (q) => {
      if (state[q] || !flat[q]) return;
      if (Math.max(Math.abs(med[q * 3] - med[k * 3]), Math.abs(med[q * 3 + 1] - med[k * 3 + 1]), Math.abs(med[q * 3 + 2] - med[k * 3 + 2])) > cfg.driftTolerance) return;
      state[q] = 1; queue.push(q);
    });
  }
  const levels = queue.map((k) => noise[k]).sort((a, b) => a - b);
  for (const k of queue) for (let q = 0; q < 3; q++) field[k * 3 + q] = med[k * 3 + q];
  if (!queue.length) { for (let k = 0; k < n; k++) { field[k * 3] = bg.r; field[k * 3 + 1] = bg.g; field[k * 3 + 2] = bg.b; } }
  const share = queue.length / n;
  while (queue.length) {
    const next = [];
    for (const k of queue) each(k, (q) => { if (!state[q]) { state[q] = 2; next.push(q); } });
    for (const q of next) {
      let m = 0, r = 0, g = 0, b = 0;
      each(q, (p) => { if (state[p] === 1 || (state[p] === 2 && field[p * 3 + 1])) { m++; r += field[p * 3]; g += field[p * 3 + 1]; b += field[p * 3 + 2]; } });
      field[q * 3] = m ? r / m : bg.r; field[q * 3 + 1] = m ? g / m : bg.g; field[q * 3 + 2] = m ? b / m : bg.b;
    }
    queue = next;
  }
  return { gw, gh, field, share, noise: levels.length ? levels[Math.floor(levels.length * 0.9)] : 0 };
}

/** Connected components of mask === value. eight: diagonal neighbours touch. Calls back with { n, x0, y0, x1, y1, label }. */
function components(mask, w, h, value, eight, labels) {
  const out = [], stack = [];
  for (let s = 0; s < w * h; s++) {
    if (mask[s] !== value || labels[s]) continue;
    const label = out.length + 1, c = { label, n: 0, x0: w, y0: h, x1: 0, y1: 0 };
    labels[s] = label; stack.push(s);
    while (stack.length) {
      const j = stack.pop(), x = j % w, y = (j - x) / w;
      c.n++;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || (!eight && dx && dy)) continue;
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const q = Y * w + X;
        if (mask[q] === value && !labels[q]) { labels[q] = label; stack.push(q); }
      }
    }
    out.push(c);
  }
  return out;
}

/** Pixels whose whole (2r+1)² neighbourhood is ink. */
function solidPixels(ink, w, h, r) {
  const W = w + 1, sum = new Int32Array(W * (h + 1)), out = new Uint8Array(w * h), full = (2 * r + 1) ** 2;
  for (let y = 0; y < h; y++) { let run = 0; for (let x = 0; x < w; x++) { run += ink[y * w + x]; sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + run; } }
  for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) {
    if (sum[(y + r + 1) * W + x + r + 1] - sum[(y - r) * W + x + r + 1] - sum[(y + r + 1) * W + x - r] + sum[(y - r) * W + x - r] === full) out[y * w + x] = 1;
  }
  return out;
}

/**
 * How picture-like one cell is, 0-1, from its solid pixels only: saturation, colour variance, how gradually
 * neighbouring pixels change (shading) and how evenly its edges point in all directions.
 */
export function scoreCell(px, w, h, x0, y0, size, solid, cfg = PRESERVE_CONFIG) {
  let n = 0, sat = 0, r = 0, g = 0, b = 0, rr = 0, gg = 0, bb = 0, soft = 0, steps = 0;
  const dirs = [0, 0, 0, 0];
  for (let y = y0; y < Math.min(h - 1, y0 + size); y++) for (let x = x0; x < Math.min(w - 1, x0 + size); x++) {
    const j = y * w + x;
    if (solid && !solid[j]) continue;
    const i = j * 4, R = px[i], G = px[i + 1], B = px[i + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    n++; sat += mx ? ((mx - mn) / mx) * Math.min(1, mx / 64) : 0; // near-black has no real colour
    r += R; g += G; b += B; rr += R * R; gg += G * G; bb += B * B;
    const l = R + G + B, gx = px[i + 4] + px[i + 5] + px[i + 6] - l, d = i + w * 4, gy = px[d] + px[d + 1] + px[d + 2] - l;
    const m = Math.hypot(gx, gy) / 3;
    steps++;
    if (m >= 1.5 && m <= 20) soft++; // neither flat nor an outline
    if (m > 6) dirs[Math.floor(((Math.atan2(gy, gx) + Math.PI) / Math.PI) * 4 + 0.5) & 3] += m;
  }
  if (!n) return { score: 0, body: 0 };
  const variance = Math.sqrt(Math.max(0, rr / n - (r / n) ** 2, gg / n - (g / n) ** 2, bb / n - (b / n) ** 2));
  const total = dirs[0] + dirs[1] + dirs[2] + dirs[3];
  let even = 0;
  if (total > n) for (const d of dirs) if (d) even -= (d / total) * Math.log2(d / total) / 2;
  const t = cfg.weights;
  const score = t.saturation * Math.min(1, sat / n / cfg.fullSaturation) + t.variance * Math.min(1, variance / cfg.fullVariance)
    + t.smoothness * Math.min(1, soft / steps / cfg.fullSmooth) + t.directions * even;
  return { score, body: n / (size * size), saturation: sat / n, variance, smooth: soft / steps, directions: even };
}

/** A box's dominant colour and how much of the box has it. */
function dominant(px, w, b) {
  const count = new Uint32Array(512), sum = new Float64Array(512 * 3);
  let n = 0;
  for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
    const i = (y * w + x) * 4, k = ((px[i] >> 5) << 6) | ((px[i + 1] >> 5) << 3) | (px[i + 2] >> 5);
    count[k]++; n++; sum[k * 3] += px[i]; sum[k * 3 + 1] += px[i + 1]; sum[k * 3 + 2] += px[i + 2];
  }
  let k = 0;
  for (let q = 1; q < 512; q++) if (count[q] > count[k]) k = q;
  const r = sum[k * 3] / count[k], g = sum[k * 3 + 1] / count[k], bl = sum[k * 3 + 2] / count[k];
  let same = 0;
  for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (diff(px, (y * w + x) * 4, r, g, bl) <= 24) same++;
  return { r, g, b: bl, share: same / n };
}

/** How much of its bounding box a component covers once the holes along each row are filled. */
function rowFill(labels, w, c) {
  let area = 0;
  for (let y = c.y0; y <= c.y1; y++) {
    let a = -1, z = -1;
    for (let x = c.x0; x <= c.x1; x++) if (labels[y * w + x] === c.label) { if (a < 0) a = x; z = x; }
    if (a >= 0) area += z - a + 1;
  }
  return area / ((c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1));
}

/** Enclosed areas large enough to belong to a drawing, a frame or a table, each with the ink that surrounds it. */
function enclosed(ink, w, h, cfg) {
  const side = Math.min(w, h), inkLabels = new Int32Array(w * h), bgLabels = new Int32Array(w * h);
  const strokes = components(ink, w, h, 1, true, inkLabels);
  const out = [];
  for (const c of components(ink, w, h, 0, false, bgLabels)) {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    if (!c.x0 || !c.y0 || c.x1 === w - 1 || c.y1 === h - 1) continue; // open to the page edge
    if (Math.min(bw, bh) < side * cfg.minHole || c.n < w * h * cfg.minHoleArea) continue;
    // the ink just left of its leftmost pixel on some row belongs to the outline
    let owner = 0;
    for (let y = c.y0; y <= c.y1 && !owner; y++) if (bgLabels[y * w + c.x0] === c.label) owner = inkLabels[y * w + c.x0 - 1];
    if (owner) out.push({ ...c, rect: rowFill(bgLabels, w, c) >= cfg.rectangular, stroke: strokes[owner - 1] });
  }
  return out;
}

/** Groups of long horizontal rules that start and end at the same place: tables with no side borders. */
function ruledTables(ink, w, h, cfg) {
  const rules = [];
  // a rule has empty space on both sides; a line of small text, which can run together at this size, does not
  const clear = (x0, x1, y) => {
    let above = 0, below = 0, on = 0;
    for (let x = x0; x < x1; x++) { on += ink[y * w + x]; if (y < 3 || ink[(y - 3) * w + x]) above++; if (y > h - 4 || ink[(y + 3) * w + x]) below++; }
    return on >= (x1 - x0) * cfg.ruleInk && above + below < (x1 - x0) * cfg.ruleClutter;
  };
  for (let y = 1; y < h - 1; y++) {
    let start = -1, gap = 0;
    for (let x = 0; x <= w; x++) {
      if (x < w && ink[y * w + x]) { if (start < 0) start = x; gap = 0; continue; }
      if (start >= 0 && (x === w || ++gap > 2)) {
        const end = x - gap;
        if (end - start >= w * cfg.minRule && clear(start, end, y)) {
          const prev = rules.find((r) => y - r.y1 <= 2 && Math.abs(r.x0 - start) < 6 && Math.abs(r.x1 - end) < 6);
          if (prev) prev.y1 = y; else rules.push({ x0: start, x1: end, y0: y, y1: y });
        }
        start = -1; gap = 0;
      }
    }
  }
  const thin = rules.filter((r) => r.y1 - r.y0 < 4), groups = [];
  if (thin.filter((r) => r.x1 - r.x0 > w * 0.85).length > cfg.notebookRules) return [];
  for (const r of thin) {
    const g = groups.find((q) => Math.abs(q.x0 - r.x0) <= w * cfg.ruleAlign && Math.abs(q.x1 - r.x1) <= w * cfg.ruleAlign && r.y0 - q.y1 < h * 0.3);
    if (g) { g.y1 = r.y1; g.rules++; } else groups.push({ ...r, rules: 1 });
  }
  return groups.filter((g) => g.rules >= cfg.tableRules);
}

/** Vector paths that touch, as one drawing: a table when they line up in rows and columns, else a diagram. */
function vectorGroups(paths, cfg) {
  const gap = cfg.pathGap, left = paths.filter((p) => boxArea(p) < 0.5), out = [];
  while (left.length) {
    const group = [left.pop()];
    const box = { ...group[0] };
    for (let again = true; again;) {
      again = false;
      for (let i = left.length - 1; i >= 0; i--) {
        const p = left[i];
        if (p.x > box.x + box.w + gap || p.x + p.w < box.x - gap || p.y > box.y + box.h + gap || p.y + p.h < box.y - gap) continue;
        const x = Math.min(box.x, p.x), y = Math.min(box.y, p.y);
        box.w = Math.max(box.x + box.w, p.x + p.w) - x; box.h = Math.max(box.y + box.h, p.y + p.h) - y;
        box.x = x; box.y = y;
        group.push(p); left.splice(i, 1); again = true;
      }
    }
    const distinct = (list) => list.sort((a, b) => a - b).filter((v, i) => !i || v - list[i - 1] > 0.008).length;
    const rows = distinct(group.filter((p) => p.h < 0.004 && p.w > 0.02).map((p) => p.y)), cols = distinct(group.filter((p) => p.w < 0.004 && p.h > 0.01).map((p) => p.x));
    if (rows >= cfg.tableRules && cols >= 2) out.push({ ...box, type: "table", confidence: 0.95 });
    else if (group.length >= cfg.minPaths) out.push({ ...box, type: "diagram", confidence: 0.75 });
  }
  return out;
}

/** Shrink a box to the rows and columns that hold ink (it came from whole grid cells). */
function tighten(ink, w, { x0, y0, x1, y1 }) {
  const row = (y) => { let n = 0; for (let x = x0; x <= x1; x++) n += ink[y * w + x]; return n >= 2; };
  const col = (x) => { let n = 0; for (let y = y0; y <= y1; y++) n += ink[y * w + x]; return n >= 2; };
  while (y0 < y1 && !row(y0)) y0++;
  while (y1 > y0 && !row(y1)) y1--;
  while (x0 < x1 && !col(x0)) x0++;
  while (x1 > x0 && !col(x1)) x1--;
  return { x0, y0, x1, y1 };
}

/** A picture's rounded edge fills too little of its outer cells to count there: follow its solid pixels one cell further. */
function reach(solid, w, h, b, cell) {
  const col = (x) => { for (let y = b.y0; y <= b.y1; y++) if (solid[y * w + x]) return true; return false; };
  const row = (y) => { for (let x = b.x0; x <= b.x1; x++) if (solid[y * w + x]) return true; return false; };
  const { x0, y0, x1, y1 } = b;
  while (b.x0 > 0 && b.x0 > x0 - cell && col(b.x0 - 1)) b.x0--;
  while (b.x1 < w - 1 && b.x1 < x1 + cell && col(b.x1 + 1)) b.x1++;
  while (b.y0 > 0 && b.y0 > y0 - cell && row(b.y0 - 1)) b.y0--;
  while (b.y1 < h - 1 && b.y1 < y1 + cell && row(b.y1 + 1)) b.y1++;
  return b;
}

const RANK = { photo: 5, table: 4, illustration: 3, diagram: 2, "question-box": 1 };
/** Merge regions that mostly cover each other; the more specific type and the higher confidence win. */
export function mergeRegions(list, share = PRESERVE_CONFIG.mergeOverlap) {
  const out = list.map((r) => ({ ...r }));
  for (let again = true; again;) {
    again = false;
    outer: for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j];
      // parts of one picture (a head above its shoulders) belong together as soon as they overlap
      const picture = !a.lineArt && !b.lineArt && !a.card && !b.card;
      if (overlap(a, b) <= (picture ? 0 : share * Math.min(boxArea(a), boxArea(b)))) continue;
      const big = boxArea(a) >= boxArea(b) ? a : b, small = big === a ? b : a;
      const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
      // a card or table keeps its type whatever it contains; otherwise the higher rank names the pair
      const type = big.type === "table" || big.card ? big.type : RANK[small.type] > RANK[big.type] && boxArea(small) > boxArea(big) * 0.4 ? small.type : big.type;
      out[i] = { ...big, x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y, type, lineArt: !!(a.lineArt && b.lineArt), confidence: Math.max(a.confidence, b.confidence) };
      out.splice(j, 1);
      again = true;
      break outer;
    }
  }
  return out;
}

const NAMES = { photo: ["photo", "photos"], illustration: ["illustration", "illustrations"], diagram: ["diagram", "diagrams"], table: ["table", "tables"], "question-box": ["framed box", "framed boxes"] };
const describe = (regions) => Object.keys(NAMES).flatMap((t) => {
  const n = regions.filter((r) => r.type === t).length;
  return n ? [`${n} ${NAMES[t][n > 1 ? 1 : 0]}`] : [];
});

/**
 * data: RGBA pixels of the page, width × height (about ANALYSIS_WIDTH across). structure: from readStructure, or null.
 * Returns { pageIndex, isDarkBackground, background, preserved, regions, reasons }. Regions are shares of the page;
 * lineArt marks drawings made only of thin strokes on the page's own background.
 */
export function detectPage({ data: px, width: w, height: h, structure = null, pageIndex = 0 }, config = {}) {
  const cfg = { ...PRESERVE_CONFIG, ...config };
  // pasted cards can cover so much of a dark slide that their paper is its most common colour
  const usual = estimateBackground(px, w, h, cfg), margins = usual.luminance < cfg.darkLuminance ? null : darkMargins(px, w, h);
  const bg = margins ? { ...margins, luminance: luminance(margins.r, margins.g, margins.b) } : usual, side = Math.min(w, h);
  const field = backgroundField(px, w, h, bg, cfg), c = cfg.cell;
  const limit = Math.min(cfg.inkMax, Math.max(cfg.inkMin, field.noise * 2.5 + 5));
  const ink = new Uint8Array(w * h);
  for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, j++) {
    const k = (Math.floor(y / c) * field.gw + Math.floor(x / c)) * 3;
    if (diff(px, j * 4, field.field[k], field.field[k + 1], field.field[k + 2]) > limit) ink[j] = 1;
  }
  const solid = solidPixels(ink, w, h, cfg.bodyRadius), core = solidPixels(ink, w, h, cfg.bodyCore);
  // letters are pale strokes on the slide: kept as they are they would vanish on white paper
  const lettering = (b, least = cfg.minCore) => {
    if (bg.luminance >= cfg.darkLuminance) return false;
    let n = 0;
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) n += core[y * w + x];
    return n < (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1) * least;
  };
  const found = [];
  const add = (b, type, confidence, extra = {}) => found.push({ x: b.x0 / w, y: b.y0 / h, w: (b.x1 - b.x0 + 1) / w, h: (b.y1 - b.y0 + 1) / h, type, confidence, lineArt: false, ...extra });

  // filled shapes
  const { gw, gh } = field, cells = new Uint8Array(gw * gh), score = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const s = scoreCell(px, w, h, gx * c, gy * c, c, solid, cfg), k = gy * gw + gx;
    if (s.body < cfg.minBody) continue;
    cells[k] = 1; score[k] = s.score;
  }
  // light cards on a dark page (pasted book pages) first: each is one region, whatever is printed or drawn on it
  if (bg.luminance < cfg.darkLuminance) {
    const light = new Uint8Array(gw * gh), lightLabels = new Int32Array(gw * gh);
    for (let k = 0; k < gw * gh; k++) {
      const gx = k % gw, gy = (k - gx) / gw;
      let n = 0, all = 0;
      for (let y = gy * c; y < Math.min(h, (gy + 1) * c); y++) for (let x = gx * c; x < Math.min(w, (gx + 1) * c); x++) { const i = (y * w + x) * 4; all++; if (luminance(px[i], px[i + 1], px[i + 2]) > cfg.cardLuminance) n++; }
      if (n >= all * cfg.cardLight) light[k] = 1;
    }
    for (const g of components(light, gw, gh, 1, false, lightLabels)) {
      const cw = g.x1 - g.x0 + 1, ch = g.y1 - g.y0 + 1;
      if (Math.min(cw, ch) * c < side * cfg.minCard || g.n < cw * ch * cfg.cardCover || rowFill(lightLabels, gw, g) < cfg.cardCover) continue;
      const b = tighten(ink, w, { x0: g.x0 * c, y0: g.y0 * c, x1: Math.min(w, (g.x1 + 1) * c) - 1, y1: Math.min(h, (g.y1 + 1) * c) - 1 });
      const d = dominant(px, w, b); // the paper: bright, and most of the card (big bright letters sit on the dark page)
      if (luminance(d.r, d.g, d.b) < cfg.cardLuminance || d.share < cfg.cardPaper) continue;
      add(b, "question-box", 0.9, { card: true, light: Math.max(d.r, d.g, d.b) - Math.min(d.r, d.g, d.b) <= cfg.cardTint }); // (a green leaf is no paper)
      for (let y = Math.max(0, g.y0 - 1); y <= Math.min(gh - 1, g.y1 + 1); y++) for (let x = Math.max(0, g.x0 - 1); x <= Math.min(gw - 1, g.x1 + 1); x++) cells[y * gw + x] = 0;
    }
  }
  const cellLabels = new Int32Array(gw * gh);
  for (const g of components(cells, gw, gh, 1, true, cellLabels)) {
    const b = tighten(ink, w, reach(solid, w, h, { x0: g.x0 * c, y0: g.y0 * c, x1: Math.min(w, (g.x1 + 1) * c) - 1, y1: Math.min(h, (g.y1 + 1) * c) - 1 }, c));
    let visual = 0, sum = 0;
    for (let y = g.y0; y <= g.y1; y++) for (let x = g.x0; x <= g.x1; x++) { const k = y * gw + x; if (cellLabels[k] === g.label && score[k] >= cfg.visualScore) { visual++; sum += score[k]; } }
    if (lettering(b)) continue;
    const fill = rowFill(cellLabels, gw, g), d = dominant(px, w, b);
    const contrast = Math.max(Math.abs(d.r - bg.r), Math.abs(d.g - bg.g), Math.abs(d.b - bg.b));
    const covered = g.n / ((g.x1 - g.x0 + 1) * (g.y1 - g.y0 + 1));
    if (bg.luminance < cfg.darkLuminance && d.share >= cfg.cardFill && luminance(d.r, d.g, d.b) <= bg.luminance) continue; // a black patch painted over something
    if (d.share >= cfg.cardFill && contrast >= cfg.cardContrast && lettering(b, cfg.cardCore)) continue;
    const picture = visual >= cfg.minVisualCells && visual >= g.n * cfg.minVisualShare;
    if (d.share >= cfg.cardFill && contrast >= cfg.cardContrast && g.y1 > g.y0 && fill >= cfg.cardSolid) {
      // a dark panel (a heading's pill, a dark card with bright writing) is converted like the slide it lies on
      add(b, "question-box", Math.min(0.95, 0.55 + d.share * 0.4), { card: true, fill: d, panel: bg.luminance < cfg.darkLuminance && luminance(d.r, d.g, d.b) < cfg.darkPanel });
    } else if (picture) {
      add(b, covered >= cfg.photoFill ? "photo" : "illustration", Math.min(0.97, 0.4 + sum / visual * 0.5 + Math.min(0.2, visual / 200)));
    }
  }

  // line drawings, frames and tables, with what was found above taken out
  const lines = ink.slice();
  for (const r of found) if (!r.card) blank(lines, w, h, r);
  const byStroke = new Map();
  for (const hole of enclosed(lines, w, h, cfg)) {
    if (!byStroke.has(hole.stroke)) byStroke.set(hole.stroke, []);
    byStroke.get(hole.stroke).push(hole);
  }
  for (const [s, holes] of byStroke) {
    const rects = holes.filter((q) => q.rect).length, bh = s.y1 - s.y0 + 1;
    if (rects >= cfg.tableCells && rects >= holes.length * 0.6) add(s, "table", Math.min(0.95, 0.6 + rects * 0.03), { lineArt: true });
    else if (rects === holes.length) { if (bh >= side * cfg.minBox) add(s, "question-box", 0.65, { lineArt: true }); }
    else add(s, "diagram", Math.min(0.9, 0.5 + 0.08 * (holes.length - rects)), { lineArt: true });
  }
  for (const t of ruledTables(lines, w, h, cfg)) add(t, "table", Math.min(0.85, 0.5 + t.rules * 0.05), { lineArt: true });

  // what the PDF says
  const flattened = isFlattened(structure, cfg);
  if (structure && !flattened) for (const b of structure.images) {
    const area = boxArea(b);
    if (area >= cfg.minImage && area < cfg.wholePage) found.push({ ...b, type: "photo", confidence: 0.95, lineArt: false, embedded: true });
  }

  // next to no background at all: a cover slide or a full-page picture, kept as one piece
  let paper = 0;
  for (let j = 0; j < ink.length; j++) if (!ink[j]) paper++;
  // (not pasted light cards that leave little of a dark slide: they are kept, the slide around them turns white)
  const dark = bg.luminance < cfg.darkLuminance, cards = found.reduce((sum, r) => sum + (r.light ? boxArea(r) : 0), 0);
  if (!margins && cards < 0.4 && paper < w * h * cfg.minPaper && found.some((r) => !r.lineArt)) found.push({ x: 0, y: 0, w: 1, h: 1, type: "photo", confidence: 0.6, lineArt: false });

  if (structure && !flattened) for (const t of vectorGroups(structure.paths, cfg)) found.push({ ...t, lineArt: true });

  let regions = found.filter((r) => Math.min(r.w * w, r.h * h) >= side * cfg.minSide && boxArea(r) >= cfg.minArea);
  regions = mergeRegions(regions, cfg.mergeOverlap);
  if (dark && regions.some((r) => r.type === "illustration" && !r.lineArt && !r.card && !r.embedded && boxArea(r) >= cfg.coverArt)) regions = [{ x: 0, y: 0, w: 1, h: 1, type: "illustration", confidence: 0.7, lineArt: false }];
  regions = regions.map((r) => {
    const px0 = (cfg.pad * side) / w, py0 = (cfg.pad * side) / h;
    const x = Math.max(0, r.x - px0), y = Math.max(0, r.y - py0);
    const out = { x, y, w: Math.min(1, r.x + r.w + px0) - x, h: Math.min(1, r.y + r.h + py0) - y, type: r.type, confidence: r.confidence, lineArt: !!r.lineArt };
    if (r.light) out.light = true; // a light card on a dark slide
    else if (r.panel) out.panel = true;
    if ((margins || cards >= 0.4) && !out.lineArt) out.margins = true; // and the slide is dark although most of it is covered
    if (boxArea(out) >= cfg.wholePage && !out.lineArt && !r.card) Object.assign(out, { x: 0, y: 0, w: 1, h: 1 });
    if (structure && !flattened && r.lineArt && structure.paths.filter((p) => boxArea(p) < 0.5 && overlap(p, out) > 0).length >= cfg.minPaths) out.confidence = Math.min(0.97, out.confidence + 0.1);
    for (const key of ["x", "y", "w", "h", "confidence"]) out[key] = Math.round(out[key] * 1e4) / 1e4;
    out.w = Math.min(out.w, 1 - out.x); out.h = Math.min(out.h, 1 - out.y); // rounding never leaves the page
    return out;
  }).sort((a, b) => a.y - b.y || a.x - b.x);

  const reasons = describe(regions);
  if (regions.length && flattened) reasons.push("found in a slide exported as one image");
  return { pageIndex, isDarkBackground: bg.luminance < cfg.darkLuminance, background: { r: Math.round(bg.r), g: Math.round(bg.g), b: Math.round(bg.b) }, backgroundShare: Math.round(field.share * 100) / 100, flattened, preserved: regions.length > 0, regions, reasons };
}

function blank(mask, w, h, r) {
  const x0 = Math.floor(r.x * w), x1 = Math.ceil((r.x + r.w) * w);
  for (let y = Math.floor(r.y * h); y < Math.min(h, Math.ceil((r.y + r.h) * h)); y++) mask.fill(0, y * w + x0, y * w + Math.min(w, x1));
}

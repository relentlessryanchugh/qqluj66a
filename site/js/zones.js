// Page zones for the per-page editor: geometry helpers shared by the UI (app.js) and the export (engine.js).
// A zone is { id, kind, shape, x, y, width, height, points?, page }: kind "protect" | "invert" | "whiteout",
// shape "rectangle" | "ellipse" | "polygon", the box and points as fractions (0–1) of the page as shown,
// page = a page key, or null for every page (Protect only).

export const ZONE_KINDS = ["protect", "invert", "whiteout"];
const ACTION = { protect: "preserve", invert: "invert", whiteout: "erase" };
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** The bounding box of a list of points. */
export function boundsOf(points) {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** A clean copy of a zone (fractions clamped, numbers only), or null when it is not a usable zone. */
export function cleanZone(z) {
  if (!z || !ZONE_KINDS.includes(z.kind)) return null;
  const shape = ["rectangle", "ellipse", "polygon"].includes(z.shape) ? z.shape : "rectangle";
  const out = { id: String(z.id ?? ""), kind: z.kind, shape, page: typeof z.page === "string" ? z.page : null };
  if (z.kind !== "protect" && !out.page) return null; // invert and white-out zones belong to one page
  if (shape === "polygon") {
    const pts = (Array.isArray(z.points) ? z.points : []).map((p) => ({ x: clamp01(+p.x || 0), y: clamp01(+p.y || 0) }));
    if (pts.length < 3) return null;
    return { ...out, points: pts, ...boundsOf(pts) };
  }
  const x = clamp01(+z.x || 0), y = clamp01(+z.y || 0);
  const width = Math.min(1 - x, Math.max(0, +z.width || 0)), height = Math.min(1 - y, Math.max(0, +z.height || 0));
  return width > 0 && height > 0 ? { ...out, x, y, width, height } : null;
}

/**
 * Logo masks: up to MAX_MASKS shapes cleared on every page. { id, kind: "logo", shape, x, y, width, height,
 * points?, ref, track }: the geometry is where the mask sits on page `ref` (the page it was drawn or last
 * moved on); with track on, it follows the logo when it shifts a little on other pages (track.js).
 */
export const MAX_MASKS = 8;
export function cleanMask(m) {
  const z = cleanZone({ ...m, kind: "protect", page: null });
  return z ? { ...z, kind: "logo", page: null, ref: typeof m.ref === "string" ? m.ref : null, track: m.track !== false } : null;
}

/** A mask moved by a tracked shift ({ dx, dy } fractions, or null for none). It may go past the page edge with its logo. */
export function shiftMask(m, s) {
  if (!s || (!s.dx && !s.dy)) return m;
  const moved = { ...m, x: m.x + s.dx, y: m.y + s.dy };
  if (m.shape === "polygon") moved.points = m.points.map((p) => ({ x: p.x + s.dx, y: p.y + s.dy }));
  return moved;
}

/** A mask as an erase region for the worker (percent of the page). */
export function maskRegion(m) {
  return {
    action: "erase", shape: m.shape,
    x: m.x * 100, y: m.y * 100, width: m.width * 100, height: m.height * 100,
    ...(m.shape === "polygon" ? { points: m.points.map((p) => ({ x: p.x * 100, y: p.y * 100 })) } : {}),
  };
}

/** The zones that apply to one page. */
export const zonesOn = (zones, key) => (zones || []).filter((z) => !z.page || z.page === key);

/**
 * One page's zones as the worker's regions (percent of the page). Protect zones only matter when a
 * style changes pixels (withFilters); invert and white-out zones always apply.
 */
export function zoneRegions(zones, key, withFilters = true) {
  return zonesOn(zones, key).filter((z) => withFilters || z.kind !== "protect").map((z) => ({
    action: ACTION[z.kind], shape: z.shape,
    x: z.x * 100, y: z.y * 100, width: z.width * 100, height: z.height * 100,
    ...(z.shape === "polygon" ? { points: z.points.map((p) => ({ x: p.x * 100, y: p.y * 100 })) } : {}),
  }));
}

/** Move a zone by (dx, dy) fractions, kept inside the page. */
export function moveZone(z, dx, dy) {
  dx = Math.min(1 - z.x - z.width, Math.max(-z.x, dx));
  dy = Math.min(1 - z.y - z.height, Math.max(-z.y, dy));
  const moved = { ...z, x: z.x + dx, y: z.y + dy };
  if (z.shape === "polygon") moved.points = z.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  return moved;
}

/** A box or oval as a free shape: 4 corners for a box, 16 points around an oval. */
export function toPolygon(z) {
  if (z.shape === "polygon") return z;
  let points;
  if (z.shape === "ellipse") {
    points = Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      return { x: z.x + z.width / 2 + (Math.cos(a) * z.width) / 2, y: z.y + z.height / 2 + (Math.sin(a) * z.height) / 2 };
    });
  } else points = [{ x: z.x, y: z.y }, { x: z.x + z.width, y: z.y }, { x: z.x + z.width, y: z.y + z.height }, { x: z.x, y: z.y + z.height }];
  return { ...z, shape: "polygon", points };
}

/** Thin a hand-drawn path (Ramer–Douglas–Peucker, tolerance in fractions), at most `max` points. */
export function simplifyPath(points, tol = 0.004, max = 48) {
  if (points.length <= 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const A = points[a], B = points[b];
    const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy);
    let far = -1, dist = tol;
    for (let i = a + 1; i < b; i++) {
      // a loop that ends where it started has no line from A to B: measure from A instead
      const d = len > 1e-6 ? Math.abs(dy * (points[i].x - A.x) - dx * (points[i].y - A.y)) / len : Math.hypot(points[i].x - A.x, points[i].y - A.y);
      if (d > dist) { dist = d; far = i; }
    }
    if (far >= 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  let out = points.filter((_, i) => keep[i]);
  const first = out[0], last = out[out.length - 1];
  if (out.length > 3 && Math.hypot(last.x - first.x, last.y - first.y) < tol) out.pop(); // the shape closes by itself
  if (out.length > max) out = out.filter((_, i) => i % Math.ceil(out.length / max) === 0);
  return out;
}

/**
 * The flat-coloured card a figure sits on, inside part `id` within box `p`, if there is one around the
 * click (cx, cy): the most common colour among cells that differ from the background everywhere, grown
 * over neighbouring cells of that colour; it counts when it spans a third of the box. Null otherwise.
 */
function cardIn(label, gw, gh, c, w, h, p, id, hitsIn, sumR, sumG, sumB, cx, cy) {
  const n = (x, y) => Math.min(c, w - x * c) * Math.min(c, h - y * c);
  const key = new Int32Array(gw * gh).fill(-1), count = new Map();
  for (let y = p.y0; y <= p.y1; y++) for (let x = p.x0; x <= p.x1; x++) {
    const j = y * gw + x, m = n(x, y);
    if (label[j] !== id || hitsIn[j] < m) continue;
    const k = ((sumR[j] / m) >> 4) << 8 | ((sumG[j] / m) >> 4) << 4 | ((sumB[j] / m) >> 4);
    key[j] = k; count.set(k, (count.get(k) || 0) + 1);
  }
  let mode = -1, best = 0;
  for (const [k, v] of count) if (v > best) { best = v; mode = k; }
  const boxCells = (p.x1 - p.x0 + 1) * (p.y1 - p.y0 + 1);
  if (best < 0.3 * boxCells) return null;
  // the card's colour, then every cell of that colour (within a step either way) joined to the biggest run of it
  const same = (j) => {
    const m = n(j % gw, (j / gw) | 0);
    return key[j] >= 0 && Math.abs((sumR[j] / m >> 4) - (mode >> 8)) <= 1 && Math.abs((sumG[j] / m >> 4) - ((mode >> 4) & 15)) <= 1 && Math.abs((sumB[j] / m >> 4) - (mode & 15)) <= 1;
  };
  const seen = new Uint8Array(gw * gh), queue = new Int32Array(boxCells);
  const pieces = [];
  for (let y = p.y0; y <= p.y1; y++) for (let x = p.x0; x <= p.x1; x++) {
    const s0 = y * gw + x;
    if (seen[s0] || !same(s0)) continue;
    const b = { x0: x, y0: y, x1: x, y1: y };
    let head = 0, tail = 0;
    queue[tail++] = s0; seen[s0] = 1;
    while (head < tail) {
      const v = queue[head++], vx = v % gw, vy = (v / gw) | 0;
      if (vx < b.x0) b.x0 = vx; if (vx > b.x1) b.x1 = vx; if (vy < b.y0) b.y0 = vy; if (vy > b.y1) b.y1 = vy;
      for (const u of [vx > p.x0 ? v - 1 : -1, vx < p.x1 ? v + 1 : -1, vy > p.y0 ? v - gw : -1, vy < p.y1 ? v + gw : -1]) {
        if (u >= 0 && !seen[u] && same(u)) { seen[u] = 1; queue[tail++] = u; }
      }
    }
    pieces.push({ ...b, cells: tail });
  }
  // arrows running across the card cut it into pieces: every sizeable piece counts
  const largest = Math.max(0, ...pieces.map((q) => q.cells));
  let card = null, cells = 0;
  for (const q of pieces) {
    if (q.cells < 0.15 * largest) continue;
    cells += q.cells;
    card = card ? { x0: Math.min(card.x0, q.x0), y0: Math.min(card.y0, q.y0), x1: Math.max(card.x1, q.x1), y1: Math.max(card.y1, q.y1) } : { x0: q.x0, y0: q.y0, x1: q.x1, y1: q.y1 };
  }
  if (!card) return null;
  const area = (card.x1 - card.x0 + 1) * (card.y1 - card.y0 + 1);
  // a card: big within the part, mostly its own flat colour, and under the click
  if (area < 0.3 * boxCells || cells < 0.4 * area || cx < card.x0 || cx > card.x1 || cy < card.y0 || cy > card.y1) return null;
  return card;
}

/** The bounds of one labelled part without a long thin strip stuck to one end of it (see `run`), in cells. */
function trimPart(label, gw, p, id, cx, cy) {
  const W = p.x1 - p.x0 + 1, H = p.y1 - p.y0 + 1, col = new Uint32Array(W), row = new Uint32Array(H);
  for (let y = p.y0; y <= p.y1; y++) for (let x = p.x0; x <= p.x1; x++) if (label[y * gw + x] === id) { col[x - p.x0]++; row[y - p.y0]++; }
  // a third of a well-filled line (the 80th percentile, so one full axis line does not set the bar). Only a
  // long thin stretch at either end is cut (over 30 % of the part: a title along the panel's top edge),
  // never the middle and never the end the click is in, so a graph keeps the bare top of its axis.
  const run = (a, at) => {
    const sorted = Float64Array.from(a).sort(), t = sorted[Math.floor(sorted.length * 0.8)] * 0.35;
    let lo = 0, hi = a.length - 1;
    while (lo < a.length && a[lo] < t) lo++;
    while (hi >= 0 && a[hi] < t) hi--;
    if (lo > hi) return [0, a.length - 1];
    return [lo > 0.3 * a.length && at >= lo ? lo : 0, a.length - 1 - hi > 0.3 * a.length && at <= hi ? hi : a.length - 1];
  };
  const [cx0, cx1] = run(col, cx - p.x0), [cy0, cy1] = run(row, cy - p.y0);
  return { x0: p.x0 + cx0, x1: p.x0 + cx1, y0: p.y0 + cy0, y1: p.y0 + cy1 };
}

/**
 * Click to protect: the bounds of the picture or diagram under a click, as fractions of the page, or null.
 * img: the page as rendered (ImageData-like { data, width, height }); (fx, fy): the click in fractions;
 * imageBoxes: where the page paints images, in pixels of img (from pdf.js), tried first.
 * Otherwise the page's background colour is read from its border, pixels that differ from it are
 * marked on a coarse grid, the grid is grown a little so the parts of a diagram join up, and the
 * connected part under the click (or the nearest one) is taken.
 */
export function findObjectBox(img, fx, fy, imageBoxes = []) {
  const { data, width: w, height: h } = img;
  const px = fx * w, py = fy * h;
  // pixel detection pads 5 px to take in soft edges; an image's own bounds are exact (1 px), so a photo
  // on a dark slide does not keep a dark ring of the slide around it
  const asFrac = (x0, y0, x1, y1, pad = 5) => {
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w, x1 + pad); y1 = Math.min(h, y1 + pad);
    return { x: x0 / w, y: y0 / h, width: (x1 - x0) / w, height: (y1 - y0) / h };
  };
  const hits = (imageBoxes || []).filter((b) => px >= b.x0 && px <= b.x1 && py >= b.y0 && py <= b.y1
    && (b.x1 - b.x0) * (b.y1 - b.y0) < 0.9 * w * h && b.x1 - b.x0 > 8 && b.y1 - b.y0 > 8);
  if (hits.length) {
    const b = hits.reduce((s, c) => ((c.x1 - c.x0) * (c.y1 - c.y0) < (s.x1 - s.x0) * (s.y1 - s.y0) ? c : s));
    return { ...asFrac(b.x0, b.y0, b.x1, b.y1, 1), source: "image" };
  }

  // background: one colour per page corner, each the median of the border near it (half of the top or
  // bottom edge and half of a side), blended across the page, so a gradient or vignette slide reads as
  // background and a logo in one corner is outvoted by the rest of that corner's border
  const step = Math.max(1, Math.round((w + h) / 400)), inset = Math.min(3, w >> 3, h >> 3);
  const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  const corner = (cx, cy) => {
    const r = [], g = [], b = [];
    const sample = (x, y) => { const i = (y * w + x) * 4; r.push(data[i]); g.push(data[i + 1]); b.push(data[i + 2]); };
    const ey = cy ? h - 1 - inset : inset, ex = cx ? w - 1 - inset : inset;
    for (let x = cx ? w >> 1 : 0; x < (cx ? w : w >> 1); x += step) sample(x, ey);
    for (let y = cy ? h >> 1 : 0; y < (cy ? h : h >> 1); y += step) sample(ex, y);
    return [med(r), med(g), med(b)];
  };
  const K = [corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1)];

  // coarse grid of cells that hold marks: a cell counts once a few of its pixels differ from the background
  // (one stray pixel of scan noise or JPEG ringing does not), so grain does not join everything up
  const c = Math.max(2, Math.round(w / 400));
  const gw = Math.ceil(w / c), gh = Math.ceil(h / c);
  const hitsIn = new Uint16Array(gw * gh), need = Math.max(2, Math.round(c * c * 0.12));
  const sumR = new Float32Array(gw * gh), sumG = new Float32Array(gw * gh), sumB = new Float32Array(gw * gh);
  const bgRow = new Float32Array(w * 3);
  for (let y = 0; y < h; y++) {
    const row = (y / c | 0) * gw, ty = h > 1 ? y / (h - 1) : 0;
    if (y % c === 0) {
      for (let x = 0; x < w; x++) {
        const tx = w > 1 ? x / (w - 1) : 0;
        for (let k = 0; k < 3; k++) bgRow[x * 3 + k] = (K[0][k] * (1 - tx) + K[1][k] * tx) * (1 - ty) + (K[2][k] * (1 - tx) + K[3][k] * tx) * ty;
      }
    }
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      const q = x * 3;
      const cell = row + (x / c | 0);
      sumR[cell] += data[i]; sumG[cell] += data[i + 1]; sumB[cell] += data[i + 2];
      if (Math.max(Math.abs(data[i] - bgRow[q]), Math.abs(data[i + 1] - bgRow[q + 1]), Math.abs(data[i + 2] - bgRow[q + 2])) > 40) hitsIn[cell]++;
    }
  }
  const ink = new Uint8Array(gw * gh);
  for (let j = 0; j < ink.length; j++) ink[j] = hitsIn[j] >= need ? 1 : 0;
  // grow by R cells (separable square dilation) so lines, labels and arrows of one figure connect
  const R = Math.max(1, Math.round(gw / 110));
  const tmp = new Uint8Array(gw * gh), grown = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    if (!ink[y * gw + x]) continue;
    for (let k = Math.max(0, x - R); k <= Math.min(gw - 1, x + R); k++) tmp[y * gw + k] = 1;
  }
  for (let x = 0; x < gw; x++) for (let y = 0; y < gh; y++) {
    if (!tmp[y * gw + x]) continue;
    for (let k = Math.max(0, y - R); k <= Math.min(gh - 1, y + R); k++) grown[k * gw + x] = 1;
  }

  // label every connected part of the grown grid (4-connected), with its bounds in cells
  const label = new Int32Array(gw * gh).fill(-1), queue = new Int32Array(gw * gh), parts = [];
  for (let s0 = 0; s0 < gw * gh; s0++) {
    if (!grown[s0] || label[s0] >= 0) continue;
    const id = parts.length, b = { x0: gw, y0: gh, x1: -1, y1: -1 };
    let head = 0, tail = 0;
    queue[tail++] = s0; label[s0] = id;
    while (head < tail) {
      const v = queue[head++], x = v % gw, y = (v / gw) | 0;
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      if (x > 0 && grown[v - 1] && label[v - 1] < 0) { label[v - 1] = id; queue[tail++] = v - 1; }
      if (x < gw - 1 && grown[v + 1] && label[v + 1] < 0) { label[v + 1] = id; queue[tail++] = v + 1; }
      if (y > 0 && grown[v - gw] && label[v - gw] < 0) { label[v - gw] = id; queue[tail++] = v - gw; }
      if (y < gh - 1 && grown[v + gw] && label[v + gw] < 0) { label[v + gw] = id; queue[tail++] = v + gw; }
    }
    parts.push(b);
  }
  // start at the clicked cell; on empty space, the smallest part that surrounds the click (a frame or a
  // circle around it), else the nearest marked cell within a short reach
  const sx0 = Math.min(gw - 1, px / c | 0), sy0 = Math.min(gh - 1, py / c | 0);
  const big = 0.85 * gw * gh, size = (p) => (p.x1 - p.x0 + 1) * (p.y1 - p.y0 + 1);
  let start = grown[sy0 * gw + sx0] ? label[sy0 * gw + sx0] : -1;
  if (start < 0) {
    parts.forEach((p, i) => {
      if (p.x0 < sx0 && p.x1 > sx0 && p.y0 < sy0 && p.y1 > sy0 && size(p) < big && (start < 0 || size(p) < size(parts[start]))) start = i;
    });
  }
  if (start < 0) {
    let bestD = Infinity;
    const reach = R * 4;
    for (let y = Math.max(0, sy0 - reach); y <= Math.min(gh - 1, sy0 + reach); y++) {
      for (let x = Math.max(0, sx0 - reach); x <= Math.min(gw - 1, sx0 + reach); x++) {
        const dd = (x - sx0) ** 2 + (y - sy0) ** 2;
        if (grown[y * gw + x] && dd < bestD) { bestD = dd; start = label[y * gw + x]; }
      }
    }
  }
  if (start < 0 || size(parts[start]) > big) return null;
  // the part under the click, then whatever frames it (an outline around a figure) or touches it
  // within a small gap (labels, a caption), until nothing more joins; a part as big as the page never joins
  // A big part can be a figure with something thin stuck to it: a title touching its panel, an arrow
  // running in from the text. Keep the columns and rows the part fills well (around the click), so the
  // box is the figure's and not the title's.
  let seed = parts[start];
  if (size(seed) > 0.25 * gw * gh) seed = trimPart(label, gw, seed, start, sx0, sy0);
  // a figure drawn on its own card (a white panel on a dark slide): the card's edges are the figure's
  const card = cardIn(label, gw, gh, c, w, h, seed, start, hitsIn, sumR, sumG, sumB, sx0, sy0);
  if (card) seed = card;
  // A part outside the box joins only while the box stays near the clicked part's own size (labels, a
  // caption, axis titles), so a diagram set beside bullet points does not pull in the text and the title.
  const box = { ...seed }, gap = R * 2;
  const sw = seed.x1 - seed.x0 + 1, sh = seed.y1 - seed.y0 + 1;
  const lim = { x0: seed.x0 - 0.3 * sw - gap, x1: seed.x1 + 0.3 * sw + gap, y0: seed.y0 - 0.3 * sh - gap, y1: seed.y1 + 0.3 * sh + gap };
  const used = new Uint8Array(parts.length);
  used[start] = 1;
  for (let grew = true; grew;) {
    grew = false;
    parts.forEach((p, i) => {
      if (used[i] || size(p) > big) return;
      const near = p.x0 <= box.x1 + gap && p.x1 >= box.x0 - gap && p.y0 <= box.y1 + gap && p.y1 >= box.y0 - gap;
      if (!near) return;
      const ox = Math.min(p.x1, box.x1) - Math.max(p.x0, box.x0) + 1, oy = Math.min(p.y1, box.y1) - Math.max(p.y0, box.y0) + 1;
      const inside = ox > 0 && oy > 0 && ox * oy >= 0.5 * size(p);
      const frames = p.x0 <= box.x0 && p.x1 >= box.x1 && p.y0 <= box.y0 && p.y1 >= box.y1;
      const close = p.x0 >= lim.x0 && p.x1 <= lim.x1 && p.y0 >= lim.y0 && p.y1 <= lim.y1;
      if (!inside && !frames && !close) return;
      used[i] = 1; grew = true;
      box.x0 = Math.min(box.x0, p.x0); box.y0 = Math.min(box.y0, p.y0); box.x1 = Math.max(box.x1, p.x1); box.y1 = Math.max(box.y1, p.y1);
    });
  }
  const { x0, y0, x1, y1 } = box;
  // undo the growth on each side, then back to pixels
  const bx0 = Math.min(x1, x0 + R) * c, by0 = Math.min(y1, y0 + R) * c;
  const bx1 = Math.max(x0, x1 - R + 1) * c, by1 = Math.max(y0, y1 - R + 1) * c;
  const area = (bx1 - bx0) * (by1 - by0);
  if (area > 0.85 * w * h || area < 0.0015 * w * h) return null;
  return { ...asFrac(bx0, by0, Math.min(w, bx1), Math.min(h, by1)), source: "pixels" };
}

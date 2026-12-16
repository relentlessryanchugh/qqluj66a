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

  // background: the median colour of the page border
  const rs = [], gs = [], bs = [];
  const sample = (x, y) => { const i = (y * w + x) * 4; rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]); };
  const step = Math.max(1, Math.round((w + h) / 400));
  for (let x = 0; x < w; x += step) { sample(x, 0); sample(x, h - 1); }
  for (let y = 0; y < h; y += step) { sample(0, y); sample(w - 1, y); }
  const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  const br = med(rs), bgc = med(gs), bb = med(bs);

  // coarse grid of cells that hold anything other than background
  const c = Math.max(2, Math.round(w / 400));
  const gw = Math.ceil(w / c), gh = Math.ceil(h / c);
  const ink = new Uint8Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const row = (y / c | 0) * gw;
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      if (Math.max(Math.abs(data[i] - br), Math.abs(data[i + 1] - bgc), Math.abs(data[i + 2] - bb)) > 40) ink[row + (x / c | 0)] = 1;
    }
  }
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
  const box = { ...parts[start] }, gap = R * 2;
  const used = new Uint8Array(parts.length);
  used[start] = 1;
  for (let grew = true; grew;) {
    grew = false;
    parts.forEach((p, i) => {
      if (used[i] || (p.x1 - p.x0 + 1) * (p.y1 - p.y0 + 1) > big) return;
      const near = p.x0 <= box.x1 + gap && p.x1 >= box.x0 - gap && p.y0 <= box.y1 + gap && p.y1 >= box.y0 - gap;
      if (!near) return;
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

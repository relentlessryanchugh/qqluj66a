// Logo masks that follow small shifts. Shared by the page (app.js, engine.js) and the filter worker.
//
// Every page is reduced to a small grey image of one fixed size (TRACK_LONG pixels on its long side,
// the size of the page the mask was drawn on). The mask's box on that page is the template; on another
// page the template is searched within ±SEARCH of the page around where it was drawn, using normalised
// cross-correlation. The best match moves the mask; a weak best match leaves it where it was drawn.

export const TRACK_LONG = 512;
export const SEARCH = 0.03;   // search window: ±3 % of the page width and height
export const MIN_SCORE = 0.6; // |correlation| a match needs to count as found
const KEEP_STILL = 0.03;      // prefer no shift when it scores within this much of the best match
const MIN_SPREAD = 4;         // a template flatter than this (grey levels, standard deviation) has nothing to follow

/** The tracking image size (W, H) for a page of w × h. */
export function trackSize(w, h) {
  const k = TRACK_LONG / Math.max(w, h);
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/** Whether a page of w × h can be searched with a template made at W × H (same shape within 3 %). */
export function sameShape(w, h, W, H) {
  return Math.abs((w / h) / (W / H) - 1) <= 0.03;
}

/** RGBA pixels (w × h) as a W × H grey image, each output pixel the mean of the source pixels it covers. */
export function greyImage(data, w, h, W, H) {
  const sum = new Float32Array(W * H), count = new Uint32Array(W * H);
  const colOf = new Uint32Array(w);
  for (let x = 0; x < w; x++) colOf[x] = Math.min(W - 1, Math.floor((x * W) / w));
  for (let y = 0; y < h; y++) {
    const row = Math.min(H - 1, Math.floor((y * H) / h)) * W;
    let i = y * w * 4;
    for (let x = 0; x < w; x++, i += 4) {
      const o = row + colOf[x];
      sum[o] += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      count[o]++;
    }
  }
  const out = new Uint8Array(W * H);
  for (let k = 0; k < out.length; k++) out[k] = count[k] ? Math.round(sum[k] / count[k]) : 255;
  return out;
}

/** The pixel box of a mask (fractions of the page) in a W × H tracking image, at least 4 × 4. */
function pixelBox(m, W, H) {
  const x0 = Math.max(0, Math.floor(m.x * W)), y0 = Math.max(0, Math.floor(m.y * H));
  const x1 = Math.min(W, Math.ceil((m.x + m.width) * W)), y1 = Math.min(H, Math.ceil((m.y + m.height) * H));
  return x1 - x0 >= 4 && y1 - y0 >= 4 ? { x0, y0, w: x1 - x0, h: y1 - y0 } : null;
}

/**
 * The template of a mask: the grey pixels under its box on the page it was drawn on, with the mean taken
 * out and scaled to length 1. Null when the box is too small or too flat to follow (a blank corner).
 */
export function makeTemplate(grey, W, H, mask) {
  const b = pixelBox(mask, W, H);
  if (!b) return null;
  const n = b.w * b.h, data = new Float32Array(n);
  let mean = 0;
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) mean += data[y * b.w + x] = grey[(b.y0 + y) * W + b.x0 + x];
  mean /= n;
  let norm = 0;
  for (let k = 0; k < n; k++) { data[k] -= mean; norm += data[k] * data[k]; }
  if (Math.sqrt(norm / n) < MIN_SPREAD) return null;
  norm = Math.sqrt(norm);
  for (let k = 0; k < n; k++) data[k] /= norm;
  return { W, H, x0: b.x0, y0: b.y0, w: b.w, h: b.h, data };
}

/**
 * Normalised cross-correlation of the template with the window of `grey` whose top-left is (x, y). Near the
 * page edge only the part of the template on the page is compared (at least 70 % of it), so a logo pushed
 * against the edge is still found.
 */
function ncc(grey, W, H, t, x, y) {
  const qa = Math.max(0, -x), qb = Math.min(t.w, W - x), ja = Math.max(0, -y), jb = Math.min(t.h, H - y);
  const n = (qb - qa) * (jb - ja);
  if (qb <= qa || jb <= ja || n < 0.7 * t.w * t.h) return 0;
  const d = t.data;
  let s = 0, s2 = 0, st = 0, ts = 0, ts2 = 0;
  for (let j = ja; j < jb; j++) {
    let i = (y + j) * W + x + qa, k = j * t.w + qa;
    for (let q = qa; q < qb; q++, k++, i++) {
      const g = grey[i], v = d[k];
      s += g; s2 += g * g; st += v * g; ts += v; ts2 += v * v;
    }
  }
  const gVar = s2 - (s * s) / n, tVar = ts2 - (ts * ts) / n;
  // a flat window (spread under 1 grey level) matches nothing
  return gVar > n && tVar > 1e-9 ? (st - (ts * s) / n) / Math.sqrt(gVar * tVar) : 0;
}

/** Scores of every window with its top-left in [xs, xe] × [ys, ye], and the best of them. */
function scan(grey, W, H, t, xs, xe, ys, ye) {
  const cw = xe - xs + 1, scores = new Float32Array(cw * (ye - ys + 1));
  let best = -1, bx = xs, by = ys;
  for (let y = ys; y <= ye; y++) {
    for (let x = xs; x <= xe; x++) {
      const v = Math.abs(ncc(grey, W, H, t, x, y));
      scores[(y - ys) * cw + (x - xs)] = v;
      if (v > best) { best = v; bx = x; by = y; }
    }
  }
  const at = (x, y) => (x < xs || x > xe || y < ys || y > ye ? null : scores[(y - ys) * cw + (x - xs)]);
  return { best, bx, by, at };
}

/** A grey image or template at half size (2 × 2 means), for the coarse search of a big mask. */
function halve(src, w, h) {
  const W = w >> 1, H = h >> 1, out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = 2 * y * w + 2 * x;
    out[y * W + x] = (src[i] + src[i + 1] + src[i + w] + src[i + w + 1]) / 4;
  }
  return { data: out, W, H };
}

const COARSE_AT = 3000; // templates of more pixels are first searched at half size, then refined

/**
 * Where the template sits on a page (its W × H grey image): { dx, dy } as fractions of the page, the match
 * score (0–1) and whether it was found. A light-on-dark copy of a dark-on-light logo matches too.
 */
export function findShift(grey, W, H, t) {
  // one pixel past ±3 %, so a match anywhere within ±3 % is a peak inside the window (see rim below)
  const rx = Math.ceil(SEARCH * W) + 1, ry = Math.ceil(SEARCH * H) + 1;
  let xs = t.x0 - rx, xe = t.x0 + rx, ys = t.y0 - ry, ye = t.y0 + ry;
  const rim = (x, y) => Math.abs(x - t.x0) >= rx || Math.abs(y - t.y0) >= ry;
  if (t.w * t.h > COARSE_AT && t.w >= 16 && t.h >= 16) {
    // a big mask: find the area at half size, then search only around it at full size
    const g = halve(grey, W, H), h = halve(t.data, t.w, t.h);
    const ht = { w: h.W, h: h.H, data: h.data };
    const c = scan(g.data, g.W, g.H, ht, Math.floor(xs / 2), Math.ceil(xe / 2), Math.floor(ys / 2), Math.ceil(ye / 2));
    const cx = 2 * c.bx, cy = 2 * c.by;
    xs = Math.max(xs, cx - 2); xe = Math.min(xe, cx + 2); ys = Math.max(ys, cy - 2); ye = Math.min(ye, cy + 2);
    if (xs > xe || ys > ye) { xs = xe = t.x0; ys = ye = t.y0; }
  }
  const { best, bx, by, at } = scan(grey, W, H, t, xs, xe, ys, ye);
  const still = at(t.x0, t.y0) ?? Math.abs(ncc(grey, W, H, t, t.x0, t.y0));
  if (still >= MIN_SCORE && still >= best - KEEP_STILL) return { dx: 0, dy: 0, score: still, found: true };
  // the best match on the rim of the search window may be the edge of a better one outside it: not found
  if (best < MIN_SCORE || rim(bx, by)) return { dx: 0, dy: 0, score: Math.max(best, still), found: false };
  // a parabola through the best score and its neighbours puts the match between pixels
  const sub = (a, c) => {
    if (a == null || c == null) return 0;
    const den = a - 2 * best + c;
    return den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0;
  };
  const fx = bx + sub(at(bx - 1, by), at(bx + 1, by)), fy = by + sub(at(bx, by - 1), at(bx, by + 1));
  return { dx: (fx - t.x0) / W, dy: (fy - t.y0) / H, score: best, found: true };
}

/**
 * Where each mask goes on one page, from its RGBA pixels: masks [{ shift?, tpl?, track }]. A given shift is
 * used as it is; otherwise a mask with a template is searched for. Returns [{ dx, dy, score, found }] or null
 * per mask (null: the mask stays where it was drawn and nothing was searched).
 */
export function placeMasks(data, w, h, masks) {
  const greys = new Map();
  return (masks || []).map((m) => {
    if (m.shift) return m.shift;
    const t = m.track === false ? null : m.tpl;
    if (!t || !sameShape(w, h, t.W, t.H)) return null;
    const key = `${t.W}x${t.H}`;
    if (!greys.has(key)) greys.set(key, greyImage(data, w, h, t.W, t.H));
    return findShift(greys.get(key), t.W, t.H, t);
  });
}

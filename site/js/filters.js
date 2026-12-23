// Pixel pipeline for PDF page images.
// Works on RGBA Uint8ClampedArray buffers in place. Pure functions, no DOM, so it
// runs in a Web Worker and in Node tests alike.
import { SOLID, cutSolid } from "./cutout.js?v=f1d9b556db";
import { markerBands } from "./marker.js?v=f1d9b556db";
import { placeMasks } from "./track.js?v=f1d9b556db";
import { maskRegion, shiftMask } from "./zones.js?v=f1d9b556db";
import { WEIGHTS, despeckle, evenTints, guardMask, inkWeight, isWhole, keepOnLight, ownTones, paintKept, picturesOf, pixelBox, refineKeep, splitKept, strokeGrow } from "./keep.js?v=f1d9b556db";

export const INK_WINDOW = Object.fromEntries(Object.entries(WEIGHTS).map(([id, w]) => [id, w.window]));

const jround = Math.round;

function makeLut(fn) {
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.min(255, Math.max(0, fn(v)));
  return lut;
}

const GRAY_CURVE = makeLut((v) => (v > 238 ? 255 : jround(210 * Math.pow(v / 238, 1.6))));
const BW_GAMMA = makeLut((v) => jround(255 * Math.pow(v / 255, 0.6)));
const BOOST = makeLut((v) => (v >= 232 ? 255 : jround(215 * Math.pow(v / 232, 1.8))));

const luma8 = (r, g, b) => (r * 77 + g * 150 + b * 29) >> 8;
const luma709 = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// ------------------------------------------------------------------ blank page
export function isBlank(px, w, h) {
  const n = px.length;
  if (n === 0) return true;
  const step = Math.max(4, (Math.floor(n / 480) >> 2) << 2);
  for (let i = 0; i < n; i += step) {
    if (px[i] < 245 || px[i + 1] < 245 || px[i + 2] < 245) return false;
  }
  const limit = Math.max(8, Math.floor(w * h * 2e-4));
  let inked = 0;
  for (let i = 0; i < n; i += 64) {
    if ((px[i] < 240 || px[i + 1] < 240 || px[i + 2] < 240) && ++inked > limit) return false;
  }
  return true;
}

// ------------------------------------------------------------------ light page
/** Share of sampled pixels that must be light for a page to count as already light. */
export const LIGHT_PAGE_SHARE = 0.6;

/** True when most of the page is light (a white-background slide): Smart Invert would turn it dark. */
export function isLightPage(px, w, h) {
  if (!w || !h) return false;
  const sx = Math.max(1, Math.floor(w / 160)), sy = Math.max(1, Math.floor(h / 160));
  let light = 0, total = 0;
  for (let y = 0; y < h; y += sy) {
    for (let x = 0; x < w; x += sx) {
      const i = (y * w + x) * 4;
      if (luma709(px[i], px[i + 1], px[i + 2]) >= 128) light++;
      total++;
    }
  }
  return light >= total * LIGHT_PAGE_SHARE;
}

// ------------------------------------------------------------------ diagram boxes
function lightMap(px, w, h) {
  const out = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const l = luma709(r, g, b);
    const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
    out[j] = l >= 130 || (mx >= 175 && l >= 70) ? 1 : 0;
  }
  return out;
}

function lineRatio(light, w, isCol, idx, start, end) {
  const span = end - start;
  if (span <= 0) return 0;
  const step = Math.max(1, Math.floor(span / 128));
  let hit = 0, total = 0;
  for (let k = start; k < end; k += step) {
    hit += isCol ? light[k * w + idx] : light[idx * w + k];
    total++;
  }
  return total ? hit / total : 0;
}

function exactShape(light, w, h, x0, x1, y0, y1, minW, minH) {
  const bw = x1 - x0, bh = y1 - y0, size = bw * bh;
  if (size <= 0) return null;
  const isDark = (x, y) => light[(y0 + y) * w + x0 + x] === 0;
  const keep = new Uint8Array(size).fill(1);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  const seed = (x, y) => {
    const k = y * bw + x;
    if (keep[k] === 1 && isDark(x, y)) { keep[k] = 0; queue[tail++] = k; }
  };
  for (let x = 0; x < bw; x++) { seed(x, 0); if (bh > 1) seed(x, bh - 1); }
  for (let y = 1; y < bh - 1; y++) { seed(0, y); if (bw > 1) seed(bw - 1, y); }
  if (tail === 0) return { minX: x0, maxX: x1, minY: y0, maxY: y1 };
  while (head < tail) {
    const k = queue[head++], x = k % bw, y = (k - x) / bw;
    if (x > 0) seed(x - 1, y);
    if (x + 1 < bw) seed(x + 1, y);
    if (y > 0) seed(x, y - 1);
    if (y + 1 < bh) seed(x, y + 1);
  }
  let mnx = bw, mxx = -1, mny = bh, mxy = -1, area = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (keep[y * bw + x] === 1) {
        area++;
        if (x < mnx) mnx = x; if (x > mxx) mxx = x;
        if (y < mny) mny = y; if (y > mxy) mxy = y;
      }
    }
  }
  if (mxx < mnx || mxy < mny) return null;
  const sw = mxx - mnx + 1, sh = mxy - mny + 1;
  if (sw < minW || sh < minH || area < Math.max(80, jround(w * h * 0.001))) return null;
  const box = { minX: x0 + mnx, maxX: x0 + mnx + sw, minY: y0 + mny, maxY: y0 + mny + sh };
  if (sw * sh - area === 0) return box;
  const mask = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) mask.set(keep.subarray((mny + y) * bw + mnx, (mny + y) * bw + mnx + sw), y * sw);
  box.mask = mask;
  return box;
}

function refineBox(light, w, h, x0, x1, y0, y1, cellW, cellH) {
  let t = Math.max(0, x0), f = Math.min(w, x1), s = Math.max(0, y0), e = Math.min(h, y1);
  const reachX = Math.max(6, Math.ceil(cellW * 2)), reachY = Math.max(6, Math.ceil(cellH * 2));
  const LIM = 0.025;
  const col = (c) => lineRatio(light, w, true, c, s, e);
  const row = (r) => lineRatio(light, w, false, r, t, f);
  for (let pass = 0; pass < 2; pass++) {
    if (f - t < 4 || e - s < 4) return null;
    if (col(t) < LIM) { const stop = Math.min(f - 2, t + reachX); while (t < stop && col(t) < LIM) t++; }
    else { const stop = Math.max(0, t - reachX); while (t > stop && col(t - 1) >= LIM) t--; }
    if (f > t + 1 && col(f - 1) < LIM) { const stop = Math.max(t + 2, f - reachX); while (f > stop && col(f - 1) < LIM) f--; }
    else { const stop = Math.min(w, f + reachX); while (f < stop && col(f) >= LIM) f++; }
    if (f - t < 4) return null;
    if (row(s) < LIM) { const stop = Math.min(e - 2, s + reachY); while (s < stop && row(s) < LIM) s++; }
    else { const stop = Math.max(0, s - reachY); while (s > stop && row(s - 1) >= LIM) s--; }
    if (e > s + 1 && row(e - 1) < LIM) { const stop = Math.max(s + 2, e - reachY); while (e > stop && row(e - 1) < LIM) e--; }
    else { const stop = Math.min(h, e + reachY); while (e < stop && row(e) >= LIM) e++; }
  }
  const minW = Math.max(12, jround(w * 0.03)), minH = Math.max(12, jround(h * 0.03));
  if (f - t < minW || e - s < minH) return null;
  return exactShape(light, w, h, t, f, s, e, minW, minH);
}

/** Light boxes (textbook figures, white panels) that Smart Invert should leave as they are. */
export function findDiagramRegions(px, w, h) {
  if (!w || !h) return [];
  const cols = 80, rows = Math.max(1, jround(cols * (h / w)));
  const cw = w / cols, ch = h / rows;
  const grid = new Uint8Array(cols * rows);
  for (let a = 0; a < rows; a++) {
    const y0 = Math.floor(a * ch), y1 = Math.min(h, Math.floor((a + 1) * ch));
    const sy = Math.max(1, Math.floor((y1 - y0) / 4));
    for (let m = 0; m < cols; m++) {
      const x0 = Math.floor(m * cw), x1 = Math.min(w, Math.floor((m + 1) * cw));
      const sx = Math.max(1, Math.floor((x1 - x0) / 4));
      let sum = 0, n = 0;
      for (let y = y0; y < y1; y += sy) {
        for (let x = x0; x < x1; x += sx) {
          const i = (y * w + x) * 4;
          sum += luma709(px[i], px[i + 1], px[i + 2]);
          n++;
        }
      }
      grid[a * cols + m] = n && sum / n > 150 ? 1 : 0;
    }
  }
  const seen = new Uint8Array(cols * rows);
  const regions = [];
  let light = null;
  for (let a = 0; a < rows; a++) {
    for (let m = 0; m < cols; m++) {
      const start = a * cols + m;
      if (grid[start] !== 1 || seen[start]) continue;
      const stack = [start];
      seen[start] = 1;
      let count = 0, minX = m, maxX = m, minY = a, maxY = a;
      while (stack.length) {
        const k = stack.pop(), x = k % cols, y = (k - x) / cols;
        count++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
          const nk = ny * cols + nx;
          if (grid[nk] === 1 && !seen[nk]) { seen[nk] = 1; stack.push(nk); }
        }
      }
      const bw = maxX - minX + 1, bh = maxY - minY + 1;
      if (!(bw >= 5 && bh >= 5 && count >= 20 && count / (bw * bh) >= 0.45)) continue;
      if (bw >= cols - 2 && bh >= rows - 2) continue;
      light ??= lightMap(px, w, h);
      const box = refineBox(light, w, h, jround(minX * cw), Math.min(w, jround((maxX + 1) * cw)),
        jround(minY * ch), Math.min(h, jround((maxY + 1) * ch)), cw, ch);
      if (box) regions.push(box);
    }
  }
  return regions;
}

function regionMask(w, h, regions) {
  if (!regions.length) return null;
  const mask = new Uint8Array(w * h);
  for (const r of regions) {
    const rw = r.maxX - r.minX;
    const x0 = Math.max(0, r.minX), y0 = Math.max(0, r.minY), x1 = Math.min(w, r.maxX), y1 = Math.min(h, r.maxY);
    for (let y = y0; y < y1; y++) {
      if (r.mask) {
        for (let x = x0; x < x1; x++) if (r.mask[(y - r.minY) * rw + (x - r.minX)] === 1) mask[y * w + x] = 1;
      } else mask.fill(1, y * w + x0, y * w + x1);
    }
  }
  return mask;
}

// ------------------------------------------------------------------ background model
// Colour maths in full-range YCbCr (BT.601). It is a linear transform of the sRGB values a
// rasterizer blends, so anti-aliased mixes of text and background stay straight lines in it.
const toY = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const CB = 0.564, CR = 0.713;

/** Width of the copy the page is analysed on (background, pictures): the same shapes at any render size. */
const ANALYSIS_W = 640;
/** An area-averaged copy of the page, ANALYSIS_W wide (each output pixel is the mean of the pixels it covers). */
function analysisCopy(px, w, h, W = ANALYSIS_W) {
  const H = Math.max(1, Math.round((W * h) / w));
  const sx = w / W, sy = h / H;
  // separable box filter with fractional edges: rows first into a float buffer, then columns
  const span = (n, s, i) => { const a = i * s, b = a + s; return [a, b, Math.floor(a), Math.min(n, Math.ceil(b))]; };
  // the source columns each output column covers, with their weights (row by row: memory order)
  const from = [], wt = [];
  for (let X = 0; X < W; X++) {
    const [a, b, i0, i1] = span(w, sx, X);
    for (let i = i0; i < i1; i++) { const f = Math.min(b, i + 1) - Math.max(a, i); if (f > 0) { from.push(i, X); wt.push(f); } }
  }
  const tmp = new Float32Array(W * h * 3), m = wt.length;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4, out = y * W * 3;
    for (let t = 0; t < m; t++) {
      const p = row + from[2 * t] * 4, q = out + from[2 * t + 1] * 3, f = wt[t];
      tmp[q] += px[p] * f; tmp[q + 1] += px[p + 1] * f; tmp[q + 2] += px[p + 2] * f;
    }
  }
  const acc = new Float32Array(W * 3), out = new Uint8ClampedArray(W * H * 4);
  for (let Y = 0; Y < H; Y++) {
    const [a, b, j0, j1] = span(h, sy, Y);
    acc.fill(0);
    for (let j = j0; j < j1; j++) {
      const f = (Math.min(b, j + 1) - Math.max(a, j)) / (sx * sy);
      if (f <= 0) continue;
      for (let q = 0, t = j * W * 3; q < W * 3; q++) acc[q] += tmp[t + q] * f;
    }
    for (let X = 0; X < W; X++) {
      const o = (Y * W + X) * 4;
      out[o] = acc[X * 3]; out[o + 1] = acc[X * 3 + 1]; out[o + 2] = acc[X * 3 + 2]; out[o + 3] = 255;
    }
  }
  return { px: out, w: W, h: H };
}

/**
 * The slide's own background colour, estimated on a coarse grid so gradients, vignettes and
 * coloured themes (purple, navy, chalkboard green, maroon) are each measured where they are.
 * Per cell: the mean colour around the 25th luma percentile when it is a flat, dark majority.
 * Cells that disagree with their neighbours (highlighter bars, pictures, light boxes) are
 * rejected and filled from the cells around them. pictures: boxes (shares of the page) the detector found: a dark
 * shirt in one is no background. Returns null when nothing looks like background.
 */
export function backgroundModel(px, w, h, pictures = null) {
  if (!w || !h) return null;
  // measured on a copy of a fixed size, so the preview and every export layout get the same model
  if (w >= 480 && w !== ANALYSIS_W) {
    const a = analysisCopy(px, w, h), m = backgroundModel(a.px, a.w, a.h, pictures);
    if (m) { a.cw = m.cw; a.ch = m.ch; m.cw *= w / a.w; m.ch *= h / a.h; m.small = a; }
    return m;
  }
  // a fixed grid (cells of the same share of the page at any render size), so the preview, a 1-up and an 8-up
  // export all measure the same background and find the same pictures; tiny renders use cells of 10 px
  const gw = w >= 480 ? 48 : Math.max(4, Math.round(w / 10)), gh = Math.max(3, Math.round((gw * h) / w));
  const cw = w / gw, ch = h / gh, n = gw * gh;
  const Y = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n), ok = new Uint8Array(n);
  const hist = new Uint32Array(64);
  const cap = 4096, sY = new Float32Array(cap), sU = new Float32Array(cap), sV = new Float32Array(cap);
  for (let gy = 0; gy < gh; gy++) {
    const y0 = Math.floor(gy * ch), y1 = Math.min(h, Math.floor((gy + 1) * ch));
    for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor(gx * cw), x1 = Math.min(w, Math.floor((gx + 1) * cw));
      const step = Math.max(1, Math.floor(Math.min(x1 - x0, y1 - y0) / 14));
      hist.fill(0);
      let k = 0;
      for (let y = y0; y < y1 && k < cap; y += step) {
        for (let x = x0; x < x1 && k < cap; x += step) {
          const i = (y * w + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2], l = toY(r, g, b);
          sY[k] = l; sU[k] = CB * (b - l); sV[k] = CR * (r - l);
          hist[Math.min(63, l >> 2)]++;
          k++;
        }
      }
      const c = gy * gw + gx;
      if (!k) continue;
      let cum = 0, bin = 0;
      while (bin < 63 && cum + hist[bin] < k * 0.25) cum += hist[bin++];
      const p25 = bin * 4 + 2;
      let m = 0, sy = 0, su = 0, sv = 0;
      for (let s = 0; s < k; s++) if (Math.abs(sY[s] - p25) <= 10) { m++; sy += sY[s]; su += sU[s]; sv += sV[s]; }
      if (!m) continue;
      Y[c] = sy / m; U[c] = su / m; V[c] = sv / m;
      ok[c] = m >= k * 0.3 && Y[c] < 150 ? 1 : 0;
    }
  }
  // reject cells that disagree with the median of their valid neighbours (5 x 5)
  const reject = new Uint8Array(n), ny = [], nu = [], nv = [];
  const med = (a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const c = gy * gw + gx;
      if (!ok[c]) continue;
      ny.length = nu.length = nv.length = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const x = gx + dx, y = gy + dy;
          if ((dx || dy) && x >= 0 && y >= 0 && x < gw && y < gh && ok[y * gw + x]) { const d = y * gw + x; ny.push(Y[d]); nu.push(U[d]); nv.push(V[d]); }
        }
      }
      if (ny.length >= 4 && (Math.abs(Y[c] - med(ny)) > 14 || Math.abs(U[c] - med(nu)) > 10 || Math.abs(V[c] - med(nv)) > 10)) reject[c] = 1;
    }
  }
  // a patch of flat cells that differs sharply from the page's own background is a coloured fill too (the dark
  // green inside a drawn cell, a dark panel), even when it is big enough to agree with its own neighbours. A
  // vignette or a gradient changes gradually at its border, a fill steps
  {
    const gy = [], gu = [], gv = [];
    for (let c = 0; c < n; c++) if (ok[c] && !reject[c]) { gy.push(Y[c]); gu.push(U[c]); gv.push(V[c]); }
    if (gy.length >= 8) {
      const mY = med(gy), mU = med(gu), mV = med(gv);
      // on a near-black slide a flat dark grey (a charcoal shirt, luma ~35) already stands well apart
      const gapY = mY < 16 ? 22 : 35;
      const odd = (c) => ok[c] && !reject[c] && (Math.abs(Y[c] - mY) > gapY || Math.hypot(U[c] - mU, V[c] - mV) > 20);
      const comp = new Int32Array(n).fill(-1), list = [];
      const huePatches = [];
      for (let s0 = 0; s0 < n; s0++) {
        if (comp[s0] !== -1 || !odd(s0)) continue;
        list.length = 0; list.push(s0); comp[s0] = s0;
        for (let q = 0; q < list.length; q++) {
          const c = list[q], x = c % gw, y = (c - x) / gw;
          for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
            if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
            const d = ny * gw + nx;
            if (comp[d] === -1 && odd(d)) { comp[d] = s0; list.push(d); }
          }
        }
        if (list.length >= n * 0.15) continue;
        let step = 0, edges = 0, around = 0;
        for (const c of list) {
          const x = c % gw, y = (c - x) / gw;
          for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
            if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
            const d = ny * gw + nx;
            if (comp[d] === s0) continue;
            around++;
            if (!ok[d] || reject[d]) continue;
            step += Math.abs(Y[c] - Y[d]) + Math.hypot(U[c] - U[d], V[c] - V[d]); edges++;
          }
        }
        // a patch of another hue set mostly in content (the green inside a drawn cell) is a fill; patches of a
        // textured coloured background sit among background cells
        const pu = med(list.map((c) => U[c])), pv = med(list.map((c) => V[c]));
        if (Math.hypot(pu - mU, pv - mV) > 20 && edges < around * 0.5) { huePatches.push({ cells: list.slice(), pu, pv }); continue; }
        // no background beside it at all: enclosed by a picture or a panel (a dark shirt inside a photo)
        if (!edges || step / edges > 30) for (const c of list) reject[c] = 1;
      }
      // ...unless that hue covers much of the page altogether: a textured coloured background broken into
      // patches by its own texture (a red cover slide) is the slide's background
      for (const p of huePatches) {
        let total = 0;
        for (const q of huePatches) {
          // same hue (lighter and darker red of one textured background): within 25 degrees
          const cos = (p.pu * q.pu + p.pv * q.pv) / (Math.hypot(p.pu, p.pv) * Math.hypot(q.pu, q.pv) || 1);
          if (cos > 0.906) total += q.cells.length;
        }
        if (total < n * 0.08) for (const c of p.cells) reject[c] = 1;
      }
    }
  }
  // a flat cell that disagrees with its neighbours is a coloured fill on the slide (highlighter band, banner):
  // remember its colour so the fill prints as a light tint instead of solid ink
  const fill = new Float32Array(n * 3).fill(-1e4);
  for (let c = 0; c < n; c++) if (reject[c]) { fill[c * 3] = Y[c]; fill[c * 3 + 1] = U[c]; fill[c * 3 + 2] = V[c]; }
  let valid = 0;
  for (let c = 0; c < n; c++) { if (reject[c]) ok[c] = 0; valid += ok[c]; }
  if (valid < Math.max(3, n * 0.08)) return null;
  // cells inside a picture only count where the slide shows through it: they agree with the slide around it
  const inside = new Uint8Array(n);
  let free = valid;
  for (const b of pictures || []) for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const c = gy * gw + gx, x = (gx + 0.5) / gw, y = (gy + 0.5) / gh;
    if (ok[c] && !inside[c] && x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) { inside[c] = 1; free--; }
  }
  const own = free < valid && free >= Math.max(3, n * 0.06) ? { Y: Y.slice(), U: U.slice(), V: V.slice() } : null;
  const slide = ok.slice();
  if (own) { for (let c = 0; c < n; c++) if (inside[c]) slide[c] = ok[c] = 0; valid = free; }
  // fill rejected / unknown cells from their valid neighbours, ring by ring
  const next = new Uint8Array(n);
  for (let pass = 0; pass < gw + gh && valid < n; pass++) {
    next.set(ok);
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const c = gy * gw + gx;
        if (ok[c]) continue;
        let m = 0, sy = 0, su = 0, sv = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = gx + dx, y = gy + dy;
          if (x >= 0 && y >= 0 && x < gw && y < gh && ok[y * gw + x]) { const d = y * gw + x; m++; sy += Y[d]; su += U[d]; sv += V[d]; }
        }
        if (m) { Y[c] = sy / m; U[c] = su / m; V[c] = sv / m; next[c] = 1; valid++; }
      }
    }
    ok.set(next);
  }
  if (own) {
    const take = (c) => { Y[c] = own.Y[c]; U[c] = own.U[c]; V[c] = own.V[c]; inside[c] = 0; slide[c] = 1; };
    const off = (c, q) => Math.abs(own.Y[c] - Y[q]) + Math.hypot(own.U[c] - U[q], own.V[c] - V[q]);
    for (let c = 0; c < n; c++) if (inside[c] && off(c, c) < 9) take(c);
    // from there in small steps: the slide's own shading behind a drawing without a box
    for (let again = true; again;) {
      again = false;
      for (let c = 0; c < n; c++) {
        if (!inside[c] || off(c, c) >= 34) continue;
        const x = c % gw;
        if ([x > 0 ? c - 1 : -1, x < gw - 1 ? c + 1 : -1, c - gw, c + gw].some((q) => q >= 0 && q < n && !inside[q] && slide[q] && off(c, q) < 7)) { take(c); again = true; }
      }
    }
  }
  let meanY = 0;
  for (let c = 0; c < n; c++) meanY += Y[c];
  return { gw, gh, cw, ch, Y, U, V, fill, meanY: meanY / n };
}

/** Per-pixel interpolation of the background grid, one row at a time (bilinear between cell centres). */
function bgSampler(model, w) {
  const { gw, gh, cw, ch, Y, U, V } = model;
  const i0 = new Int32Array(w), i1 = new Int32Array(w), fx = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const f = Math.min(gw - 1, Math.max(0, (x + 0.5) / cw - 0.5)), a = Math.floor(f);
    i0[x] = a; i1[x] = Math.min(gw - 1, a + 1); fx[x] = f - a;
  }
  const rY = new Float32Array(gw), rU = new Float32Array(gw), rV = new Float32Array(gw);
  return {
    row(y) {
      const f = Math.min(gh - 1, Math.max(0, (y + 0.5) / ch - 0.5)), a = Math.floor(f), b = Math.min(gh - 1, a + 1), t = f - a;
      for (let c = 0; c < gw; c++) {
        rY[c] = Y[a * gw + c] * (1 - t) + Y[b * gw + c] * t;
        rU[c] = U[a * gw + c] * (1 - t) + U[b * gw + c] * t;
        rV[c] = V[a * gw + c] * (1 - t) + V[b * gw + c] * t;
      }
    },
    // fills out[0..2] with the background Y, Cb, Cr at column x of the current row
    at(x, out) {
      const a = i0[x], b = i1[x], t = fx[x];
      out[0] = rY[a] + (rY[b] - rY[a]) * t; out[1] = rU[a] + (rU[b] - rU[a]) * t; out[2] = rV[a] + (rV[b] - rV[a]) * t;
    },
  };
}

// ------------------------------------------------------------------ ink mapping (dark pages)
const C_FULL = 90;   // chroma (YCbCr units) of a fully saturated mark
const SAT_REF = 60;  // chroma at which a mark counts as vivid
const VIVID_Y = 92;  // printed luma of vivid ink: dark enough to read, light enough to stay colourful
const PEN_LIFT = 0.5; // how much stronger a pale coloured stroke prints than it stood out on the slide
const FILL_A = 0.3;  // ink strength of a flat coloured fill: a highlighter-light tint

/**
 * How much "ink" a pixel carries against its local background, and the chroma it adds.
 * out = [a, residual Cb, residual Cr]. a is 0 on the background and on anything darker or duller
 * than it (shadows, vignettes), 1 for white text. The residual chroma is the pixel's chroma minus
 * the background's share in it, so the purple/navy edge of anti-aliased white text is neutral.
 */
function inkOf(r, g, b, bY, bU, bV, out) {
  const y = toY(r, g, b), u = CB * (b - y), v = CR * (r - y);
  const t = (y - bY) / Math.max(40, 255 - bY), tp = t > 0 ? (t < 1 ? t : 1) : 0;
  let ru = u - (1 - tp) * bU, rv = v - (1 - tp) * bV;
  const bc = Math.sqrt(bU * bU + bV * bV);
  if (bc > 2 && tp < 0.1) {
    // a shade no lighter than the background (shadow, vignette, desaturated patch) leaves a residual pointing
    // away from the background hue: that is not ink. Lighter marks keep it (yellow on purple is exactly that).
    const ux = bU / bc, uy = bV / bc, par = (ru * ux + rv * uy) * (1 - tp / 0.1);
    if (par < 0) { ru -= par * ux; rv -= par * uy; }
  }
  const rc = Math.sqrt(ru * ru + rv * rv);
  out[0] = Math.max(tp, Math.min(1, rc / C_FULL)); out[1] = ru; out[2] = rv;
}

/**
 * Hue-preserving Smart Invert for a dark page: the measured background turns pure white, white
 * marks turn black, coloured marks keep their hue and are darkened to print-readable ink.
 * clear (Clear background): haze below ~12% ink (grids, watermarks, scan noise) is dropped and
 * marks close to full strength are printed solid. mono (Grayscale, B&W): grey output, coloured marks print
 * dark instead of mid-tone. Writes RGB in place; returns nothing.
 */
function inkMap(px, w, h, model, clear, mono = false, monoLut = null) {
  const S = bgSampler(model, w), bg = new Float32Array(3), ink = new Float64Array(3);
  const ink2 = new Float64Array(3), out3 = new Float64Array(3), tints = new Map();
  // page contrast: faint scans get stretched so their strongest marks print solid
  let gain = 1;
  if (clear) {
    const hist = new Uint32Array(101);
    let total = 0;
    for (let y = 1; y < h; y += 3) {
      S.row(y);
      for (let x = 1; x < w; x += 3) {
        const i = (y * w + x) * 4;
        S.at(x, bg);
        inkOf(px[i], px[i + 1], px[i + 2], bg[0], bg[1], bg[2], ink);
        if (ink[0] > 0.2) { hist[Math.round(ink[0] * 100)]++; total++; }
      }
    }
    if (total > 50) {
      let cum = 0, p = 100;
      while (p > 20 && cum + hist[p] < total * 0.02) cum += hist[p--];
      gain = Math.min(2.5, Math.max(1, 0.95 / (p / 100)));
    }
  }
  const a0 = clear ? 0.12 : 0, a1 = clear ? 0.85 : 1;
  const { gw, cw, ch, fill } = model, gh = model.gh;
  const vivid = mono ? 0 : VIVID_Y;
  for (let y = 0; y < h; y++) {
    S.row(y);
    const frow = Math.min(gh - 1, Math.floor(y / ch)) * gw;
    let pr = -1, pg = -1, pb = -1, o0 = 255, o1 = 255, o2 = 255, q0 = -1e4, q1 = 0, q2 = 0;
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      S.at(x, bg);
      // same colour as the pixel before, against (nearly) the same background (flat background, text
      // interiors): same result. The background is compared too: beside a picture it changes quickly, and
      // reusing a result computed against the picture's colour would tint the rest of the row
      if (r === pr && g === pg && b === pb && Math.abs(bg[0] - q0) < 0.5 && Math.abs(bg[1] - q1) < 0.5 && Math.abs(bg[2] - q2) < 0.5) { px[i] = o0; px[i + 1] = o1; px[i + 2] = o2; continue; }
      pr = r; pg = g; pb = b; q0 = bg[0]; q1 = bg[1]; q2 = bg[2];
      inkOf(r, g, b, bg[0], bg[1], bg[2], ink);
      const raw = ink[0];
      let a = (raw * gain - a0) / (a1 - a0);
      if (a <= 0) { px[i] = px[i + 1] = px[i + 2] = o0 = o1 = o2 = 255; continue; }
      if (a > 1) a = 1;
      // part of a flat coloured fill (highlighter band, banner), measured in this cell or a neighbour:
      // a light tint of its hue, so text on it stays readable
      let blend = -1, fi = -1;
      if (a > FILL_A) {
        const gx = Math.min(gw - 1, Math.floor(x / cw)), gy = frow / gw;
        const yy = toY(r, g, b), uu = CB * (b - yy), vv = CR * (r - yy);
        let matched = false;
        for (let q = 0; q < 9; q++) { // this cell first, then its 8 neighbours (band corners sit diagonally)
          const cx = gx + ((q + 1) % 3) - 1, cy = gy + (((q / 3) | 0) + 1) % 3 - 1;
          if (cx < 0 || cy < 0 || cx >= gw || cy >= gh) continue;
          const f3 = (cy * gw + cx) * 3;
          if (fill[f3] <= -1e3) continue;
          if (fi < 0) fi = f3;
          if (Math.abs(yy - fill[f3]) < 16 && Math.abs(uu - fill[f3 + 1]) < 14 && Math.abs(vv - fill[f3 + 2]) < 14) { a = FILL_A; matched = true; break; }
        }
        // on a fill but not its colour: measured against the fill, as a mark on it. Close to it (noise in the
        // fill) is the fill; the soft edge of text on it fades from the tint into the text's own ink
        if (!matched && fi >= 0) {
          inkOf(r, g, b, fill[fi], fill[fi + 1], fill[fi + 2], ink2);
          if (ink2[0] < 0.2) a = FILL_A;
          else if (ink2[0] < 0.6) blend = (ink2[0] - 0.2) / 0.4;
        }
      }
      // a coloured pen is paler than a white one: on white paper it needs more than its share of ink to be read
      // (not dark colours, which are badges and banners of the slide itself)
      if (clear && !mono && fi < 0 && a < 1) { const c = Math.hypot(ink[1], ink[2]) / Math.max(raw, 0.08), l = Math.min(1, (toY(r, g, b) - 45) / 25); if (l > 0) a = Math.pow(a, 1 - PEN_LIFT * Math.min(1, c / SAT_REF, a / FILL_A) * l); }
      markColour(raw, a, ink[1], ink[2], vivid, mono, out3);
      if (blend >= 0) {
        // the tint the fill itself prints as (cached per fill cell)
        let t = tints.get(fi);
        if (!t) {
          const fy = fill[fi], fu = fill[fi + 1], fv = fill[fi + 2];
          inkOf(fy + 1.403 * fv, fy - 0.344 * fu - 0.714 * fv, fy + 1.773 * fu, bg[0], bg[1], bg[2], ink2);
          t = new Float32Array(3);
          markColour(ink2[0], FILL_A, ink2[1], ink2[2], vivid, mono, t);
          tints.set(fi, t);
        }
        for (let c = 0; c < 3; c++) out3[c] = t[c] + (out3[c] - t[c]) * blend;
      }
      if (mono && monoLut) out3[0] = out3[1] = out3[2] = monoLut[jround(out3[0])];
      px[i] = o0 = jround(out3[0]); px[i + 1] = o1 = jround(out3[1]); px[i + 2] = o2 = jround(out3[2]);
    }
  }
}

/**
 * The printed colour of a mark: raw = its ink against the slide, a = the strength it prints at (0..1),
 * (cu0, cv0) = its own chroma. Vivid marks keep their hue at a print-readable luma; mono gives grey. -> out
 */
function markColour(raw, a, cu0, cv0, vivid, mono, out) {
  const rc = Math.sqrt(cu0 * cu0 + cv0 * cv0);
  const f = rc / Math.max(raw, 0.08);                   // chroma of the mark itself, un-mixed from its coverage
  const sat = f < SAT_REF ? f / SAT_REF : 1;
  const yo = 255 - a * (255 - vivid * sat);
  if (mono) { out[0] = out[1] = out[2] = yo; return; }
  const k = rc > 1e-3 ? (a * Math.min(f * 1.1, 120)) / rc : 0; // chroma scale along the mark's own hue
  const cu = cu0 * k, cv = cv0 * k;
  // keep inside sRGB: shrink chroma (same hue, same luma) until every channel fits
  const dr = 1.403 * cv, dg = -0.344 * cu - 0.714 * cv, db = 1.773 * cu;
  let s = 1;
  if (yo + dr > 255) s = (255 - yo) / dr; else if (yo + dr < 0) s = -yo / dr;
  if (yo + dg > 255) s = Math.min(s, (255 - yo) / dg); else if (yo + dg < 0) s = Math.min(s, -yo / dg);
  if (yo + db > 255) s = Math.min(s, (255 - yo) / db); else if (yo + db < 0) s = Math.min(s, -yo / db);
  out[0] = yo + dr * s; out[1] = yo + dg * s; out[2] = yo + db * s;
}

/** Bilinear enlargement to width W (for a page rendered smaller than the keep-mask size). */
function enlargedCopy(px, w, h, W) {
  const H = Math.max(1, Math.round((W * h) / w)), out = new Uint8ClampedArray(W * H * 4);
  const sx = w / W, sy = h / H;
  const x0 = new Int32Array(W), x1 = new Int32Array(W), fx = new Float32Array(W);
  for (let X = 0; X < W; X++) {
    const u = Math.max(0, (X + 0.5) * sx - 0.5), i = Math.min(w - 1, Math.floor(u));
    x0[X] = i * 4; x1[X] = Math.min(w - 1, i + 1) * 4; fx[X] = u - i;
  }
  for (let Y = 0; Y < H; Y++) {
    const v = Math.max(0, (Y + 0.5) * sy - 0.5), j = Math.min(h - 1, Math.floor(v)), fy = v - j;
    const r0 = j * w * 4, r1 = Math.min(h - 1, j + 1) * w * 4;
    for (let X = 0, o = Y * W * 4; X < W; X++, o += 4) {
      const a = r0 + x0[X], b = r0 + x1[X], c = r1 + x0[X], d = r1 + x1[X], f = fx[X];
      for (let ch = 0; ch < 3; ch++) {
        const top = px[a + ch] + (px[b + ch] - px[a + ch]) * f, bot = px[c + ch] + (px[d + ch] - px[c + ch]) * f;
        out[o + ch] = top + (bot - top) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { px: out, w: W, h: H };
}

// ------------------------------------------------------------------ keep diagrams (dark pages)
/** Width the keep mask is worked out at, so a page keeps the same parts in the preview and in every export size. */
const KEEP_W = 1100;

/** keepMask at KEEP_W: the page is resized for the analysis and the mask scaled back to the page. */
function keepMaskAt(px, w, h, model, imageBoxes) {
  if (Math.abs(w - KEEP_W) <= KEEP_W * 0.05) return keepMask(px, w, h, model, imageBoxes);
  const c = w > KEEP_W ? analysisCopy(px, w, h, KEEP_W) : enlargedCopy(px, w, h, KEEP_W);
  const sx = c.w / w, sy = c.h / h;
  // the page's model, its cells measured in the copy's pixels (the grid itself does not depend on size)
  const m = { ...model, cw: model.cw * sx, ch: model.ch * sy };
  const boxes = (imageBoxes || []).map((b) => ({ ...b, x0: b.x0 * sx, y0: b.y0 * sy, x1: b.x1 * sx, y1: b.y1 * sy }));
  const k = keepMask(c.px, c.w, c.h, m, boxes);
  if (!k) return null;
  const out = new Uint8Array(w * h), col = new Int32Array(w);
  for (let x = 0; x < w; x++) col[x] = Math.min(c.w - 1, Math.floor((x + 0.5) * sx));
  for (let y = 0; y < h; y++) {
    const r = Math.min(c.h - 1, Math.floor((y + 0.5) * sy)) * c.w;
    for (let x = 0, j = y * w; x < w; x++, j++) out[j] = k[r + col[x]];
  }
  return out;
}

/** Fill holes: everything inside a box that its border cannot reach through un-kept pixels is kept. */
function fillHoles(mask, w, x0, y0, x1, y1, edge = null) {
  const bw = x1 - x0, bh = y1 - y0, seen = new Uint8Array(bw * bh), queue = new Int32Array(bw * bh);
  let head = 0, tail = 0;
  const push = (x, y) => { const k = y * bw + x; if (!seen[k] && !mask[(y0 + y) * w + x0 + x]) { seen[k] = 1; queue[tail++] = k; } };
  // edge ({ h, dv }), for a detected picture: the page's own edges are not a way out, so a dark part
  // cut by the edge of the slide (a dark shirt at the bottom) is the picture's. Each part not reached from
  // inside the page is then judged by its colour (dv: distance from the slide's background per box pixel):
  // a dark part of the picture differs from it; a part in the slide's own colour is the slide seen through the picture
  // (a gap between its parts) unless it is thin (an outline drawn in the background colour) and enclosed
  const L = edge && x0 === 0, R = edge && x1 === w, T = edge && y0 === 0, B = edge && y1 === edge.h;
  // a detected picture: first the way out keeps 2 px off everything kept (a small gap in an outline, a dark
  // hair strand touching it, does not let the outside in), then it spreads into whatever has the slide's colour
  let ok = null;
  if (edge) {
    const near = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      if (!mask[(y0 + y) * w + x0 + x]) continue;
      for (let dy = -2; dy <= 2; dy++) { const yy = y + dy; if (yy < 0 || yy >= bh) continue; for (let dx = -2; dx <= 2; dx++) { const xx = x + dx; if (xx >= 0 && xx < bw) near[yy * bw + xx] = 1; } }
    }
    ok = near;
  }
  const push1 = ok ? (x, y) => { const k = y * bw + x; if (!ok[k]) push(x, y); } : push;
  for (let x = 0; x < bw; x++) { if (!T) push1(x, 0); if (!B) push1(x, bh - 1); }
  for (let y = 0; y < bh; y++) { if (!L) push1(0, y); if (!R) push1(bw - 1, y); }
  const flood = (step) => {
    while (head < tail) {
      const k = queue[head++], x = k % bw, y = (k - x) / bw;
      if (x > 0) step(x - 1, y); if (x + 1 < bw) step(x + 1, y);
      if (y > 0) step(x, y - 1); if (y + 1 < bh) step(x, y + 1);
    }
  };
  flood(push1);
  if (edge) {
    // phase 2: from everything reached, on through pixels in the slide's own colour
    head = 0; tail = 0;
    for (let k = 0; k < bw * bh; k++) if (seen[k]) queue[tail++] = k;
    flood((x, y) => { const k = y * bw + x; if (edge.dv[k] < Math.max(12, edge.noise)) push(x, y); });
  }
  if (edge) {
    const onEdge = (x, y) => (L && x === 0) || (R && x === bw - 1) || (T && y === 0) || (B && y === bh - 1);
    const free = (k) => !seen[k] && !mask[(y0 + ((k / bw) | 0)) * w + x0 + (k % bw)];
    const part = new Uint8Array(bw * bh), list = new Int32Array(bw * bh);
    const thin = Math.max(3, w / 400); // area / perimeter: about half the width of a stroke
    for (let s0 = 0; s0 < bw * bh; s0++) {
      if (part[s0] || !free(s0)) continue;
      let n = 0, sum = 0, perim = 0, touches = false, outside = false;
      list[n++] = s0; part[s0] = 1;
      for (let q = 0; q < n; q++) {
        const k = list[q], kx = k % bw, ky = (k - kx) / bw;
        sum += edge.dv[k];
        if (onEdge(kx, ky)) touches = true;
        let border = false;
        for (let e = 0; e < 4; e++) {
          const d = e === 0 ? (kx > 0 ? k - 1 : -1) : e === 1 ? (kx + 1 < bw ? k + 1 : -1) : e === 2 ? (ky > 0 ? k - bw : -1) : ky + 1 < bh ? k + bw : -1;
          if (d < 0 || part[d]) continue;
          if (free(d)) { part[d] = 1; list[n++] = d; } else { border = true; if (seen[d]) outside = true; }
        }
        if (border) perim++;
      }
      // not the slide's colour: a dark part of the picture; through the page edge only a part of it (a shirt
      // cut by the slide's edge), not a fifth of its box (the slide's own textured background)
      // a speck beside the outside (a grid line meeting the picture's edge) is the slide's
      const speck = outside && n < 64 * (w / 1400) * (w / 1400);
      if (!speck && sum / n >= Math.max(touches ? 14 : 8, edge.noise * 0.7) && (!touches || n < bw * bh * 0.2)) continue;
      if (touches || n / Math.max(1, perim) > thin) for (let q = 0; q < n; q++) seen[list[q]] = 1;
    }
  }
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (!seen[y * bw + x]) mask[(y0 + y) * w + x0 + x] = 1;
}

/**
 * Clears the 8-connected parts of a 0/1 mask smaller than minArea pixels or than minShare of the
 * largest part. Returns which box sides the remaining parts touch, { l, t, r, b }, and the largest
 * part's bounding box, big: [x0, y0, x1, y1] (inclusive).
 */
function dropSmallParts(m, w, h, minArea, minShare = 0) {
  const seen = new Uint8Array(m.length), stack = new Int32Array(m.length), part = new Int32Array(m.length);
  const parts = []; // [start in order, length]
  let order = 0;
  const flat = new Int32Array(m.length);
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    let top = 0, n = 0;
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const k = stack[--top];
      part[n++] = k;
      const x = k % w, y = (k - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (m[q] && !seen[q]) { seen[q] = 1; stack[top++] = q; }
      }
    }
    flat.set(part.subarray(0, n), order);
    parts.push([order, n]);
    order += n;
  }
  let big = 0, bigAt = -1;
  for (const [o, n] of parts) if (n > big) { big = n; bigAt = o; }
  const touch = { l: false, t: false, r: false, b: false, big: null };
  if (bigAt >= 0) {
    let lx = w, ly = h, hx = -1, hy = -1;
    for (let j = bigAt; j < bigAt + big; j++) { const k = flat[j], x = k % w, y = (k - x) / w; if (x < lx) lx = x; if (x > hx) hx = x; if (y < ly) ly = y; if (y > hy) hy = y; }
    touch.big = [lx, ly, hx, hy];
  }
  for (const [o, n] of parts) {
    const drop = n < minArea || n < big * minShare;
    for (let j = o; j < o + n; j++) {
      const k = flat[j];
      if (drop) { m[k] = 0; continue; }
      const x = k % w, y = (k - x) / w;
      if (x === 0) touch.l = true; if (y === 0) touch.t = true; if (x === w - 1) touch.r = true; if (y === h - 1) touch.b = true;
    }
  }
  return touch;
}

/** Morphological opening of a 0/1 mask with a (2r+1)^2 square: removes strokes thinner than 2r+1 px. */
function openMask(m, w, h, r) {
  const iw = w + 1, I = new Int32Array(iw * (h + 1));
  const sum = (x0, y0, x1, y1) => I[y1 * iw + x1] - I[y0 * iw + x1] - I[y1 * iw + x0] + I[y0 * iw + x0];
  const build = (src) => { for (let y = 0; y < h; y++) { let run = 0; for (let x = 0; x < w; x++) { run += src[y * w + x]; I[(y + 1) * iw + x + 1] = I[y * iw + x + 1] + run; } } };
  build(m);
  const core = new Uint8Array(w * h), full = (2 * r + 1) * (2 * r + 1);
  for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) if (sum(x - r, y - r, x + r + 1, y + r + 1) === full) core[y * w + x] = 1;
  build(core);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x;
    if (m[k] && !sum(Math.max(0, x - r), Math.max(0, y - r), Math.min(w, x + r + 1), Math.min(h, y + r + 1))) m[k] = 0;
  }
}

/**
 * How far the bare slide reaches into each side of an opaque picture's box, at most `most` pixels: lines with (next to)
 * nothing on them, right up to one that is mostly picture. A picture that fades out into the dark has no such step and
 * keeps its whole side. on: 1 = differs from the slide.
 */
function slideMargins(on, w, h, most) {
  const share = (column, k) => { let n = 0; const len = column ? h : w; for (let q = 0; q < len; q++) n += column ? on[q * w + k] : on[k * w + q]; return n / len; };
  const side = (column, from, step) => {
    let k = 0;
    while (k < most && share(column, from + k * step) < 0.2) k++;
    if (!k || k >= most) return 0;
    for (let q = k; q < k + 4; q++) if (share(column, from + q * step) >= 0.6) return q;
    return 0;
  };
  if (Math.min(w, h) < most * 4) return { l: 0, t: 0, r: 0, b: 0 };
  return { l: side(true, 0, 1), r: side(true, w - 1, -1), t: side(false, 0, 1), b: side(false, h - 1, -1) };
}

/** Keep the parts of a box that differ from the slide background (a picture without a box of its own). */
function keepPicture(px, w, h, model, box, mask, detected = false, floor = 0.08, noise = 8) {
  let x0 = Math.max(0, Math.floor(box.x0)), y0 = Math.max(0, Math.floor(box.y0));
  let x1 = Math.min(w, Math.ceil(box.x1)), y1 = Math.min(h, Math.ceil(box.y1));
  if (x1 - x0 < 8 || y1 - y0 < 8) return false;
  const S = bgSampler(model, w), bg = new Float32Array(3), ink = new Float64Array(3);
  // a detected picture also takes its near-black parts (dark hair, a beard, a dark shirt): faint, but
  // solid; the opening below removes the thin grid lines and specks this lower threshold lets in
  const minInk = detected ? floor : 0.15;
  // per pixel of the box: lv = ink x 255, dv = distance from the slide's background colour (dark hair on a
  // red slide has no ink, but differs), on = the pixel counts as part of the picture. A widened box reuses
  // what the box before it measured
  let prev = null;
  for (let round = 0; ; round++) {
    const bw = x1 - x0, bh = y1 - y0;
    let kept = 0, sumY = 0;
    const local = new Uint8Array(bw * bh), lv = new Uint8Array(bw * bh), dv = new Uint8Array(bw * bh), yv = new Uint8Array(bw * bh);
    for (let y = y0; y < y1; y++) {
      S.row(y);
      const inPrev = prev && y >= prev.y0 && y < prev.y1;
      for (let x = x0; x < x1; x++) {
        const k = (y - y0) * bw + x - x0;
        if (inPrev && x >= prev.x0 && x < prev.x1) {
          const q = (y - prev.y0) * (prev.x1 - prev.x0) + x - prev.x0;
          lv[k] = prev.lv[q]; dv[k] = prev.dv[q]; yv[k] = prev.yv[q];
          if (prev.on[q]) { local[k] = 1; kept++; sumY += yv[k]; }
          continue;
        }
        const i = (y * w + x) * 4, yy = toY(px[i], px[i + 1], px[i + 2]);
        S.at(x, bg);
        inkOf(px[i], px[i + 1], px[i + 2], bg[0], bg[1], bg[2], ink);
        lv[k] = Math.round(ink[0] * 255);
        dv[k] = Math.min(255, Math.abs(yy - bg[0]) + Math.hypot(CB * (px[i + 2] - yy) - bg[1], CR * (px[i] - yy) - bg[2]));
        yv[k] = yy;
        if (ink[0] <= minInk || (detected && dv[k] <= (yy > bg[0] ? noise * 2.2 : noise))) continue; // (lighter than the slide: its own texture)
        if (ink[0] < 0.15 && yy < bg[0] + 4) continue; // faint and not lighter than the slide: a shadow, not a dark part
        local[k] = 1; kept++; sumY += yy;
      }
    }
    const on = local.slice();
    // a dark picture (a screenshot of a dark slide) is better inverted than kept
    if (!kept || sumY / kept < 70) return false;
    // an opaque picture (its own edges differ from the slide) is kept whole, dark areas included
    let edge = 0, edgeOn = 0;
    for (let x = 0; x < bw; x += 2) { edge += 2; edgeOn += local[x] + local[(bh - 1) * bw + x]; }
    for (let y = 0; y < bh; y += 2) { edge += 2; edgeOn += local[y * bw] + local[y * bw + bw - 1]; }
    if (!detected && edgeOn >= edge * 0.6) {
      const t = slideMargins(local, bw, bh, Math.round(w * 0.03));
      for (let y = y0 + t.t; y < y1 - t.b; y++) mask.fill(1, y * w + x0 + t.l, y * w + x1 - t.r);
      return true;
    }
    // a floating picture keeps its solid bodies: thin strokes (arrows and handwritten labels drawn onto
    // it, outlines of text) are slide ink and go through the normal mapping
    if (detected) openMask(local, bw, bh, Math.max(2, Math.round(w / 500)));
    // and its major connected shapes only: separate marks inside its box (a caption, labels, a heading
    // next to it) are slide ink too
    const touch = dropSmallParts(local, bw, bh, Math.max(64, (bw * bh) / 500), detected ? 0.04 : 0);
    // a detected picture whose shapes run into the edge of its box continues outside it (dark hair
    // above a face has no ink of its own, so the grid did not reach it): widen the box and look again
    if (detected && round < 4) {
      const gx = Math.round(bw * 0.15) + 8, gy = Math.round(bh * 0.15) + 8;
      const nx0 = touch.l ? Math.max(0, x0 - gx) : x0, ny0 = touch.t ? Math.max(0, y0 - gy) : y0;
      const nx1 = touch.r ? Math.min(w, x1 + gx) : x1, ny1 = touch.b ? Math.min(h, y1 + gy) : y1;
      if (nx0 !== x0 || ny0 !== y0 || nx1 !== x1 || ny1 !== y1) { prev = { x0, y0, x1, y1, lv, dv, yv, on }; x0 = nx0; y0 = ny0; x1 = nx1; y1 = ny1; continue; }
    }
    // then the kept shapes grow 2 px to take their anti-aliased edges along, plus the holes their own
    // dark parts leave; never onto the slide's own background (kept as it is, a dark slide's background
    // would print a dark rim around every picture)
    const rim = Math.max(2, Math.round(minInk * 255 * 0.5));
    for (let pass = 0; pass < 2; pass++) {
      const prev = local.slice();
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const k = y * bw + x;
        if (!prev[k] && lv[k] >= rim && ((x > 0 && prev[k - 1]) || (x + 1 < bw && prev[k + 1]) || (y > 0 && prev[k - bw]) || (y + 1 < bh && prev[k + bw]))) local[k] = 1;
      }
    }
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (local[(y - y0) * bw + x - x0]) mask[y * w + x] = 1;
    fillHoles(mask, w, x0, y0, x1, y1, detected ? { h, dv, noise } : null);
    return true;
  }
}

/**
 * Solid, shaded areas on a dark page that are not boxes: illustrations pasted with a
 * transparent background. Conservative (blob of at least 5 x 5 grid cells, started from cells
 * whose colours spread in several directions), so text, highlighter bars and graphs are never
 * taken for a picture. A one-colour mark over the background (coloured text, a line, its
 * anti-aliased edge) only varies along the line from the background to its colour; shading does not.
 */
export function findPictureRegions(px, w, h, model) {
  const { gw, gh, cw, ch } = model;
  const S = bgSampler(model, w), bg = new Float32Array(3), ink = new Float64Array(3);
  // 1. ink on a sample grid (the analysis copy's own pixels, at most 1000 across)
  const sw = Math.min(1000, w), sh = Math.max(1, Math.round((sw * h) / w)), d = w / sw;
  const colX = new Int32Array(sw), rowY = new Int32Array(sh);
  for (let sx = 0; sx < sw; sx++) colX[sx] = Math.min(w - 1, Math.floor((sx + 0.5) * d));
  for (let sy = 0; sy < sh; sy++) rowY[sy] = Math.min(h - 1, Math.floor((sy + 0.5) * (h / sh)));
  const strongS = new Uint8Array(sw * sh), aS = new Uint8Array(sw * sh);
  for (let sy = 0; sy < sh; sy++) {
    const y = rowY[sy];
    S.row(y);
    for (let sx = 0; sx < sw; sx++) {
      const x = colX[sx], i = (y * w + x) * 4;
      S.at(x, bg);
      inkOf(px[i], px[i + 1], px[i + 2], bg[0], bg[1], bg[2], ink);
      aS[sy * sw + sx] = Math.round(ink[0] * 255);
      if (ink[0] > 0.15) strongS[sy * sw + sx] = 1;
    }
  }
  // 2. core = samples whose whole (2r+1)^2 neighbourhood has ink: thin strokes (text, lines, anti-aliased
  //    edges) vanish, the bodies of pictures and of very bold headings remain
  const r = Math.max(2, Math.round(sw * 0.0045)), iw = sw + 1, integ = new Int32Array(iw * (sh + 1));
  for (let y = 0; y < sh; y++) { let run = 0; for (let x = 0; x < sw; x++) { run += strongS[y * sw + x]; integ[(y + 1) * iw + x + 1] = integ[y * iw + x + 1] + run; } }
  const full = (2 * r + 1) * (2 * r + 1);
  // thick = a solid body wider than any text stroke (the fills of a flat drawing: 2% of the page wide)
  const R2 = Math.round(sw / 100), full2 = (2 * R2 + 1) * (2 * R2 + 1);
  // 3. per grid cell: core share, and how the core is shaded
  const n = gw * gh, cnt = new Uint32Array(n), core = new Uint32Array(n), colour = new Uint32Array(n);
  const dir = new Float32Array(n * 3), lev = new Uint16Array(n * 16);
  const thick = new Uint32Array(n), hueN = new Uint32Array(n), hueC = new Float32Array(n), hueS = new Float32Array(n); // hue of coloured solid samples
  for (let sy = 0; sy < sh; sy++) {
    const y = rowY[sy], gy = Math.min(gh - 1, Math.floor(y / ch));
    S.row(y);
    for (let sx = 0; sx < sw; sx++) {
      const x = colX[sx], c = gy * gw + Math.min(gw - 1, Math.floor(x / cw));
      cnt[c]++;
      if (!strongS[sy * sw + sx] || sx < r || sy < r || sx + r >= sw || sy + r >= sh) continue;
      const x0 = sx - r, y0 = sy - r, x1 = sx + r + 1, y1 = sy + r + 1;
      if (integ[y1 * iw + x1] - integ[y0 * iw + x1] - integ[y1 * iw + x0] + integ[y0 * iw + x0] < full) continue;
      core[c]++;
      const i = (y * w + x) * 4;
      S.at(x, bg);
      const l = toY(px[i], px[i + 1], px[i + 2]), u = CB * (px[i + 2] - l), v = CR * (px[i] - l);
      if (u * u + v * v > 30 * 30) colour[c]++;
      // the hue of solid samples, coloured relative to their brightness (a dark green fill has little chroma
      // in absolute terms)
      const cc = u * u + v * v;
      if (cc > 15 * 15 && cc > 0.09 * l * l) { const m = Math.sqrt(cc); hueN[c]++; hueC[c] += u / m; hueS[c] += v / m; }
      if (sx >= R2 && sy >= R2 && sx + R2 < sw && sy + R2 < sh) {
        const a0 = sx - R2, b0 = sy - R2, a1 = sx + R2 + 1, b1 = sy + R2 + 1;
        if (integ[b1 * iw + a1] - integ[b0 * iw + a1] - integ[b1 * iw + a0] + integ[b0 * iw + a0] === full2) thick[c]++;
      }
      const dr = px[i] - (bg[0] + 1.403 * bg[2]), dg = px[i + 1] - (bg[0] - 0.344 * bg[1] - 0.714 * bg[2]), db = px[i + 2] - (bg[0] + 1.773 * bg[1]);
      const m = Math.sqrt(dr * dr + dg * dg + db * db) || 1;
      dir[c * 3] += dr / m; dir[c * 3 + 1] += dg / m; dir[c * 3 + 2] += db / m;
      lev[c * 16 + (l >> 4)]++;
    }
  }
  // 2 = seed: a solid, shaded body (colours spread in several directions, or no dominant brightness:
  //     a bold one-colour heading is solid but flat). 3 = a thick flat body (a fill of a drawing), a seed only
  //     when its picture has thick bodies of more than one hue. 1 = any solid body a picture may extend into.
  const pic = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    if (!cnt[c] || core[c] < cnt[c] * 0.05) continue;
    if (model.fill[c * 3] > -1e3) continue; // a flat coloured fill (highlighter band, banner) is not a picture
    const R = Math.hypot(dir[c * 3], dir[c * 3 + 1], dir[c * 3 + 2]) / core[c];
    let peak = 0;
    for (let k = 0; k < 16; k++) peak = Math.max(peak, lev[c * 16 + k] + (k ? lev[c * 16 + k - 1] : 0) + (k < 15 ? lev[c * 16 + k + 1] : 0));
    const shaded = R < 0.93 || peak < core[c] * 0.6;
    pic[c] = shaded && core[c] >= cnt[c] * 0.3 ? 2 : thick[c] >= cnt[c] * 0.25 ? 3 : 1;
  }
  // a flat drawing (an orange cell with a green inside, a two-colour diagram): thick bodies, and solid parts
  // of at least two clearly different hues. A bold heading has no thick body, a banner or a band has one hue
  // hue spread: the length of the mean hue direction (1 = one hue, about 0.95 for one shaded hue; an orange
  // and yellow cell with a green inside is about 0.88)
  let hN = 0, hC = 0, hS = 0;
  const manyHues = () => hN >= sw * sh * 0.0007 && Math.hypot(hC, hS) / hN < 0.93;
  const seen = new Uint8Array(gw * gh), boxes = [];
  for (let s = 0; s < gw * gh; s++) {
    if (pic[s] < 2 || seen[s]) continue;
    const stack = [s];
    seen[s] = 1;
    hN = hC = hS = 0;
    let count = 0, seeds = 0, flat = 0, mnx = gw, mxx = 0, mny = gh, mxy = 0;
    while (stack.length) {
      const k = stack.pop(), x = k % gw, y = (k - x) / gw;
      count++; if (pic[k] === 2) seeds++; else if (pic[k] === 3) flat++;
      if (x < mnx) mnx = x; if (x > mxx) mxx = x; if (y < mny) mny = y; if (y > mxy) mxy = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const nk = ny * gw + nx;
        if (pic[nk] && !seen[nk]) { seen[nk] = 1; stack.push(nk); }
      }
    }
    const bw = mxx - mnx + 1, bh = mxy - mny + 1;
    // hues over the whole box: a dark fill inside a drawing (green inside an orange cell) is measured as a
    // coloured fill of the slide, not as part of the blob, but it is part of the drawing
    for (let y = mny; y <= mxy; y++) for (let x = mnx; x <= mxx; x++) { const k = y * gw + x; hN += hueN[k]; hC += hueC[k]; hS += hueS[k]; }
    if (bw < 5 || bh < 5 || count < 14 || bw * bh > gw * gh * 0.7) continue;
    if (seeds < 4 && !(seeds + flat >= 4 && manyHues())) continue;
    // two cells of margin: a picture's dark edge (hair above a face) carries no ink of its own, so its cells
    // were not counted
    boxes.push({ x0: (mnx - 2) * cw, y0: (mny - 2) * ch, x1: (mxx + 3) * cw, y1: (mxy + 3) * ch });
  }
  return boxes;
}

/**
 * The faintest ink a detected picture may be traced down to: just above the slide's own background
 * noise (75th percentile of the ink level over background samples: faint grid lines sit above it),
 * between 0.03 (a flat, clean
 * background) and 0.08 (JPEG noise, textures).
 */
function pictureInkFloor(px, w, h, model, pictures) {
  const inside = (x, y) => pictures.some((b) => x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1);
  const S = bgSampler(model, w), bg = new Float32Array(3), ink = new Float64Array(3), hist = new Uint32Array(16);
  let n = 0;
  for (let y = 3; y < h; y += 7) {
    S.row(y);
    for (let x = 3; x < w; x += 7) {
      if (inside(x, y)) continue; // the background around the pictures, not their own dark parts
      const i = (y * w + x) * 4;
      S.at(x, bg);
      inkOf(px[i], px[i + 1], px[i + 2], bg[0], bg[1], bg[2], ink);
      if (ink[0] < 0.15) { hist[Math.min(15, Math.floor(ink[0] * 100))]++; n++; }
    }
  }
  if (n < 200) return 0.08;
  let cum = 0, p = 0;
  while (p < 15 && cum + hist[p] < n * 0.75) cum += hist[p++];
  return Math.min(0.08, Math.max(0.03, (p + 1) / 100 + 0.02));
}

/** How far every pixel of a box is from the slide's background there, 0-255. */
function farFromSlide(px, w, model, [x0, y0, x1, y1]) {
  const S = bgSampler(model, w), bg = new Float32Array(3), out = new Uint8Array((x1 - x0) * (y1 - y0));
  for (let y = y0, k = 0; y < y1; y++) {
    S.row(y);
    for (let x = x0; x < x1; x++, k++) {
      const i = (y * w + x) * 4, l = toY(px[i], px[i + 1], px[i + 2]);
      S.at(x, bg);
      out[k] = Math.min(255, Math.abs(l - bg[0]) + Math.hypot(CB * (px[i + 2] - l) - bg[1], CR * (px[i] - l) - bg[2]));
    }
  }
  return out;
}

/** The distance from its own background that the bare slide around the pictures reaches: grain, texture, faint icons. */
function slideNoise(px, w, h, model, boxes) {
  const S = bgSampler(model, w), bg = new Float32Array(3), hist = new Uint32Array(41);
  let n = 0;
  for (let y = 3; y < h; y += 7) {
    S.row(y);
    for (let x = 3; x < w; x += 7) {
      if (boxes.some((b) => x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1)) continue;
      const i = (y * w + x) * 4, l = toY(px[i], px[i + 1], px[i + 2]);
      S.at(x, bg);
      const d = Math.abs(l - bg[0]) + Math.hypot(CB * (px[i + 2] - l) - bg[1], CR * (px[i] - l) - bg[2]);
      if (d <= 40) { hist[Math.floor(d)]++; n++; }
    }
  }
  let cum = 0, p = 0;
  while (p < 40 && cum + hist[p] < n * 0.92) cum += hist[p++];
  return Math.min(14, Math.max(9, p + 5)); // (more is the blur round dense text, no texture)
}

/** Everything Keep diagrams protects on a dark page: light boxes, embedded images, floating pictures. */
function keepMask(px, w, h, model, imageBoxes) {
  let loose = null; // the background as it is behind pictures without a box of their own
  const mask = new Uint8Array(w * h), cut = [];
  const area = w * h;
  const boxes = [];
  for (const b of imageBoxes || []) {
    const bw = Math.min(w, b.x1) - Math.max(0, b.x0), bh = Math.min(h, b.y1) - Math.max(0, b.y0);
    // a full-page image is the slide itself (a scan, an exported deck), not a picture on it
    if (bw > 0 && bh > 0 && (b.found || bw * bh < area * 0.8) && bw * bh > area * 0.004) boxes.push(b);
  }
  // pictures are looked for on the analysis copy (same result at any render size), then scaled up
  const sm = model.small;
  const found = sm
    ? findPictureRegions(sm.px, sm.w, sm.h, { ...model, cw: sm.cw, ch: sm.ch }).map((b) => ({ x0: (b.x0 * w) / sm.w, y0: (b.y0 * h) / sm.h, x1: (b.x1 * w) / sm.w, y1: (b.y1 * h) / sm.h }))
    : findPictureRegions(px, w, h, model);
  for (const b of found) boxes.push({ ...b, detected: true });
  const minInk = found.length ? pictureInkFloor(px, w, h, model, found) : 0.08;
  const noise = boxes.some((b) => b.found) ? slideNoise(px, w, h, model, boxes) : 8;
  const within = (b) => cut.some((q) => Math.max(0, Math.min(b.x1, q.x1) - Math.max(b.x0, q.x0)) * Math.max(0, Math.min(b.y1, q.y1) - Math.max(b.y0, q.y0)) > 0.7 * (b.x1 - b.x0) * (b.y1 - b.y0));
  const solid = new Uint8Array(area), own = new Uint8Array(area); // cut out along straight sides; the blobs found here
  let solids = false;
  boxes.sort((a, b) => !!b.panel - !!a.panel);
  for (const b of boxes) {
    if (b.panel) { cut.push(b); continue; }
    if (b.detected && within(b)) continue;
    if (b.found && cutSolid(px, w, h, b, solid, { far: (...r) => farFromSlide(px, w, model, r), noise, opened: openMask, panels: cut.filter((q) => q.panel) })) { solids = true; if (b.light) cut.push(b); continue; }
    keepPicture(px, w, h, b.found ? (loose ??= backgroundModel(px, w, h) || model) : model, b, b.found || !imageBoxes ? mask : own, !!b.detected || (!!b.found && b.type !== "question-box"), minInk, noise);
  }
  // a blob that is the end of something cut out (a highlighter drawn past a card's edge) is writing, not a picture
  if (solids) {
    const list = [];
    const go = (j) => { if (own[j]) { own[j] = 0; list.push(j); } };
    for (let j = 0; j < area; j++) if (solid[j]) { own[j] = 0; if (j % w) go(j - 1); if ((j + 1) % w) go(j + 1); if (j >= w) go(j - w); if (j + w < area) go(j + w); }
    for (let k = 0; k < list.length; k++) { const j = list[k]; if (j % w) go(j - 1); if ((j + 1) % w) go(j + 1); if (j >= w) go(j - w); if (j + w < area) go(j + w); }
  }
  for (let j = 0; j < area; j++) if (own[j]) mask[j] = 1;
  // light boxes; a card that was cut out along its own edges has nothing to add
  const boxed = regionMask(w, h, findDiagramRegions(px, w, h).filter((r) => !within({ x0: r.minX, y0: r.minY, x1: r.maxX, y1: r.maxY })));
  if (boxed) for (let j = 0; j < area; j++) if (boxed[j] && !mask[j]) mask[j] = 1;
  for (let j = 0; j < area; j++) if (solid[j]) mask[j] = solid[j];
  for (let j = 0; j < area; j++) if (mask[j]) return mask;
  return null;
}

/** Luma ramp for Black & White: light tints (highlighter bands, pale fills) go to paper white, so the adaptive threshold does not outline them. */
const rampLut = (from, to) => makeLut((v) => (v <= from ? v : v >= to ? 255 : jround(v + ((255 - v) * (v - from)) / (to - from))));
function bwPrep(px, from, to) {
  const lut = rampLut(from, to);
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    px[i] = px[i + 1] = px[i + 2] = lut[r === g && g === b ? r : luma8(r, g, b)];
  }
}

/**
 * The anti-aliased edge of a kept picture is a mix of the picture and the dark slide: kept as it is, it
 * prints as a dark outline. Edge pixels are re-mixed onto white paper
 * instead: p + (1 - coverage) x (white - slide), the coverage being the pixel's ink against the strongest ink
 * kept next to it. Edge = kept and within 5 px of the slide (an upscaled picture has a soft edge; a light box's kept
 * area can start a few px out on the slide). Writes into orig.
 */
function paperEdges(orig, keep, w, h, model) {
  // R: how deep the edge is (a light box's kept area can start a few px out on the dark slide);
  // T: how far around an edge pixel the picture's own ink is looked for
  const R = 5, T = 3, n = w * h;
  // near: within R px of an unkept pixel (separable square dilation)
  const rowN = new Uint8Array(n), near = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    let last = -1e9;
    for (let x = 0, j = y * w; x < w; x++, j++) { if (!keep[j]) last = x; if (x - last <= R) rowN[j] = 1; }
    last = 1e9;
    for (let x = w - 1, j = y * w + w - 1; x >= 0; x--, j--) { if (!keep[j]) last = x; if (last - x <= R) rowN[j] = 1; }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) { const j = y * w + x; if (rowN[j]) last = y; if (y - last <= R) near[j] = 1; }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) { const j = y * w + x; if (rowN[j]) last = y; if (last - y <= R) near[j] = 1; }
  }
  const S = bgSampler(model, w), bg = new Float32Array(3), ink = new Float64Array(3);
  // ink of the kept pixels in the edge band (2R px deep), 0..255
  const lv = new Uint8Array(n), band = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    S.row(y);
    for (let x = 0, j = y * w; x < w; x++, j++) {
      if (!keep[j]) continue;
      let inBand = near[j];
      if (!inBand) for (let d = 1; d <= T && !inBand; d++) inBand = (x - d >= 0 && near[j - d]) || (x + d < w && near[j + d]) || (y - d >= 0 && near[j - d * w]) || (y + d < h && near[j + d * w]);
      if (!inBand) continue;
      band[j] = 1;
      const i = j * 4;
      S.at(x, bg);
      inkOf(orig[i], orig[i + 1], orig[i + 2], bg[0], bg[1], bg[2], ink);
      lv[j] = Math.round(ink[0] * 255);
    }
  }
  for (let y = 0; y < h; y++) {
    S.row(y);
    for (let x = 0, j = y * w; x < w; x++, j++) {
      if (!keep[j] || !near[j]) continue;
      // cut out along its own straight sides: only the blur of the edge itself, not the dark parts next to it
      if (keep[j] === SOLID && !((x > 1 && !(keep[j - 1] && keep[j - 2])) || (x < w - 2 && !(keep[j + 1] && keep[j + 2])) || (y > 1 && !(keep[j - w] && keep[j - 2 * w])) || (y < h - 2 && !(keep[j + w] && keep[j + 2 * w])))) continue;
      let top = 0;
      for (let dy = -T; dy <= T; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -T; dx <= T; dx++) {
          const xx = x + dx, k = yy * w + xx;
          if (xx >= 0 && xx < w && keep[k] && band[k] && lv[k] > top) top = lv[k];
        }
      }
      if (top < 13) continue; // a dark part of a picture at its edge: no ink to measure coverage by
      const cover = Math.min(1, lv[j] / top);
      if (cover >= 0.98) continue;
      S.at(x, bg);
      const k = 1 - cover, i = j * 4;
      orig[i] = Math.min(255, orig[i] + k * (255 - (bg[0] + 1.403 * bg[2])));
      orig[i + 1] = Math.min(255, orig[i + 1] + k * (255 - (bg[0] - 0.344 * bg[1] - 0.714 * bg[2])));
      orig[i + 2] = Math.min(255, orig[i + 2] + k * (255 - (bg[0] + 1.773 * bg[1])));
    }
  }
}

/**
 * Smart Invert on a dark page (any colour, gradients and vignettes included), then the style.
 * Returns false when the page's background is not dark after all, so the caller uses the plain invert.
 */
function invertDarkPage(px, w, h, { gray, thr, post, preserve, windowSize, imageBoxes, regions, out }) {
  const pictures = regions ? picturesOf(regions) : null, model = backgroundModel(px, w, h, pictures);
  if (!model || model.meanY > 110) return false;
  const keep = !preserve || (pictures && !pictures.length) ? null
    : keepMaskAt(px, w, h, model, pictures ? pictures.map((r) => ({ ...pixelBox(r, w, h), found: true, type: r.type, light: r.light, panel: r.panel })) : imageBoxes);
  const slide = keep && pictures ? px.slice() : null; // as it was, for telling the slide from the pictures on it
  const orig = keep ? px.slice() : null;
  if (keep) paperEdges(orig, keep, w, h, model);
  const keptRamp = thr ? rampLut(185, 230) : null;
  if (model.small) markerBands(model.small, model.gw, model.gh, model.fill);
  inkMap(px, w, h, model, post || thr, gray, thr && !slide ? rampLut(150, 200) : null); // B&W: light tints straight to paper white
  if (slide) {
    // the detector decided what stays: everything else of the cut-out is printed like the rest of the slide
    // (white letters inside a picture's box are marks as well: kept, they would vanish on the paper)
    const inked = (j) => { const i = j * 4; return !!keep[j] || px[i] < 245 || px[i + 1] < 245 || px[i + 2] < 245; };
    const white = refineKeep(keep, slide, inked, w, h, regions);
    const tint = thr ? rampLut(150, 200) : null;
    for (let j = 0, i = 0; j < w * h; j++, i += 4) if (white[j]) px[i] = px[i + 1] = px[i + 2] = 255; else if (tint) px[i] = px[i + 1] = px[i + 2] = tint[px[i]];
  }
  if (keep) {
    for (let j = 0, i = 0; j < w * h; j++, i += 4) {
      if (!keep[j]) continue;
      px[i] = orig[i]; px[i + 1] = orig[i + 1]; px[i + 2] = orig[i + 2];
      // kept pictures in Grayscale: their own grey; in B&W: highlight tints and pale shading go to paper white first
      if (gray) {
        const r = orig[i], g = orig[i + 1], b = orig[i + 2], l = luma8(r, g, b);
        // B&W: a light, saturated tone is highlighter ink: paper white, or the threshold outlines every highlighted word
        px[i] = px[i + 1] = px[i + 2] = !thr ? l : l > 165 && Math.max(r, g, b) - Math.min(r, g, b) > 60 ? 255 : keptRamp[l];
      }
    }
  }
  // kept pictures are already plain grey (above). The adaptive threshold draws only edges, so a dark area of a
  // picture (hair, a dark shirt, a black frame) would come out hollow: those print solid, as they look
  let dark = null;
  if (thr && keep) {
    dark = new Uint8Array(w * h);
    // near-black only (every channel dark): deep reds and blues are colours, drawn by their edges like the rest
    for (let j = 0, i = 0; j < w * h; j++, i += 4) if (keep[j] && Math.max(orig[i], orig[i + 1], orig[i + 2]) < BW_SOLID) dark[j] = 1;
  }
  const split = thr && slide ? splitKept(orig, keep, w, h, regions, false) : null;
  if (split) evenTints(px, orig, w, h, split);
  if (thr) bwThreshold(px, w, h, windowSize);
  if (dark) for (let j = 0, i = 0; j < w * h; j++, i += 4) if (dark[j]) px[i] = px[i + 1] = px[i + 2] = 0;
  if (regions) out.kept = split ? paintKept(px, orig, keep, w, h, split, false) : keep;
  return true;
}

/** A light slide: the style ran over all of it, so the pictures get their own pixels back (grey in the grey styles). */
function restorePictures(px, orig, w, h, keep, gray) {
  for (let j = 0, i = 0; j < w * h; j++, i += 4) {
    if (!keep[j]) continue;
    const l = gray ? luma8(orig[i], orig[i + 1], orig[i + 2]) : 0;
    for (let c = 0; c < 3; c++) px[i + c] = gray ? l : orig[i + c];
  }
  return keep;
}

// ------------------------------------------------------------------ black & white
/** B&W: brightest channel (0..255) below which a kept picture's area prints solid black instead of as an outline. */
const BW_SOLID = 84;
/** Adaptive threshold: a pixel turns black when it is darker than its neighbourhood mean by `offset`. */
export function bwThreshold(px, w, h, windowSize = 34, offset = 10) {
  const n = w * h;
  const gray = new Uint8Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    gray[j] = BW_GAMMA[r === g && g === b ? r : luma8(r, g, b)];
  }
  // windowSize 0: one threshold for the whole page (a dark page that is not inverted keeps its dark background)
  if (!windowSize) {
    for (let i = 0, j = 0; j < n; i += 4, j++) px[i] = px[i + 1] = px[i + 2] = gray[j] < 128 ? 0 : 255;
    return;
  }
  const integ = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += gray[y * w + x];
      integ[(y + 1) * (w + 1) + x + 1] = integ[y * (w + 1) + x + 1] + rowSum;
    }
  }
  const half = Math.floor(windowSize / 2), W1 = w + 1;
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - half), yb = Math.min(h - 1, y + half), rows = yb - ya + 1;
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - half), xb = Math.min(w - 1, x + half);
      const sum = integ[(yb + 1) * W1 + xb + 1] - integ[ya * W1 + xb + 1] - integ[(yb + 1) * W1 + xa] + integ[ya * W1 + xa];
      const v = gray[y * w + x] < sum / ((xb - xa + 1) * rows) - offset ? 0 : 255;
      const i = (y * w + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = v;
    }
  }
}

// ------------------------------------------------------------------ ink remap
function hue2rgb(p, q, t) {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

/** Darken and saturate coloured ink (highlighters, pens) so it survives printing. */
export function inkRemap(px, power = 1.45, satGain = 1.25) {
  for (let i = 0; i < px.length; i += 4) {
    const R = px[i], G = px[i + 1], B = px[i + 2];
    if (R > 246 && G > 246 && B > 246) continue;
    const r = R / 255, g = G / 255, b = B / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let l = (mx + mn) / 2;
    if (mx - mn < 0.05) {
      if (l < 0.85) px[i] = px[i + 1] = px[i + 2] = jround(Math.pow(l, 1.3) * 255);
      continue;
    }
    const d = mx - mn;
    let s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    let hue = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hue /= 6;
    let k = power;
    if (hue >= 0.12 && hue <= 0.18) { hue -= 0.02; k = 1.6; }
    if (l < 0.96) l = Math.pow(l, k);
    s = Math.min(1, s * satGain);
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    px[i] = jround(hue2rgb(p, q, hue + 1 / 3) * 255);
    px[i + 1] = jround(hue2rgb(p, q, hue) * 255);
    px[i + 2] = jround(hue2rgb(p, q, hue - 1 / 3) * 255);
  }
}

// ------------------------------------------------------------------ filter chain
/**
 * filters: any of "invert" (Smart Invert), "posterize" (Clear Background), "grayscale", "threshold" (B&W).
 * preserve: keep diagrams and pictures as they are: the regions the detector found (lib/preserve/), or without any
 * (regions null) whatever this file finds by itself.
 * out.kept: 1 for every pixel of a picture that was kept.
 */
export function applyFilters(px, w, h, filters, preserve = false, windowSize = 34, { imageBoxes = null, regions = null, out = {} } = {}) {
  const inv = filters.includes("invert"), gray = filters.includes("grayscale");
  const thr = filters.includes("threshold"), post = filters.includes("posterize");
  if (!inv && !gray && !thr && !post) return;
  if (isBlank(px, w, h)) { px.fill(255); return; }
  // dark pages: background-aware, hue-preserving invert (light pages forced to invert fall through to the plain one)
  if (inv && invertDarkPage(px, w, h, { gray, thr, post, preserve, windowSize, imageBoxes, regions, out })) return;
  const orig = preserve && picturesOf(regions).length ? px.slice() : null;
  const keep = orig ? keepOnLight(orig, w, h, regions) : null, split = keep && thr ? splitKept(orig, keep, w, h, regions, true) : null;
  styleLightPage(px, w, h, { inv, gray, thr, post, windowSize, preserve: preserve && !regions, beforeThreshold: split && windowSize ? () => evenTints(px, orig, w, h, split) : null });
  if (orig) out.kept = split ? paintKept(px, orig, keep, w, h, split, true) : restorePictures(px, orig, w, h, keep, gray);
}

function styleLightPage(px, w, h, { inv, gray, thr, post, windowSize, preserve, beforeThreshold }) {
  const mask = inv && preserve ? regionMask(w, h, findDiagramRegions(px, w, h)) : null;
  const count = inv + gray + thr + post;
  if (inv && count === 1) {
    for (let j = 0, i = 0; j < w * h; j++, i += 4) {
      if (mask && mask[j]) continue;
      px[i] = 255 - px[i]; px[i + 1] = 255 - px[i + 1]; px[i + 2] = 255 - px[i + 2];
    }
    return;
  }
  if (gray && count === 1) {
    for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = GRAY_CURVE[luma8(px[i], px[i + 1], px[i + 2])];
    return;
  }
  if (thr && count === 1) { beforeThreshold?.(); bwThreshold(px, w, h, windowSize); return; }
  for (let j = 0, i = 0; j < w * h; j++, i += 4) {
    let r = px[i], g = px[i + 1], b = px[i + 2];
    if (inv && !(mask && mask[j])) { r = 255 - r; g = 255 - g; b = 255 - b; }
    if (gray) { const y = luma8(r, g, b); r = g = b = thr ? y : GRAY_CURVE[y]; }
    if (post && !thr) {
      if ((r + g + b) / 3 > 240) r = g = b = 255;
      else { r = Math.min(255, jround(r * 1.2)); g = Math.min(255, jround(g * 1.2)); b = Math.min(255, jround(b * 1.2)); }
    }
    px[i] = r; px[i + 1] = g; px[i + 2] = b;
  }
  // light page: highlighter tints go to paper white first, or the adaptive threshold traces their edges
  if (thr) { if (!inv && windowSize) bwPrep(px, 205, 235); beforeThreshold?.(); bwThreshold(px, w, h, windowSize); }
  if (!gray && !thr) inkRemap(px);
}

// ------------------------------------------------------------------ deepen faint ink
/** In place: every row (horizontal) or column of the w×h array a becomes its running max (or min) over ±r. */
function runExtreme(a, w, h, r, horizontal, isMax, line, pre, suf) {
  const len = horizontal ? w : h, lines = horizontal ? h : w, st = horizontal ? 1 : w, k = 2 * r + 1;
  for (let l = 0; l < lines; l++) {
    const base = horizontal ? l * w : l;
    for (let i = 0, p = base; i < len; i++, p += st) line[i] = a[p];
    // van Herk / Gil–Werman: block prefix and suffix extremes give any window of k values in O(1)
    if (isMax) {
      for (let i = 0; i < len; i++) pre[i] = i % k === 0 || line[i] > pre[i - 1] ? line[i] : pre[i - 1];
      for (let i = len - 1; i >= 0; i--) suf[i] = i === len - 1 || (i + 1) % k === 0 || line[i] > suf[i + 1] ? line[i] : suf[i + 1];
      for (let i = 0, p = base; i < len; i++, p += st) { const s1 = suf[i - r < 0 ? 0 : i - r], p1 = pre[i + r >= len ? len - 1 : i + r]; a[p] = s1 > p1 ? s1 : p1; }
    } else {
      for (let i = 0; i < len; i++) pre[i] = i % k === 0 || line[i] < pre[i - 1] ? line[i] : pre[i - 1];
      for (let i = len - 1; i >= 0; i--) suf[i] = i === len - 1 || (i + 1) % k === 0 || line[i] < suf[i + 1] ? line[i] : suf[i + 1];
      for (let i = 0, p = base; i < len; i++, p += st) { const s1 = suf[i - r < 0 ? 0 : i - r], p1 = pre[i + r >= len ? len - 1 : i + r]; a[p] = s1 < p1 ? s1 : p1; }
    }
  }
}

/**
 * Deepen faint ink: pencil, light pen and pale labels get darker, the paper and flat tints do not.
 * The paper level around each pixel is a morphological closing of its luminance (a max then a min over
 * a small window), which removes thin dark marks but keeps large areas, so only marks thinner than the
 * window are found. Each mark's contrast with that paper level is multiplied by up to 2.6; a pixel
 * within 6 levels of its paper is never changed.
 */
export function deepenInk(px, w, h, darkPage = false) {
  // on a dark slide the same is done to the negative: faint light marks on dark paper get brighter
  const n = w * h, Y = new Uint8Array(n), flip = darkPage ? 255 : 0;
  for (let i = 0, j = 0; j < n; i += 4, j++) Y[j] = flip ^ ((px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8);
  // the paper level is found at half size: each 2×2 cell keeps its darkest value, so a thin mark survives
  // the shrink and the edge of a flat tint stays at the tint level
  const hw = (w + 1) >> 1, hh = (h + 1) >> 1, paper = new Uint8Array(hw * hh).fill(255);
  for (let y = 0; y < h; y++) {
    const row = (y >> 1) * hw;
    for (let x = 0; x < w; x++) { const v = Y[y * w + x], k = row + (x >> 1); if (v < paper[k]) paper[k] = v; }
  }
  const r = Math.max(1, Math.round(Math.min(w, h) / 280));
  const L = Math.max(hw, hh), line = new Uint8Array(L), pre = new Uint8Array(L), suf = new Uint8Array(L);
  runExtreme(paper, hw, hh, r, true, true, line, pre, suf);
  runExtreme(paper, hw, hh, r, false, true, line, pre, suf);
  runExtreme(paper, hw, hh, r, true, false, line, pre, suf);
  runExtreme(paper, hw, hh, r, false, false, line, pre, suf);
  for (let y = 0, j = 0; y < h; y++) {
    const row = (y >> 1) * hw;
    for (let x = 0; x < w; x++, j++) {
      const d = paper[row + (x >> 1)] - Y[j];
      if (d <= 6) continue;
      const t = d >= 30 ? 1 : (d - 6) / 24, delta = Math.round(d * 1.6 * t * t * (3 - 2 * t)), i = j * 4; // the luminance taken off
      if (darkPage) {
        px[i] = px[i] + delta < 255 ? px[i] + delta : 255;
        px[i + 1] = px[i + 1] + delta < 255 ? px[i + 1] + delta : 255;
        px[i + 2] = px[i + 2] + delta < 255 ? px[i + 2] + delta : 255;
      } else {
        px[i] = px[i] > delta ? px[i] - delta : 0;
        px[i + 1] = px[i + 1] > delta ? px[i + 1] - delta : 0;
        px[i + 2] = px[i + 2] > delta ? px[i + 2] - delta : 0;
      }
    }
  }
}

// ------------------------------------------------------------------ page touch-ups
function isNoop(ft) {
  return !ft || ((ft.invertMode ?? "auto") === "auto" && !(Number(ft.brightnessOffset) || 0) && !(Number(ft.contrastOffset) || 0)
    && !ft.deepenInk && !ft.skipLogoRemoval && !(ft.regions?.length));
}

export function resolveMode(filters, ft) {
  const mode = ft?.invertMode ?? "auto";
  const skipLogo = !!ft?.skipLogoRemoval;
  if (mode === "keep-original") return { filters: [], skipAll: true, skipLogo: true, skipAuto: true };
  if (mode === "skip-invert") return { filters: filters.filter((f) => f !== "invert"), skipAll: false, skipLogo };
  if (mode === "force-invert") return { filters: filters.includes("invert") ? [...filters] : ["invert", ...filters], skipAll: false, skipLogo };
  return { filters: [...filters], skipAll: false, skipLogo, auto: true };
}

function act(px, i, action, orig) {
  if (action === "preserve") { if (orig) { px[i] = orig[i]; px[i + 1] = orig[i + 1]; px[i + 2] = orig[i + 2]; } }
  else if (action === "erase") px[i] = px[i + 1] = px[i + 2] = 255;
  else if (action === "invert") {
    // the original flipped (so a dark snippet on a white page turns white with dark text), and a near-white result goes to paper white
    const s = orig || px, r = 255 - s[i], g = 255 - s[i + 1], b = 255 - s[i + 2];
    if (r >= 205 && g >= 205 && b >= 205) px[i] = px[i + 1] = px[i + 2] = 255;
    else { px[i] = r; px[i + 1] = g; px[i + 2] = b; }
  }
  else if (action === "boost") { px[i] = BOOST[px[i]]; px[i + 1] = BOOST[px[i + 1]]; px[i + 2] = BOOST[px[i + 2]]; }
}

/** Call fn(i) for the RGBA offset i of every pixel inside a region (box, oval or polygon, in percent of the page). */
function eachRegionPixel(w, h, reg, fn) {
  if (!(reg.shape === "polygon" && reg.points?.length >= 3)) {
    const { x, y, rw, rh, x0, y0, x1, y1 } = boxOf(reg, w, h);
    const round = reg.shape === "circle" || reg.shape === "ellipse";
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        if (round) {
          const nx = (xx - (x + rw / 2)) / (rw / 2), ny = (yy - (y + rh / 2)) / (rh / 2);
          if (nx * nx + ny * ny > 1) continue;
        }
        fn((yy * w + xx) * 4);
      }
    }
    return;
  }
  eachPolygonPixel(w, h, reg, fn);
}

function eachPolygonPixel(w, h, reg, fn) {
  const pts = reg.points;
  const xs = pts.map((p) => (p.x / 100) * w), ys = pts.map((p) => (p.y / 100) * h);
  const lo = Math.max(0, Math.floor(Math.min(h, ...ys))), hi = Math.min(h, Math.ceil(Math.max(0, ...ys)));
  const cross = [];
  for (let row = lo; row < hi; row++) {
    const yc = row + 0.5;
    cross.length = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      if ((ys[i] <= yc && ys[j] > yc) || (ys[j] <= yc && ys[i] > yc)) cross.push(xs[i] + ((yc - ys[i]) / (ys[j] - ys[i])) * (xs[j] - xs[i]));
    }
    if (cross.length < 2) continue;
    cross.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cross.length; k += 2) {
      const a = Math.max(0, Math.ceil(cross[k] - 0.5)), b = Math.min(w, Math.ceil(cross[k + 1] - 0.5));
      for (let x = a; x < b; x++) fn((row * w + x) * 4);
    }
  }
}

function boxOf(reg, w, h) {
  const x = jround((reg.x / 100) * w), y = jround((reg.y / 100) * h);
  const rw = Math.max(1, jround((reg.width / 100) * w)), rh = Math.max(1, jround((reg.height / 100) * h));
  return { x, y, rw, rh, x0: Math.max(0, x), y0: Math.max(0, y), x1: Math.min(w, x + rw), y1: Math.min(h, y + rh) };
}

/**
 * Protect Area: the original pixels inside the box, blended into the filtered page over the last
 * ~2 px of its edge, so the kept area has no hard seam or dark halo around it.
 */
function restoreRegion(px, w, h, reg, orig) {
  const fx = (reg.x / 100) * w, fy = (reg.y / 100) * h, fw = (reg.width / 100) * w, fh = (reg.height / 100) * h;
  const x0 = Math.max(0, Math.floor(fx)), y0 = Math.max(0, Math.floor(fy));
  const x1 = Math.min(w, Math.ceil(fx + fw)), y1 = Math.min(h, Math.ceil(fy + fh));
  const round = reg.shape === "circle" || reg.shape === "ellipse";
  const F = Math.max(1.5, Math.min(3, Math.min(w, h) / 700)); // feather width in pixels
  const cx = fx + fw / 2, cy = fy + fh / 2, rx = fw / 2, ry = fh / 2;
  for (let y = y0; y < y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x < x1; x++) {
      const pxc = x + 0.5;
      let d; // distance inside the edge, in pixels
      if (round) {
        const nx = (pxc - cx) / rx, ny = (py - cy) / ry, r = Math.sqrt(nx * nx + ny * ny);
        d = (1 - r) * Math.min(rx, ry);
      } else d = Math.min(pxc - fx, fx + fw - pxc, py - fy, fy + fh - py);
      if (d <= 0) continue;
      const i = (y * w + x) * 4;
      if (d >= F) { px[i] = orig[i]; px[i + 1] = orig[i + 1]; px[i + 2] = orig[i + 2]; continue; }
      const a = d / F, b = 1 - a;
      px[i] = jround(orig[i] * a + px[i] * b);
      px[i + 1] = jround(orig[i + 1] * a + px[i + 1] * b);
      px[i + 2] = jround(orig[i + 2] * a + px[i + 2] * b);
    }
  }
}

function drawRegion(px, w, h, reg, orig) {
  if (reg.action === "preserve" && reg.shape !== "polygon") { if (orig) restoreRegion(px, w, h, reg, orig); return; }
  if (reg.action === "invert") { invertRegion(px, w, h, reg, orig); return; }
  eachRegionPixel(w, h, reg, (i) => act(px, i, reg.action, orig));
}

/**
 * Invert zone. A zone drawn loosely around a pasted dark snippet would also flip the white paper around
 * it to black, so when the zone holds a solid dark block (the rows and columns that are mostly dark,
 * at least half dark inside) with paper around it, only that block is flipped. Any other zone is flipped whole: on a
 * dark slide the paper around the block is dark too, and is not a snippet's edge.
 */
function invertRegion(px, w, h, reg, orig) {
  const src = orig || px;
  const isDark = (i) => src[i] * 77 + src[i + 1] * 150 + src[i + 2] * 29 < 96 * 256;
  const rows = new Uint32Array(h), cols = new Uint32Array(w);
  eachRegionPixel(w, h, reg, (i) => { if (isDark(i)) { const p = i >> 2, x = p % w; rows[(p - x) / w]++; cols[x]++; } });
  // the longest run of lines holding at least 60% of the darkest line's dark pixels, around that line
  const run = (counts) => {
    let peak = 0;
    for (let k = 1; k < counts.length; k++) if (counts[k] > counts[peak]) peak = k;
    if (!counts[peak]) return null;
    const min = counts[peak] * 0.6;
    let lo = peak, hi = peak;
    while (lo > 0 && counts[lo - 1] >= min) lo--;
    while (hi < counts.length - 1 && counts[hi + 1] >= min) hi++;
    return [lo, hi];
  };
  const ry = run(rows), rx = run(cols);
  let block = null;
  if (ry && rx) {
    let dark = 0, all = 0;
    for (let y = ry[0]; y <= ry[1]; y++) for (let x = rx[0]; x <= rx[1]; x++) { all++; if (isDark((y * w + x) * 4)) dark++; }
    if (dark / all > 0.5 && all > 64) block = { x0: rx[0], x1: rx[1], y0: ry[0], y1: ry[1] };
  }
  if (block) {
    let dark = 0, all = 0;
    eachRegionPixel(w, h, reg, (i) => {
      const p = i >> 2, x = p % w, y = (p - x) / w;
      if (x < block.x0 || x > block.x1 || y < block.y0 || y > block.y1) { all++; if (isDark(i)) dark++; }
    });
    if (dark > all / 2) block = null;
  }
  const R = 2; // the block's soft (anti-aliased) edge, between dark and paper: paper white, not a grey outline
  eachRegionPixel(w, h, reg, (i) => {
    if (block) {
      const p = i >> 2, x = p % w, y = (p - x) / w;
      if (x < block.x0 - R || x > block.x1 + R || y < block.y0 - R || y > block.y1 + R) return;
      if (x < block.x0 || x > block.x1 || y < block.y0 || y > block.y1) { if (isDark(i)) act(px, i, "invert", orig); else px[i] = px[i + 1] = px[i + 2] = 255; return; }
    }
    act(px, i, "invert", orig);
  });
}

/** Per-page brightness/contrast (each ±40) and the page's zones (painted regions). */
export function pageTouchUp(px, w, h, orig, ft) {
  if (isNoop(ft)) return;
  const bright = jround(Math.min(40, Math.max(-40, Number(ft.brightnessOffset) || 0)));
  const contrast = jround(Math.min(40, Math.max(-40, Number(ft.contrastOffset) || 0)));
  if (bright || contrast) {
    const c = contrast * 1.6, factor = (259 * (c + 255)) / (255 * (259 - c)), shift = bright * 1.8;
    const lut = new Uint8Array(256);
    for (let v = 0; v < 256; v++) lut[v] = v >= 250 && bright >= 0 ? 255 : Math.min(255, Math.max(0, jround(factor * (v - 128) + 128 + shift)));
    for (let i = 0; i < px.length; i += 4) { px[i] = lut[px[i]]; px[i + 1] = lut[px[i + 1]]; px[i + 2] = lut[px[i + 2]]; }
  }
  const regions = ft.regions || [];
  for (const r of regions) if (r.action === "preserve") drawRegion(px, w, h, r, orig);
  for (const r of regions) if (r.action !== "preserve") drawRegion(px, w, h, r, orig);
}

// ------------------------------------------------------------------ fine-tune (the whole document)
export const TUNE_DEFAULT = Object.freeze({ brightness: 0, contrast: 0, saturation: 0, sharpen: 0 });
export const TUNE_RANGE = { brightness: [-40, 40], contrast: [-40, 40], saturation: [-100, 100], sharpen: [0, 100] };
const tuneVal = (t, k) => Math.min(TUNE_RANGE[k][1], Math.max(TUNE_RANGE[k][0], Math.round(Number(t?.[k]) || 0)));
export const tuneActive = (t) => !!t && Object.keys(TUNE_RANGE).some((k) => tuneVal(t, k) !== 0);

/**
 * Brightness, contrast, saturation and sharpening for every page, after the style. The brightness and contrast
 * curves keep pure white and pure black where they are, so the paper stays white whichever way they move.
 */
export function applyTune(px, w, h, t) {
  if (!tuneActive(t)) return;
  const bright = tuneVal(t, "brightness"), contrast = tuneVal(t, "contrast"), sat = tuneVal(t, "saturation"), sharp = tuneVal(t, "sharpen");
  if (sharp) sharpen(px, w, h, (sharp / 100) * 1.5, Math.min(4, Math.max(1, Math.round(w / 1000))));
  if (bright || contrast) {
    const gamma = 2 ** (-bright / 40), k = 2 ** (contrast / 40);
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      const x = (v / 255) ** gamma;
      lut[v] = 255 * (x < 0.5 ? 0.5 * (2 * x) ** k : 1 - 0.5 * (2 - 2 * x) ** k);
    }
    for (let i = 0; i < px.length; i += 4) { px[i] = lut[px[i]]; px[i + 1] = lut[px[i + 1]]; px[i + 2] = lut[px[i + 2]]; }
  }
  if (sat) {
    const f = 1 + sat / 100;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      if (r === g && g === b) continue; // greys (and the white paper) have no colour to change
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      px[i] = l + (r - l) * f; px[i + 1] = l + (g - l) * f; px[i + 2] = l + (b - l) * f;
    }
  }
}

/** Unsharp mask: each channel moves away from its box-blurred neighbourhood (radius r) by `amount`. */
function sharpen(px, w, h, amount, r) {
  const row = w * 4, span = 2 * r + 1, area = span * span;
  const hs = new Uint16Array(px.length); // horizontal sums over 2r+1 pixels (at most 255 × 9)
  for (let y = 0; y < h; y++) {
    const o = y * row;
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let d = -r; d <= r; d++) sum += px[o + Math.min(w - 1, Math.max(0, d)) * 4 + c];
      for (let x = 0; x < w; x++) {
        hs[o + x * 4 + c] = sum;
        sum += px[o + Math.min(w - 1, x + r + 1) * 4 + c] - px[o + Math.max(0, x - r) * 4 + c];
      }
    }
  }
  const col = new Int32Array(w * 3); // vertical running sums of hs, per column and channel
  for (let d = -r; d <= r; d++) {
    const o = Math.min(h - 1, Math.max(0, d)) * row;
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) col[x * 3 + c] += hs[o + x * 4 + c];
  }
  for (let y = 0; y < h; y++) {
    const o = y * row, add = Math.min(h - 1, y + r + 1) * row, sub = Math.max(0, y - r) * row;
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        const i = o + x * 4 + c, v = px[i], j = x * 3 + c;
        px[i] = v + amount * (v - col[j] / area);
        col[j] += hs[add + x * 4 + c] - hs[sub + x * 4 + c];
      }
    }
  }
}

/**
 * Full per-page pipeline. msg: { filters, preserveImages, regions, weight, windowSize, masks, finalTouch, tune }.
 * regions: what the detector found on this page (shares of it); without them the page's own light boxes are kept.
 * weight: "fine", "standard" or "bold" ink (keep.js); windowSize: its threshold window at this render size.
 * masks: the logo masks (zones.js) with a template (tpl) or a known shift for this page (track.js).
 * msg.maskShifts is set to where each mask was placed, so the page can show and reuse it.
 */
export function processPage(px, w, h, msg) {
  const ft = msg.finalTouch;
  const windowSize = msg.windowSize || INK_WINDOW[msg.weight] || INK_WINDOW.standard;
  // Protect zones put back the original pixels and Invert zones flip them, so both need a copy of the page as rendered
  const orig = ft?.regions?.some((r) => r.action === "preserve" || r.action === "invert") ? px.slice() : null;
  const mode = resolveMode(msg.filters || [], ft);
  // the logo masks are found on the page as rendered, before any filter changes it
  const masks = mode.skipLogo ? [] : msg.masks || [];
  const shifts = placeMasks(px, w, h, masks);
  msg.maskShifts = shifts;
  // "auto" Smart Invert only flips dark pages; an already-light page keeps its background
  // (blank pages still go through applyFilters, which turns them pure white).
  let filters = mode.filters;
  // (a dark slide nearly covered by pasted light cards is still a dark one: the detector says so)
  const margins = !!msg.preserveImages && !!msg.regions?.some((r) => r.margins);
  const blank = isBlank(px, w, h), light = blank || (!margins && isLightPage(px, w, h));
  if (mode.auto && !msg.invertAll && filters.includes("invert") && !blank && light) filters = filters.filter((f) => f !== "invert");
  // Deepen faint ink runs first, so the style filters (which clear faint marks as background) see the stronger marks
  if (ft?.deepenInk && !blank) deepenInk(px, w, h, !light);
  // adaptive Black & White only inks marks darker than their surroundings, which would blank a dark page
  // that is not being inverted (light text on a dark background), so such pages use one global threshold
  const keepDark = filters.includes("threshold") && !filters.includes("invert") && !blank && !light;
  if (!mode.skipAll && filters.length) {
    const preserve = !!msg.preserveImages && !mode.skipAuto, regions = preserve && msg.regions ? msg.regions : null;
    if (regions && !blank && picturesOf(regions).some(isWhole)) ownTones(px, { gray: filters.includes("grayscale"), thr: filters.includes("threshold") });
    else {
      const out = {};
      applyFilters(px, w, h, filters, preserve, keepDark ? 0 : windowSize, { imageBoxes: msg.imageBoxes, regions, out });
      if (msg.weight && filters.some((f) => f !== "invert")) {
        const guard = regions ? guardMask(out.kept, w, h, regions) : null;
        if (filters.includes("posterize") || filters.includes("threshold")) despeckle(px, w, h, guard);
        inkWeight(px, w, h, strokeGrow(msg.weight, filters), guard);
      }
    }
  }
  pageTouchUp(px, w, h, orig, ft);
  if (!mode.skipAll && msg.tune) applyTune(px, w, h, msg.tune);
  masks.forEach((m, k) => drawRegion(px, w, h, maskRegion(shiftMask(m, shifts[k]?.found ? shifts[k] : null)), null));
  return px;
}

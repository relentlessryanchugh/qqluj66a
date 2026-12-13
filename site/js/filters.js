// Pixel pipeline for PDF page images.
// Works on RGBA Uint8ClampedArray buffers in place. Pure functions, no DOM, so it
// runs in a Web Worker and in Node tests alike.

export const INK_WINDOW = { fine: 22, standard: 34, bold: 48 };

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

// ------------------------------------------------------------------ black & white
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
 * preserve: keep detected light diagram boxes un-inverted.
 */
export function applyFilters(px, w, h, filters, preserve = false, windowSize = 34) {
  const inv = filters.includes("invert"), gray = filters.includes("grayscale");
  const thr = filters.includes("threshold"), post = filters.includes("posterize");
  if (!inv && !gray && !thr && !post) return;
  if (isBlank(px, w, h)) { px.fill(255); return; }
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
  if (thr && count === 1) { bwThreshold(px, w, h, windowSize); return; }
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
  if (thr) bwThreshold(px, w, h, windowSize);
  if (!gray && !thr) inkRemap(px);
}

// ------------------------------------------------------------------ page touch-ups
function isNoop(ft) {
  return !ft || ((ft.invertMode ?? "auto") === "auto" && !(Number(ft.brightnessOffset) || 0)
    && !(Number(ft.contrastOffset) || 0) && !ft.skipLogoRemoval && !ft.skipAutoPreserve && !(ft.regions?.length));
}

export function resolveMode(filters, ft) {
  const mode = ft?.invertMode ?? "auto";
  const skipLogo = !!ft?.skipLogoRemoval, skipAuto = !!ft?.skipAutoPreserve;
  if (mode === "keep-original") return { filters: [], skipAll: true, skipLogo: true, skipAuto: true };
  if (mode === "skip-invert") return { filters: filters.filter((f) => f !== "invert"), skipAll: false, skipLogo, skipAuto };
  if (mode === "force-invert") return { filters: filters.includes("invert") ? [...filters] : ["invert", ...filters], skipAll: false, skipLogo, skipAuto };
  return { filters: [...filters], skipAll: false, skipLogo, skipAuto, auto: true };
}

function act(px, i, action, orig) {
  if (action === "preserve") { if (orig) { px[i] = orig[i]; px[i + 1] = orig[i + 1]; px[i + 2] = orig[i + 2]; } }
  else if (action === "erase") px[i] = px[i + 1] = px[i + 2] = 255;
  else if (action === "invert") { px[i] = 255 - px[i]; px[i + 1] = 255 - px[i + 1]; px[i + 2] = 255 - px[i + 2]; }
  else if (action === "boost") { px[i] = BOOST[px[i]]; px[i + 1] = BOOST[px[i + 1]]; px[i + 2] = BOOST[px[i + 2]]; }
}

function drawPolygon(px, w, h, reg, orig) {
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
      for (let x = a; x < b; x++) act(px, (row * w + x) * 4, reg.action, orig);
    }
  }
}

function boxOf(reg, w, h) {
  const x = jround((reg.x / 100) * w), y = jround((reg.y / 100) * h);
  const rw = Math.max(1, jround((reg.width / 100) * w)), rh = Math.max(1, jround((reg.height / 100) * h));
  return { x, y, rw, rh, x0: Math.max(0, x), y0: Math.max(0, y), x1: Math.min(w, x + rw), y1: Math.min(h, y + rh) };
}

function drawRegion(px, w, h, reg, orig) {
  if (reg.shape === "polygon" && reg.points?.length >= 3) { drawPolygon(px, w, h, reg, orig); return; }
  const { x, y, rw, rh, x0, y0, x1, y1 } = boxOf(reg, w, h);
  const round = reg.shape === "circle" || reg.shape === "ellipse";
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      if (round) {
        const nx = (xx - (x + rw / 2)) / (rw / 2), ny = (yy - (y + rh / 2)) / (rh / 2);
        if (nx * nx + ny * ny > 1) continue;
      }
      act(px, (yy * w + xx) * 4, reg.action, orig);
    }
  }
}

/** Per-page brightness/contrast (each ±40) and painted regions. */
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

/** Paint a logo/watermark box (percent of the page) white. shape: "rectangle" or "ellipse". */
export function whiteoutBox(px, w, h, sel) {
  drawRegion(px, w, h, { ...sel, shape: sel.shape === "rectangle" ? "rectangle" : "ellipse", action: "erase" }, null);
}

/** Full per-page pipeline. msg: { filters, preserveImages, inkWeight, windowSize, logoSelections, finalTouch } */
export function processPage(px, w, h, msg) {
  const ft = msg.finalTouch;
  const ink = msg.inkWeight;
  const windowSize = msg.windowSize || (ink === "fine" || ink === "bold" ? INK_WINDOW[ink] : 34);
  const orig = ft && ft.invertMode !== "keep-original" && ft.regions?.some((r) => r.action === "preserve") ? px.slice() : null;
  const mode = resolveMode(msg.filters || [], ft);
  // "auto" Smart Invert only flips dark pages; an already-light page keeps its background
  // (blank pages still go through applyFilters, which turns them pure white).
  let filters = mode.filters;
  if (mode.auto && !msg.invertAll && filters.includes("invert") && !isBlank(px, w, h) && isLightPage(px, w, h)) filters = filters.filter((f) => f !== "invert");
  // adaptive Black & White only inks marks darker than their surroundings, which would blank a dark page
  // that is not being inverted (light text on a dark background), so such pages use one global threshold
  const keepDark = filters.includes("threshold") && !filters.includes("invert") && !isBlank(px, w, h) && !isLightPage(px, w, h);
  if (!mode.skipAll && filters.length) applyFilters(px, w, h, filters, !!msg.preserveImages && !mode.skipAuto, keepDark ? 0 : windowSize);
  pageTouchUp(px, w, h, orig, ft);
  if (!mode.skipLogo) for (const sel of msg.logoSelections || []) whiteoutBox(px, w, h, sel);
  return px;
}

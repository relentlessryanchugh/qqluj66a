// The Notes Enhancer's page processing. Pure: RGBA pixels in, RGBA pixels out, so it runs in a worker and in Node tests.
// The dark-to-white conversion itself is the site's Smart Invert (filters.js); this adds what the enhancer needs around
// it: preserved regions from the detector, stroke weight, speckle removal and logo boxes.
import { processPage } from "../filters.js?v=a7ed2608d6";

/** Filters of each mode: every one starts by turning a dark background white. */
export const MODES = {
  color: ["invert", "posterize"],
  gray: ["invert", "posterize", "grayscale"],
  bw: ["invert", "posterize", "grayscale", "threshold"],
};
/** Stroke weights: the stroke an ordinary 7 px pen line ends up with at the reference width. */
export const WEIGHTS = {
  fine: { label: "Crisp (Fine)", px: 5, grow: -1 },
  standard: { label: "Balanced (Standard)", px: 7, grow: 0 },
  deep: { label: "Bold (Deep)", px: 9, grow: 1 },
};
export const REFERENCE_WIDTH = 1600; // pixels across one slide on A4 at about 200 DPI

const luma = (r, g, b) => (r * 77 + g * 150 + b * 29) >> 8;

/** Per-channel minimum (dark = true) or maximum over a (2r+1)² square, into a new array. */
function extreme(px, w, h, r, dark) {
  const pass = (src, count, step, lines, lineStep) => {
    const dst = new Uint8ClampedArray(src.length);
    for (let l = 0; l < lines; l++) for (let k = 0; k < count; k++) {
      const at = l * lineStep + k * step;
      for (let c = 0; c < 3; c++) {
        let v = src[at + c];
        for (let d = 1; d <= r; d++) {
          if (k >= d) { const q = src[at - d * step + c]; if (dark ? q < v : q > v) v = q; }
          if (k + d < count) { const q = src[at + d * step + c]; if (dark ? q < v : q > v) v = q; }
        }
        dst[at + c] = v;
      }
      dst[at + 3] = 255;
    }
    return dst;
  };
  return pass(pass(px, w, 4, h, w * 4), h, w * 4, w, 4);
}

/**
 * Make ink strokes on white paper thicker (grow 1) or thinner (grow -1), by about one pixel on each side at
 * REFERENCE_WIDTH and proportionally less in a smaller render, so the preview matches the print. Thinning never
 * removes a stroke: one that would disappear keeps its own pixels. keep: 1 = leave this pixel alone.
 */
export function inkWeight(px, w, h, grow, keep = null) {
  if (!grow) return px;
  const size = w / REFERENCE_WIDTH, r = Math.max(1, Math.round(size)), amount = Math.min(1, size / r);
  const moved = extreme(px, w, h, r, grow > 0);
  const back = grow < 0 ? extreme(moved, w, h, r, true) : null; // thinned, then grown again: what is missing here was lost
  for (let j = 0, i = 0; j < w * h; j++, i += 4) {
    if (keep?.[j]) continue;
    if (back && luma(back[i], back[i + 1], back[i + 2]) - luma(px[i], px[i + 1], px[i + 2]) > 40) continue;
    for (let c = 0; c < 3; c++) px[i + c] += (moved[i + c] - px[i + c]) * amount;
  }
  return px;
}

const RING = [-2, 0, 2, 0, 0, -2, 0, 2, -2, -1, -2, 1, 2, -1, 2, 1, -1, -2, 1, -2, -1, 2, 1, 2, -2, -2, 2, -2, -2, 2, 2, 2];
/** Remove specks: marks of at most 3 pixels with nothing but paper around them. Paper-like tints go to pure white. */
export function despeckle(px, w, h, keep = null) {
  const ink = new Uint8Array(w * h);
  for (let j = 0, i = 0; j < w * h; j++, i += 4) {
    if (keep?.[j]) { ink[j] = 1; continue; }
    const l = luma(px[i], px[i + 1], px[i + 2]);
    if (l >= 250) px[i] = px[i + 1] = px[i + 2] = 255;
    else if (l < 235) ink[j] = 1;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = y * w + x;
    if (!ink[j] || keep?.[j]) continue;
    // a ring two pixels away first: nearly every stroke is caught by its first few checks
    let ring = false;
    for (let k = 0; k < 16 && !ring; k++) {
      const X = x + RING[k * 2], Y = y + RING[k * 2 + 1];
      ring = X >= 0 && Y >= 0 && X < w && Y < h && !!ink[Y * w + X];
    }
    if (ring) continue;
    let inner = 0;
    for (let Y = Math.max(0, y - 1); Y <= Math.min(h - 1, y + 1); Y++) for (let X = Math.max(0, x - 1); X <= Math.min(w - 1, x + 1); X++) inner += ink[Y * w + X];
    if (inner <= 3) px[j * 4] = px[j * 4 + 1] = px[j * 4 + 2] = 255;
  }
  return px;
}

const pixelBox = (r, w, h) => ({ x0: Math.max(0, Math.floor(r.x * w)), y0: Math.max(0, Math.floor(r.y * h)), x1: Math.min(w, Math.ceil((r.x + r.w) * w)), y1: Math.min(h, Math.ceil((r.y + r.h) * h)) });
const isWhole = (r) => r.w >= 0.99 && r.h >= 0.99;

/** Grey for pictures in the print modes: their own tones, with the shadows lifted so a dark photo is not a black block. */
export const softGray = (l, lift) => (lift ? Math.round(255 * Math.pow(l / 255, 0.8) * 0.88 + 30) : l);

/**
 * Process one page in place. msg: { mode, weight, preserve (bool), regions (shares of the page, from the detector),
 * dark (bool, from the detector), masks (shares), windowSize }.
 * Regions drawn only with thin strokes on the slide's own background (lineArt) are not pasted back: their pale lines
 * would vanish on white paper. They are redrawn in dark ink like the text, but never thinned or cleaned.
 */
export function enhancePage(px, w, h, msg) {
  const mode = MODES[msg.mode] ? msg.mode : "color";
  const regions = msg.preserve ? msg.regions || [] : [];
  const grow = (WEIGHTS[msg.weight] || WEIGHTS.standard).grow;
  const pictures = regions.filter((r) => !r.lineArt);
  const tone = (src, i) => {
    if (mode === "color") { px[i] = src[i]; px[i + 1] = src[i + 1]; px[i + 2] = src[i + 2]; }
    else px[i] = px[i + 1] = px[i + 2] = softGray(luma(src[i], src[i + 1], src[i + 2]), mode === "bw");
  };
  if (pictures.some(isWhole)) {
    // the whole slide is a picture: its own pixels, only made grey
    for (let i = 0; i < px.length; i += 4) tone(px, i);
  } else {
    const n = w * h, keep = regions.length ? new Uint8Array(n) : null; // not touched by stroke weight and clean-up
    const base = { windowSize: msg.windowSize, invertAll: false };
    let kept = null, orig = null;
    if (pictures.length) {
      // on a dark slide Smart Invert cuts each picture out of the slide, so no dark block is left around it; on a
      // light page the original pixels are simply kept
      kept = px.slice();
      if (msg.dark) orig = px.slice();
      if (msg.dark) processPage(kept, w, h, { ...base, filters: MODES.color, preserveImages: true, imageBoxes: pictures.map((r) => pixelBox(r, w, h)) });
    }
    processPage(px, w, h, { ...base, filters: MODES[mode], preserveImages: false });
    for (const r of regions) {
      const b = pixelBox(r, w, h), picture = kept && !r.lineArt;
      const stray = picture && msg.dark ? strayMarks(kept, orig, w, b, h) : null;
      for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) {
        const j = y * w + x;
        const mark = stray ? stray[(y - b.y0) * (b.x1 - b.x0) + x - b.x0] : 0;
        if (mark === 2) px[j * 4] = px[j * 4 + 1] = px[j * 4 + 2] = 255;
        else if (picture && !mark) tone(kept, j * 4);
        if (keep) keep[j] = 1;
      }
    }
    despeckle(px, w, h, keep);
    inkWeight(px, w, h, grow, grow < 0 ? keep : keep && pictureMask(pictures, w, h));
  }
  for (const m of msg.masks || []) {
    const b = pixelBox(m, w, h);
    for (let y = b.y0; y < b.y1; y++) px.fill(255, (y * w + b.x0) * 4, (y * w + b.x1) * 4);
  }
  return px;
}

/**
 * Writing that reaches into a picture's box. Kept as it is, its pale ink would vanish on white paper, so it is left to
 * the normal conversion. kept: the slide with its background gone; orig: the slide as it was. Returns a mask over box
 * b of every small mark that stands by itself on the dark slide: 1 for writing, 2 for a crumb too small to be any.
 */
function strayMarks(kept, orig, w, b, h) {
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0, n = bw * bh, seen = new Uint8Array(n), out = new Uint8Array(n);
  const at = (j) => ((b.y0 + Math.floor(j / bw)) * w + b.x0 + (j % bw)) * 4;
  const inked = new Uint8Array(n), speck = (w * h) / 66000; // crumbs left along a picture's glowing outline
  for (let j = 0; j < n; j++) { const i = at(j); if (Math.min(kept[i], kept[i + 1], kept[i + 2]) < 245) inked[j] = 1; }
  for (let s = 0; s < n; s++) {
    if (!inked[s] || seen[s]) continue;
    const list = [s];
    seen[s] = 1;
    let y0 = bh, y1 = 0, around = 0, dark = 0;
    for (let k = 0; k < list.length; k++) {
      const j = list[k], x = j % bw, y = (j - x) / bw;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, q = Y * bw + X;
        if (X < 0 || Y < 0 || X >= bw || Y >= bh) continue;
        if (!inked[q]) { around++; const i = at(q); if (luma(orig[i], orig[i + 1], orig[i + 2]) < 110) dark++; }
        else if (!seen[q]) { seen[q] = 1; list.push(q); }
      }
    }
    if (list.length < n * 0.01 && y1 - y0 < h * 0.12 && dark > around * 0.5) { const mark = list.length < speck ? 2 : 1; for (const j of list) out[j] = mark; }
  }
  slideRemains(kept, orig, at, bw, bh, (w * h) / 300, out);
  return out;
}

/**
 * Bits of the dark slide the cut-out left behind: crumbs along a picture's soft edge and pockets closed off by an arrow.
 * They have the slide's own colour and touch paper that was slide before; a picture's own black lies inside it, and the
 * print on a pasted card lies on paper that was always light.
 */
function slideRemains(kept, orig, at, bw, bh, largest, out) {
  const n = bw * bh, gone = new Uint8Array(n), bg = [0, 0, 0];
  let m = 0;
  for (let j = 0; j < n; j++) {
    const i = at(j);
    if (out[j]) { gone[j] = 1; continue; }
    if (Math.min(kept[i], kept[i + 1], kept[i + 2]) < 245 || luma(orig[i], orig[i + 1], orig[i + 2]) >= 110) continue;
    gone[j] = 1; m++;
    for (let c = 0; c < 3; c++) bg[c] += orig[i + c];
  }
  if (!m) return;
  for (let c = 0; c < 3; c++) bg[c] /= m;
  // the slide's colour or a faint grid line on it, but not a dark tint of the picture: lighter or darker, never coloured
  const same = (j) => {
    if (gone[j]) return false;
    const i = at(j), r = orig[i] - bg[0], g = orig[i + 1] - bg[1], b = orig[i + 2] - bg[2], hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    return hi < 64 && lo > -64 && hi - lo < 20;
  };
  const seen = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (seen[s] || !same(s)) continue;
    const list = [s];
    seen[s] = 1;
    let edge = 0, open = 0;
    for (let k = 0; k < list.length; k++) {
      const j = list[k], x = j % bw;
      for (const q of [x ? j - 1 : -1, x < bw - 1 ? j + 1 : -1, j - bw, j + bw]) {
        if (q < 0 || q >= n) continue;
        if (gone[q]) { edge++; open++; } else if (!same(q)) edge++;
        else if (!seen[q]) { seen[q] = 1; list.push(q); }
      }
    }
    if (list.length < largest && open > Math.max(2, edge * 0.02)) for (const j of list) out[j] = 2;
  }
}

function pictureMask(pictures, w, h) {
  const out = new Uint8Array(w * h);
  for (const r of pictures) { const b = pixelBox(r, w, h); for (let y = b.y0; y < b.y1; y++) out.fill(1, y * w + b.x0, y * w + b.x1); }
  return out;
}

/** RGBA to 4-bit grey rows (two pixels a byte), the compact form black & white pages are stored in. */
export function packGray4(px, w, h) {
  const row = (w + 1) >> 1, out = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = Math.round(px[(y * w + x) * 4] / 17);
    out[y * row + (x >> 1)] |= x & 1 ? v : v << 4;
  }
  return out;
}

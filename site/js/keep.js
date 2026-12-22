// Keep diagrams, the pixel side: what happens to the parts of a slide the detector (lib/preserve/) wants kept, plus the
// clean-up and ink weight that must leave them alone. Pure functions on RGBA pixels, run by filters.js in the worker.

import { SOLID } from "./cutout.js?v=0f5d227ccd";

/** Ink weight: the threshold window of Black & White, and by how much strokes grow in each kind of style. */
export const WEIGHTS = { fine: { window: 22, grow: -1, bwGrow: 0 }, standard: { window: 34, grow: 0, bwGrow: 0 }, bold: { window: 48, grow: 1, bwGrow: 1 } };
export const REFERENCE_WIDTH = 1600; // pixels across one slide on A4 at about 200 DPI: lengths in pixels are meant at this width

/** How much the strokes grow (-1, 0, 1) with these filters. Original colours has no style filter, so nothing changes. */
export function strokeGrow(weight, filters) {
  const w = WEIGHTS[weight];
  if (!w || !filters.some((f) => f !== "invert")) return 0;
  return filters.includes("threshold") ? w.bwGrow : w.grow;
}

const luma = (r, g, b) => (r * 77 + g * 150 + b * 29) >> 8;
/** Grey of a kept picture in Black & White: its own tones with the shadows lifted, so a dark photo is not a black block. */
const SOFT = Uint8Array.from({ length: 256 }, (_, l) => Math.min(255, Math.round(255 * Math.pow(l / 255, 0.8) * 0.885 + 30)));
export const pixelBox = (r, w, h) => ({ x0: Math.max(0, Math.floor(r.x * w)), y0: Math.max(0, Math.floor(r.y * h)), x1: Math.min(w, Math.ceil((r.x + r.w) * w)), y1: Math.min(h, Math.ceil((r.y + r.h) * h)) });
/** Regions drawn only with thin strokes on the slide itself are not kept as they are: pale lines would vanish on white. */
export const picturesOf = (regions) => (regions || []).filter((r) => !r.lineArt);
export const isWhole = (r) => r.w >= 0.99 && r.h >= 0.99;

// what the clean-up after the style may not do to a pixel
const NO_CLEAN = 1, NO_GROW = 2, NO_SHRINK = 4, KEPT = NO_CLEAN | NO_GROW | NO_SHRINK;

/** The whole slide is a picture: its own pixels, only made grey for the grey styles. */
export function ownTones(px, { gray, thr }) {
  if (!gray && !thr) return;
  for (let i = 0; i < px.length; i += 4) { const l = luma(px[i], px[i + 1], px[i + 2]); px[i] = px[i + 1] = px[i + 2] = thr ? SOFT[l] : l; }
}

// ------------------------------------------------------------------ dark slides: which pixels stay
/** The box of a picture, widened to the kept shapes that run out of it: dark hair has no ink of its own, so the
 * detector's box can stop short. Marks those shapes in part with id. */
function grown(keep, part, id, w, h, b) {
  const x0 = Math.max(0, b.x0 - w * 0.2), y0 = Math.max(0, b.y0 - h * 0.25), x1 = Math.min(w, b.x1 + w * 0.2), y1 = Math.min(h, b.y1 + h * 0.25);
  const out = { ...b }, list = [];
  for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) { const j = y * w + x; if (keep[j]) { part[j] = id; if (x === b.x0 || y === b.y0 || x === b.x1 - 1 || y === b.y1 - 1) list.push(j); } }
  const add = (x, y) => { if (x < x0 || y < y0 || x >= x1 || y >= y1) return; const j = y * w + x; if (keep[j] && part[j] !== id) { part[j] = id; list.push(j); } };
  for (let k = 0; k < list.length; k++) {
    const j = list[k], x = j % w, y = (j - x) / w;
    if (x < out.x0) out.x0 = x; if (x >= out.x1) out.x1 = x + 1; if (y < out.y0) out.y0 = y; if (y >= out.y1) out.y1 = y + 1;
    add(x + 1, y); add(x - 1, y); add(x, y + 1); add(x, y - 1);
  }
  return out;
}

/**
 * Narrow the cut-out of a dark slide down to what the detector found. keep: 1 = cut out (changed in place); orig: the
 * slide as it was; inked(j): the pixel is not paper once converted. Writing that reaches into a picture's box goes back
 * to the normal conversion; crumbs of the slide are returned in a mask, to be printed white.
 */
export function refineKeep(keep, orig, inked, w, h, regions) {
  const pictures = picturesOf(regions), part = new Uint8Array(w * h), white = new Uint8Array(w * h);
  const stray = new Uint8Array(w * h);
  pictures.forEach((r, k) => {
    const id = (k % 255) + 1, b = grown(keep, part, id, w, h, pixelBox(r, w, h));
    const marks = strayMarks(inked, orig, w, b, h), bw = b.x1 - b.x0;
    for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) {
      const j = y * w + x, m = marks[(y - b.y0) * bw + x - b.x0];
      if (!m || keep[j] >= SOLID) continue;
      const own = pixelBox(r, w, h);
      if (part[j] !== id && (x < own.x0 || y < own.y0 || x >= own.x1 || y >= own.y1)) continue;
      stray[j] = 1;
      if (m === 2) white[j] = 1;
    }
  });
  for (let j = 0; j < w * h; j++) if (keep[j] && keep[j] < SOLID && (!part[j] || stray[j])) keep[j] = 0;
  return white;
}

/**
 * Writing that reaches into a picture's box. Kept as it is, its pale ink would vanish on white paper, so it is left to
 * the normal conversion. Returns a mask over box b of every small mark that stands by itself on the dark slide:
 * 1 for writing, 2 for a crumb too small to be any.
 */
function strayMarks(inkedAt, orig, w, b, h) {
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0, n = bw * bh, seen = new Uint8Array(n), out = new Uint8Array(n);
  const at = (j) => (b.y0 + Math.floor(j / bw)) * w + b.x0 + (j % bw);
  const inked = new Uint8Array(n), speck = (w * h) / 66000; // crumbs left along a picture's glowing outline
  for (let j = 0; j < n; j++) if (inkedAt(at(j))) inked[j] = 1;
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
        if (!inked[q]) { around++; const i = at(q) * 4; if (luma(orig[i], orig[i + 1], orig[i + 2]) < 110) dark++; }
        else if (!seen[q]) { seen[q] = 1; list.push(q); }
      }
    }
    if (list.length < n * 0.01 && y1 - y0 < h * 0.12 && dark > around * 0.5) { const mark = list.length < speck ? 2 : 1; for (const j of list) out[j] = mark; }
  }
  slideRemains(inked, orig, at, bw, bh, (w * h) / 300, out);
  return out;
}

/**
 * Bits of the dark slide the cut-out left behind: crumbs along a picture's soft edge and pockets closed off by an arrow.
 * They have the slide's own colour and touch paper that was slide before; a picture's own black lies inside it, and the
 * print on a pasted card lies on paper that was always light.
 */
function slideRemains(inked, orig, at, bw, bh, largest, out) {
  const n = bw * bh, gone = new Uint8Array(n), bg = [0, 0, 0];
  let m = 0;
  for (let j = 0; j < n; j++) {
    if (out[j]) { gone[j] = 1; continue; }
    if (inked[j]) continue;
    const i = at(j) * 4;
    if (luma(orig[i], orig[i + 1], orig[i + 2]) >= 110) continue;
    gone[j] = 1; m++;
    for (let c = 0; c < 3; c++) bg[c] += orig[i + c];
  }
  if (!m) return;
  for (let c = 0; c < 3; c++) bg[c] /= m;
  // a slide with a colour of its own (navy, dark green): its exact shade inside a picture is the slide showing through,
  // however enclosed. On a black slide it could as well be the picture's own black
  const tinted = Math.max(...bg) - Math.min(...bg) > 18;
  // the slide's colour or a faint grid line on it, but not a dark tint of the picture: lighter or darker, never coloured
  const same = (j) => {
    if (gone[j]) return false;
    const i = at(j) * 4, r = orig[i] - bg[0], g = orig[i + 1] - bg[1], b = orig[i + 2] - bg[2], hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    return hi < 64 && lo > -64 && hi - lo < 20;
  };
  const seen = new Uint8Array(n), pockets = [];
  for (let s = 0; s < n; s++) {
    if (seen[s] || !same(s)) continue;
    const list = [s];
    seen[s] = 1;
    let edge = 0, open = 0, exact = 0;
    for (let k = 0; k < list.length; k++) {
      const j = list[k], x = j % bw;
      if (tinted) { const i = at(j) * 4; if (Math.max(Math.abs(orig[i] - bg[0]), Math.abs(orig[i + 1] - bg[1]), Math.abs(orig[i + 2] - bg[2])) <= 10) exact++; }
      for (const q of [x ? j - 1 : -1, x < bw - 1 ? j + 1 : -1, j - bw, j + bw]) {
        if (q < 0 || q >= n) continue;
        if (gone[q]) { edge++; open++; } else if (!same(q)) edge++;
        else if (!seen[q]) { seen[q] = 1; list.push(q); }
      }
    }
    if (list.length < largest && (open > Math.max(2, edge * 0.02) || exact > list.length * 0.6)) {
      for (const j of list) out[j] = 2;
      if (exact > list.length * 0.6) pockets.push(...list);
    }
  }
  // the dark soft edge around such a pocket goes with it
  for (let step = 0, from = pockets; step < 3; step++) {
    const next = [];
    for (const j of from) {
      const x = j % bw;
      for (const q of [x ? j - 1 : -1, x < bw - 1 ? j + 1 : -1, j - bw, j + bw]) {
        if (q < 0 || q >= n || out[q] || gone[q]) continue;
        const i = at(q) * 4;
        if (luma(orig[i], orig[i + 1], orig[i + 2]) < 120) { out[q] = 2; next.push(q); }
      }
    }
    from = next;
  }
}

// ------------------------------------------------------------------ light slides: the box minus the slide's own paper
/** The colour most of a light slide's paper has, looked for outside the kept boxes. null: there is no light paper. */
function paperColour(px, w, h, boxes) {
  const n = new Uint32Array(4096), sum = new Float64Array(4096 * 3);
  const step = Math.max(1, Math.floor(w / 300));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    if (boxes.some((b) => x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1)) continue;
    count(px, (y * w + x) * 4, n, sum);
  }
  const c = commonest(n, sum);
  return c && luma(...c) > 170 ? c : null;
}
const count = (px, i, n, sum) => { const k = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4); n[k]++; for (let c = 0; c < 3; c++) sum[k * 3 + c] += px[i + c]; };
function commonest(n, sum) {
  let k = 0;
  for (let q = 1; q < n.length; q++) if (n[q] > n[k]) k = q;
  return n[k] ? [0, 1, 2].map((c) => Math.round(sum[k * 3 + c] / n[k])) : null;
}
const off = (px, i, c) => Math.max(Math.abs(px[i] - c[0]), Math.abs(px[i + 1] - c[1]), Math.abs(px[i + 2] - c[2]));

/** What to keep of a light slide: every picture's box, without the slide's paper that reaches in from its edges. */
export function keepOnLight(orig, w, h, regions) {
  const keep = new Uint8Array(w * h), boxes = picturesOf(regions).map((r) => pixelBox(r, w, h)), paper = paperColour(orig, w, h, boxes);
  for (const b of boxes) {
    for (let y = b.y0; y < b.y1; y++) keep.fill(1, y * w + b.x0, y * w + b.x1);
    if (!paper) continue;
    const list = [], drop = (x, y) => { const j = y * w + x; if (keep[j] && off(orig, j * 4, paper) < 14) { keep[j] = 0; list.push(j); } };
    for (let x = b.x0; x < b.x1; x++) { drop(x, b.y0); drop(x, b.y1 - 1); }
    for (let y = b.y0; y < b.y1; y++) { drop(b.x0, y); drop(b.x1 - 1, y); }
    for (let k = 0; k < list.length; k++) {
      const j = list[k], x = j % w, y = (j - x) / w;
      if (x > b.x0) drop(x - 1, y); if (x < b.x1 - 1) drop(x + 1, y); if (y > b.y0) drop(x, y - 1); if (y < b.y1 - 1) drop(x, y + 1);
    }
  }
  return keep;
}

// ------------------------------------------------------------------ Black & White: print or picture
const SPLIT_W = 1100; // the split is worked out on a page this wide, so every size of a slide comes out the same

/** A drawing on a white ground (a labelled figure, a screenshot of a page): its labels are text, not picture. */
function onWhite(orig, w, b) {
  let n = 0, white = 0;
  for (let y = b.y0; y < b.y1; y += 3) for (let x = b.x0, i = (y * w + x) * 4; x < b.x1; x += 3, i += 12) { n++; if (Math.min(orig[i], orig[i + 1], orig[i + 2]) > 235) white++; }
  return white > n * 0.4;
}

/**
 * Black & White: which kept pixels are picture (soft grey) and which are print (solid black, like the rest of the slide).
 * Photos and drawings lifted off a dark slide are all picture. A pasted page, a question box, or any drawing on a light
 * slide is mostly text: there only the shaded bodies are picture.
 * Returns { soft: 1 for a picture's pixels, tone: the grey level of the flat area a pixel lies on (0: none), cards }.
 */
export function splitKept(orig, keep, w, h, regions, light) {
  const soft = new Uint8Array(w * h), tone = new Uint8Array(w * h);
  const cards = picturesOf(regions).filter((r) => r.type === "question-box" || (light && r.type !== "photo") || onWhite(orig, w, pixelBox(r, w, h))).map((r) => pixelBox(r, w, h));
  for (const b of cards) splitCard(orig, keep, soft, tone, w, h, b, light);
  // everything else that was kept, also where it runs out of its box
  for (let y = 0; y < h; y++) {
    const row = cards.filter((b) => y >= b.y0 && y < b.y1);
    for (let x = 0, j = y * w; x < w; x++, j++) if (keep[j] && !soft[j] && !row.some((b) => x >= b.x0 && x < b.x1)) soft[j] = 1;
  }
  return { soft, tone, cards };
}

const PALE = 165; // a flat area lighter than this is a tint or a highlighter: paper in Black & White

/**
 * Before the threshold: a tint or highlighter becomes even paper, or the threshold smears the letters on it. Letters keep
 * their soft edges, so they print as bold as the text beside them; where two strokes of the marker overlap it is darker,
 * but flat over a few pixels, which no letter is.
 */
export function evenTints(px, orig, w, h, { tone }) {
  const at = (j) => luma(orig[j * 4], orig[j * 4 + 1], orig[j * 4 + 2]), r = Math.max(1, Math.round((w * 3) / 1534));
  for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, j++) {
    const l = tone[j];
    if (l <= PALE) continue;
    const own = at(j);
    let v = own;
    if (own > l * 0.87) v = 255;
    else if (own > l * 0.7) {
      let flat = 0;
      if (x >= r && Math.abs(at(j - r) - own) < 9) flat++;
      if (x + r < w && Math.abs(at(j + r) - own) < 9) flat++;
      if (y >= r && Math.abs(at(j - r * w) - own) < 9) flat++;
      if (y + r < h && Math.abs(at(j + r * w) - own) < 9) flat++;
      if (flat > 2) v = 255;
    }
    px[j * 4] = px[j * 4 + 1] = px[j * 4 + 2] = v;
  }
}

/**
 * After the threshold: pictures in soft grey. A flat box too dark to be a tint would print as a bare outline; it gets a
 * light grey, with dark writing on it solid black and light writing white. Returns the mask of all these pixels.
 */
export function paintKept(px, orig, keep, w, h, { soft, tone, cards }, light) {
  if (!light && cards.length) dropRims(px, keep, w, h, cards);
  for (let j = 0, i = 0; j < w * h; j++, i += 4) {
    const l = tone[j], flat = l && l <= PALE;
    if (!soft[j] && !flat) continue;
    const own = luma(orig[i], orig[i + 1], orig[i + 2]);
    px[i] = px[i + 1] = px[i + 2] = soft[j] ? SOFT[own] : own < l - 45 ? 0 : own > l + 45 ? 255 : SOFT[Math.max(own, 150)];
    soft[j] = 1;
  }
  return soft;
}

/** The soft edge between a pasted page and the dark slide prints as dashes along the crop: marks that lie entirely in
 * the outermost pixels of what was kept go. */
function dropRims(px, keep, w, h, cards) {
  const R = Math.max(2, Math.round((w * 7) / 1534)), seen = new Uint8Array(w * h);
  const rim = (x, y) => { for (let d = 1; d <= R; d++) if (x - d < 0 || x + d >= w || y - d < 0 || y + d >= h || !keep[y * w + x - d] || !keep[y * w + x + d] || !keep[(y - d) * w + x] || !keep[(y + d) * w + x]) return true; return false; };
  for (const b of cards) for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) {
    const s = y * w + x;
    if (!keep[s] || seen[s] || px[s * 4] > 127 || !rim(x, y)) continue;
    const list = [s];
    seen[s] = 1;
    let inside = true;
    for (let k = 0; k < list.length; k++) {
      const j = list[k], X = j % w, Y = (j - X) / w;
      if (inside && !(keep[j] && rim(X, Y))) inside = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q = (Y + dy) * w + X + dx;
        if (X + dx >= 0 && X + dx < w && Y + dy >= 0 && Y + dy < h && px[q * 4] <= 127 && !seen[q]) { seen[q] = 1; list.push(q); }
      }
    }
    if (inside) for (const j of list) px[j * 4] = px[j * 4 + 1] = px[j * 4 + 2] = 255;
  }
}

function splitCard(orig, keep, soft, tone, w, h, b, light) {
  const f = Math.max(1, w / SPLIT_W), W = Math.max(1, Math.floor((b.x1 - b.x0) / f)), H = Math.max(1, Math.floor((b.y1 - b.y0) / f)), n = W * H;
  const page = (w / f) * (h / f), at = new Int32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) at[y * W + x] = (b.y0 + Math.floor((y + 0.5) * f)) * w + b.x0 + Math.floor((x + 0.5) * f);
  // 1. the card's paper (on a light slide often the slide's own, which is not kept), and everything on it
  const cnt = new Uint32Array(4096), sum = new Float64Array(4096 * 3);
  for (let k = 0; k < n; k++) { const i = at[k] * 4; if ((light || keep[at[k]]) && luma(orig[i], orig[i + 1], orig[i + 2]) >= 150) count(orig, i, cnt, sum); }
  const paper = commonest(cnt, sum);
  const body = new Uint8Array(n);
  for (let k = 0; k < n; k++) if (keep[at[k]] && (!paper || off(orig, at[k] * 4, paper) > 30)) body[k] = 1;
  // 2. solid bodies: letters and lines are thinner than this and vanish
  const solid = opened(body, W, H, Math.max(3, Math.round(w / f / 180)));
  const seen = new Uint8Array(n), fills = [], pictures = [];
  for (let s = 0; s < n; s++) {
    if (!solid[s] || seen[s]) continue;
    const list = [s];
    seen[s] = 1;
    for (let k = 0; k < list.length; k++) {
      const j = list[k], x = j % W, y = (j - x) / W;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, q = Y * W + X;
        if (X >= 0 && Y >= 0 && X < W && Y < H && solid[q] && !seen[q]) { seen[q] = 1; list.push(q); }
      }
    }
    if (list.length < page * 0.0012) continue;
    // 3. one flat colour (a highlighter, a table stripe, a heading) is print; shading makes a picture. Measured away from
    //    the letters on it: not near-black, and the neighbours two pixels on have (nearly) the same colour
    const pale = list.filter((j) => { const i = at[j] * 4; return luma(orig[i], orig[i + 1], orig[i + 2]) >= 70; });
    // a solid black shape, or a big letter: what is lighter is only its soft edge, which in a round letter is a lot
    const inner = pale.filter((j) => [j - 2, j + 2, j - 2 * W, j + 2 * W].every((q) => q >= 0 && q < n && body[q]));
    if (inner.length < list.length * 0.1) continue;
    const calm = inner.filter((j) => [j - 2, j + 2, j - 2 * W, j + 2 * W].every((q) => {
      const i = at[j] * 4, k = at[q] * 4;
      return Math.max(Math.abs(orig[i] - orig[k]), Math.abs(orig[i + 1] - orig[k + 1]), Math.abs(orig[i + 2] - orig[k + 2])) <= 12;
    }));
    const few = calm.length < Math.max(12, list.length * 0.02), some = few ? pale : calm;
    cnt.fill(0); sum.fill(0);
    for (const j of some) count(orig, at[j] * 4, cnt, sum);
    const main = commonest(cnt, sum);
    let flat = 0;
    for (const j of some) if (off(orig, at[j] * 4, main) <= (few ? 24 : 12)) flat++;
    if (flat < some.length * (few ? 0.35 : 0.52)) for (const j of list) pictures.push(j);
    else {
      const l = luma(...main);
      if (l > PALE || list.length > page * 0.004) fills.push({ list, l });
    }
  }
  // 4. a picture takes its soft edge and thin parts along, and the small gaps inside it; a flat area the writing on it.
  //    Each is worked out in a window round it, then drawn into the page at full size
  const draw = (list, steps, hit) => {
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (const j of list) { const x = j % W, y = (j - x) / W; if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; if (y >= y1) y1 = y + 1; }
    x0 = Math.max(0, x0 - steps - 1); y0 = Math.max(0, y0 - steps - 1); x1 = Math.min(W, x1 + steps + 1); y1 = Math.min(H, y1 + steps + 1);
    const ww = x1 - x0, hh = y1 - y0, m = new Uint8Array(ww * hh), into = new Uint8Array(ww * hh);
    for (let y = 0; y < hh; y++) into.set(body.subarray((y + y0) * W + x0, (y + y0) * W + x1), y * ww);
    for (const j of list) m[(Math.floor(j / W) - y0) * ww + (j % W) - x0] = 1;
    spread(m, into, ww, hh, steps);
    fillGaps(m, ww, hh, page * 0.01);
    for (let y = b.y0 + Math.floor(y0 * f); y < b.y1; y++) {
      const Y = Math.min(H - 1, Math.floor((y - b.y0) / f)) - y0;
      if (Y < 0) continue;
      if (Y >= hh) break;
      for (let x = b.x0 + Math.floor(x0 * f), j = y * w + x; x < b.x1; x++, j++) {
        const X = Math.min(W - 1, Math.floor((x - b.x0) / f)) - x0;
        if (X >= ww) break;
        if (X >= 0 && m[Y * ww + X] && keep[j]) hit(j);
      }
    }
  };
  if (pictures.length) draw(pictures, 8, (j) => { soft[j] = 1; });
  for (const { list, l } of fills) draw(list, 4, (j) => { if (!soft[j]) tone[j] = l; });
}

/** Opening with a (2r+1)² square: what is left of a 0/1 mask once everything thinner is gone. */
function opened(m, w, h, r) {
  const worn = new Uint8Array(w * h), out = new Uint8Array(w * h), run = (src, dst, count, step, lines, lineStep, full) => {
    for (let l = 0; l < lines; l++) {
      let s = 0;
      for (let k = -r; k < count; k++) {
        if (k + r < count) s += src[l * lineStep + (k + r) * step];
        if (k - r - 1 >= 0) s -= src[l * lineStep + (k - r - 1) * step];
        if (k >= 0) dst[l * lineStep + k * step] = full ? (s === 2 * r + 1 ? 1 : 0) : s ? 1 : 0;
      }
    }
  };
  const t = new Uint8Array(w * h);
  run(m, t, w, 1, h, w, true); run(t, worn, h, w, w, 1, true);
  run(worn, t, w, 1, h, w, false); run(t, out, h, w, w, 1, false);
  for (let j = 0; j < w * h; j++) out[j] &= m[j];
  return out;
}

/** Grow a mask into the pixels of `into` that touch it, `steps` pixels far. */
function spread(m, into, w, h, steps) {
  let edge = [], next = [];
  const add = (q) => { if (into[q] && !m[q]) { m[q] = 1; next.push(q); } };
  const round = (j) => { const x = j % w; if (x) add(j - 1); if (x < w - 1) add(j + 1); if (j >= w) add(j - w); if (j < w * (h - 1)) add(j + w); };
  for (let j = 0; j < w * h; j++) if (m[j]) next.push(j);
  for (let s = 0; s < steps && next.length; s++) { edge = next; next = []; for (const j of edge) round(j); }
}

/** Fill the enclosed gaps of a mask that are smaller than `largest` pixels. */
function fillGaps(m, w, h, largest) {
  const seen = new Uint8Array(w * h), list = new Int32Array(w * h);
  let n = 0;
  const add = (q) => { if (!m[q] && !seen[q]) { seen[q] = 1; list[n++] = q; } };
  for (let s = 0; s < w * h; s++) {
    if (m[s] || seen[s]) continue;
    n = 0;
    add(s);
    let open = false;
    for (let k = 0; k < n; k++) {
      const j = list[k], x = j % w;
      if (!x || x === w - 1 || j < w || j >= w * (h - 1)) open = true;
      if (x) add(j - 1); if (x < w - 1) add(j + 1); if (j >= w) add(j - w); if (j < w * (h - 1)) add(j + w);
    }
    if (!open && n < largest) for (let k = 0; k < n; k++) m[list[k]] = 1;
  }
}

// ------------------------------------------------------------------ after the style
/** What the clean-up must leave alone: kept pictures in every way; line drawings are never cleaned or thinned. */
export function guardMask(kept, w, h, regions) {
  const out = new Uint8Array(w * h);
  for (const r of regions || []) if (r.lineArt) { const b = pixelBox(r, w, h); for (let y = b.y0; y < b.y1; y++) out.fill(NO_CLEAN | NO_SHRINK, y * w + b.x0, y * w + b.x1); }
  if (kept) for (let j = 0; j < w * h; j++) if (kept[j]) out[j] = KEPT;
  return out;
}

const RING = [-2, 0, 2, 0, 0, -2, 0, 2, -2, -1, -2, 1, 2, -1, 2, 1, -1, -2, 1, -2, -1, 2, 1, 2, -2, -2, 2, -2, -2, 2, 2, 2];
/**
 * Remove specks: marks of at most 3 pixels with nothing but paper around them, and turn paper-like tints pure white. In a
 * small render a full stop is that small itself, so there the limit shrinks with the page. A pale tint is not paper: the
 * stripes of a table stay whole.
 */
export function despeckle(px, w, h, guard = null) {
  const most = Math.min(3, Math.floor((3 * w) / 1400)), n = w * h, ink = new Uint8Array(n); // 1 = tint, 2 = dark enough to be a speck
  for (let j = 0, i = 0; j < n; j++, i += 4) {
    if (guard?.[j] & NO_CLEAN) { ink[j] = 1; continue; }
    const l = luma(px[i], px[i + 1], px[i + 2]);
    if (Math.min(px[i], px[i + 1], px[i + 2]) >= 251) px[i] = px[i + 1] = px[i + 2] = 255;
    else ink[j] = l < 235 ? 2 : 1;
  }
  if (!most) return px;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = y * w + x;
    if (ink[j] !== 2) continue;
    // a ring two pixels away first: nearly every stroke is caught by its first few checks
    let ring = false;
    for (let k = 0; k < 16 && !ring; k++) {
      const X = x + RING[k * 2], Y = y + RING[k * 2 + 1];
      ring = X >= 0 && Y >= 0 && X < w && Y < h && !!ink[Y * w + X];
    }
    if (ring) continue;
    let inner = 0;
    for (let Y = Math.max(0, y - 1); Y <= Math.min(h - 1, y + 1); Y++) for (let X = Math.max(0, x - 1); X <= Math.min(w - 1, x + 1); X++) if (ink[Y * w + X]) inner++;
    if (inner <= most) px[j * 4] = px[j * 4 + 1] = px[j * 4 + 2] = 255;
  }
  return px;
}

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
 * removes a stroke: one that would disappear keeps its own pixels. guard: what may not change (see guardMask).
 */
export function inkWeight(px, w, h, grow, guard = null) {
  if (!grow) return px;
  const size = w / REFERENCE_WIDTH, r = Math.max(1, Math.round(size)), amount = Math.min(1, size / r), stop = grow > 0 ? NO_GROW : NO_SHRINK;
  // a kept picture's dark edge must not spread onto the paper beside it
  let from = px;
  if (grow > 0 && guard) { from = px.slice(); for (let j = 0, i = 0; j < w * h; j++, i += 4) if (guard[j] & NO_GROW) from[i] = from[i + 1] = from[i + 2] = 255; }
  const moved = extreme(from, w, h, r, grow > 0);
  const back = grow < 0 ? extreme(moved, w, h, r, true) : null; // thinned, then grown again: what is missing here was lost
  for (let j = 0, i = 0; j < w * h; j++, i += 4) {
    if (guard?.[j] & stop) continue;
    if (back && luma(back[i], back[i + 1], back[i + 2]) - luma(px[i], px[i + 1], px[i + 2]) > 40) continue;
    for (let c = 0; c < 3; c++) px[i + c] += (moved[i + c] - px[i + c]) * amount;
  }
  return px;
}

/** RGBA to 4-bit grey rows, two pixels a byte: how Black & White pages are stored. null when the page has colour. */
export function packGray4(px, w, h) {
  const row = (w + 1) >> 1, out = new Uint8Array(row * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const v = px[i];
    if (Math.abs(v - px[i + 1]) > 8 || Math.abs(v - px[i + 2]) > 8) return null;
    const q = (v + 8) / 17 | 0;
    out[y * row + (x >> 1)] |= x & 1 ? q : q << 4;
  }
  return out;
}

// Cutting pictures and pasted cards out of a dark slide along their own edges. A photo with a dark corner or a drawing
// with a black shirt has parts in the slide's own colour, so its pixels alone cannot say where it ends: its straight
// sides can. Pure functions on RGBA pixels, run by filters.js in the worker.

const lum = (px, i) => (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
/** Values in a keep mask from which a part is kept whole, whatever is in it: a picture, a light card. 1 is any other kept pixel. */
export const SOLID = 2, CARD = 3;

/** 8-connected parts of a 0/1 mask, each { list, x0, y0, x1, y1 } (x1 and y1 exclusive), the largest first. */
function parts(m, w, h, least) {
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h), out = [];
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || seen[s]) continue;
    let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack[n++] = s; seen[s] = 1;
    for (let k = 0; k < n; k++) {
      const j = stack[k], x = j % w, y = (j - x) / w;
      if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; if (y >= y1) y1 = y + 1;
      for (let Y = Math.max(0, y - 1); Y <= Math.min(h - 1, y + 1); Y++) for (let X = Math.max(0, x - 1); X <= Math.min(w - 1, x + 1); X++) { const q = Y * w + X; if (m[q] && !seen[q]) { seen[q] = 1; stack[n++] = q; } }
    }
    if (n >= least) out.push({ list: stack.slice(0, n), x0, y0, x1, y1 });
  }
  return out.sort((a, b) => b.list.length - a.list.length);
}

/** The straight-sided rectangle a part fills, without the pen strokes that stick out of it; null when it has none. */
function rectangle(on, part, w, h, atEdge, straight, bright) {
  const m = new Uint8Array(w * h);
  for (const j of part.list) m[j] = 1;
  let { x0, y0, x1, y1 } = part;
  const share = (src, column, k) => { let n = 0; if (column) for (let y = y0; y < y1; y++) n += src[y * w + k]; else for (let x = x0; x < x1; x++) n += src[k * w + x]; return n / Math.max(1, column ? y1 - y0 : x1 - x0); };
  // in from every side to the first line that is mostly picture
  const mostX = (x1 - x0) * 0.25, mostY = (y1 - y0) * 0.25;
  for (let again = true; again;) {
    again = false;
    while (x0 - part.x0 < mostX && share(m, true, x0) < 0.3) { x0++; again = true; }
    while (part.x1 - x1 < mostX && share(m, true, x1 - 1) < 0.3) { x1--; again = true; }
    while (y0 - part.y0 < mostY && share(m, false, y0) < 0.3) { y0++; again = true; }
    while (part.y1 - y1 < mostY && share(m, false, y1 - 1) < 0.3) { y1--; again = true; }
  }
  // writing across an edge, or the edge's own blur: on to the line where the picture really starts
  const jump = (src, column, from, dir) => { const s = []; for (let k = 0; k <= 14; k++) { s.push(share(src, column, from + k * dir)); if (k && s[k] >= Math.max(0.7, s[0] + 0.2) && s[k] >= s[Math.max(0, k - 3)] + 0.25) return k; } return 0; };
  // (a highlighter drawn past a light card's edge: on to its paper. Not where the paper itself reaches this line: a pen under the last words)
  const step = (column, from, dir) => jump(on, column, from, dir) || (bright && share(on, column, from) < 0.88 ? jump(bright, column, from, dir) : 0);
  if (x1 - x0 < 40 || y1 - y0 < 40) return null;
  const go = [atEdge.l && x0 < 2 ? 0 : step(true, x0, 1), atEdge.r && x1 > w - 2 ? 0 : step(true, x1 - 1, -1), atEdge.t && y0 < 2 ? 0 : step(false, y0, 1), atEdge.b && y1 > h - 2 ? 0 : step(false, y1 - 1, -1)];
  x0 += go[0]; x1 -= go[1]; y0 += go[2]; y1 -= go[3];
  if (x1 - x0 < 24 || y1 - y0 < 24) return null;
  const inset = 2, sides = [atEdge.l && x0 <= inset ? 1 : share(on, true, x0 + inset), atEdge.r && x1 >= w - inset ? 1 : share(on, true, x1 - 1 - inset), atEdge.t && y0 <= inset ? 1 : share(on, false, y0 + inset), atEdge.b && y1 >= h - inset ? 1 : share(on, false, y1 - 1 - inset)];
  if (Math.min(...sides) < straight || sides.reduce((a, b) => a + b) < 4 * 0.72) return null;
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += on[y * w + x];
  return n >= (x1 - x0) * (y1 - y0) * 0.5 ? { x0, y0, x1, y1 } : null;
}

/** Two photos side by side that touch: the part is cut where next to nothing joins them. */
function halves(part, w) {
  const bw = part.x1 - part.x0, bh = part.y1 - part.y0, cols = new Uint32Array(bw), rows = new Uint32Array(bh);
  for (const j of part.list) { const x = j % w; cols[x - part.x0]++; rows[(j - x) / w - part.y0]++; }
  let best = null;
  const look = (n, len, across, column) => { for (let k = Math.round(len * 0.2); k < len * 0.8; k++) if (n[k] < across * 0.3 && (!best || n[k] / across < best.share)) best = { share: n[k] / across, column, at: k + (column ? part.x0 : part.y0) }; };
  look(cols, bw, bh, true); look(rows, bh, bw, false);
  if (!best) return [];
  return [0, 1].map((side) => {
    const list = part.list.filter((j) => { const x = j % w, v = best.column ? x : (j - x) / w; return side ? v > best.at : v < best.at; });
    const p = { list, x0: w, y0: Infinity, x1: 0, y1: 0 };
    for (const j of list) { const x = j % w, y = (j - x) / w; if (x < p.x0) p.x0 = x; if (x >= p.x1) p.x1 = x + 1; if (y < p.y0) p.y0 = y; if (y >= p.y1) p.y1 = y + 1; }
    return p;
  });
}

/**
 * Take what the slide shows at a rectangle's corners back out of the mask. A photo only has rounded corners: more than
 * that in the slide's colour is its own dark corner. A card can have a whole corner cut out.
 */
function openCorners(mask, on, w, r, card, reach) {
  const bw = r.x1 - r.x0, bh = r.y1 - r.y0, limit = card ? Math.max(bw, bh) : 0.12 * Math.min(bw, bh);
  for (const [cx, cy] of [[r.x0, r.y0], [r.x1 - 1, r.y0], [r.x0, r.y1 - 1], [r.x1 - 1, r.y1 - 1]]) {
    const list = [];
    const go = (x, y) => { if (x < r.x0 || y < r.y0 || x >= r.x1 || y >= r.y1 || Math.abs(x - cx) > limit || Math.abs(y - cy) > limit) return; const j = y * w + x; if (mask[j] && !on[j]) { mask[j] = 0; list.push(j); } };
    const sx = cx === r.x0 ? 1 : -1, sy = cy === r.y0 ? 1 : -1; // (the corner pixel itself can be a blurred edge)
    for (let q = 0; q < 16; q++) go(cx + sx * (q & 3), cy + sy * (q >> 2));
    for (let k = 0; k < list.length; k++) { const x = list[k] % w, y = (list[k] - x) / w; go(x + 1, y); go(x - 1, y); go(x, y + 1); go(x, y - 1); }
    if (card || !list.length) continue;
    let ex = 0, ey = 0, diag = 0; // rounded: a third of the way in along the diagonal at most
    for (const j of list) { const x = j % w; ex = Math.max(ex, Math.abs(x - cx) + 1); ey = Math.max(ey, Math.abs((j - x) / w - cy) + 1); diag = Math.max(diag, Math.min(Math.abs(x - cx), Math.abs((j - x) / w - cy)) + 1); }
    if (diag > 0.4 * Math.max(ex, ey) + 2 || list.length > 0.32 * Math.max(ex, ey) ** 2 + 6 || Math.max(ex, ey) > 1.6 * Math.min(ex, ey) + 2) for (const j of list) mask[j] = 1;
  }
  if (!card) return;
  // two cards side by side: the strip of slide between them
  const strip = (column, from, to, q0, q1) => {
    const at = (k, q) => (column ? q * w + k : k * w + q);
    for (let k = from; k < to; k++) {
      let n = 0;
      for (let q = q0; q < q1; q++) if (!on[at(k, q)]) n++;
      if (n < (q1 - q0) * 0.8) continue;
      // with the blur of its sides, not with letters that stand right at them
      for (let d = Math.max(from, k - 3); d <= Math.min(to - 1, k + 3); d++) {
        let off = 0;
        for (let q = q0; q < q1; q++) if (!on[at(d, q)]) off++;
        if (off > (q1 - q0) * 0.35) for (let q = q0; q < q1; q++) if (!on[at(d, q)]) mask[at(d, q)] = 0;
      }
    }
  };
  strip(true, r.x0, r.x1, r.y0, r.y1); strip(false, r.y0, r.y1, r.x0, r.x1);
  // writing on the slide that runs over a card's edge: the slide between its letters is no part of the card
  const list = [], deep = new Int16Array(on.length);
  const go = (j, d) => { if (mask[j] && !on[j] && d <= reach) { mask[j] = 0; deep[j] = d; list.push(j); } };
  for (let x = r.x0; x < r.x1; x++) { go(r.y0 * w + x, 1); go((r.y1 - 1) * w + x, 1); }
  for (let y = r.y0; y < r.y1; y++) { go(y * w + r.x0, 1); go(y * w + r.x1 - 1, 1); }
  for (let k = 0; k < list.length; k++) { const j = list[k], x = j % w, y = (j - x) / w, d = deep[j] + 1; if (x > r.x0) go(j - 1, d); if (x < r.x1 - 1) go(j + 1, d); if (y > r.y0) go(j - w, d); if (y < r.y1 - 1) go(j + w, d); }
}

/**
 * Several cards cut out as one: the straight gaps between them show the slide. A gap keeps its sides over a good length
 * (writing may cross it) and leads out of the card, directly or through another gap; a dark shape printed on the card does not.
 */
function openGaps(mask, on, w, r) {
  const long = Math.round(w / 14), u = Math.max(1, w / 1000), thin = 4.5 * u, found = []; // (thinner: a printed line, at any size of the page)
  for (const column of [true, false]) {
    const [k0, k1, q0, q1] = column ? [r.y0, r.y1, r.x0, r.x1] : [r.x0, r.x1, r.y0, r.y1], at = (k, q) => (column ? k * w + q : q * w + k), wide = Math.min((q1 - q0) * 0.12, w / 14);
    let open = [];
    const done = (c) => { if (c.last - c.from >= long && c.hits > (c.last - c.from) * 0.6) found.push({ column, ...c }); };
    for (let k = k0; k < k1; k++) {
      const runs = [];
      for (let q = q0; q < q1; q++) if (!on[at(k, q)]) { const s = q; while (q < q1 && !on[at(k, q)]) q++; if (q - s >= thin && q - s <= wide) runs.push([s, q]); }
      open = open.filter((c) => {
        const hit = runs.find(([s, e]) => s < c.e && e > c.s);
        if (hit && hit[0] >= c.s - 2 && hit[1] <= c.e + 2 && hit[1] - hit[0] >= (c.e - c.s) * 0.6) { c.hits++; c.last = k; hit.used = true; }
        if (k - c.last <= 14 * u) return true;
        done(c); return false;
      });
      for (const run of runs) if (!run.used) open.push({ s: run[0], e: run[1], from: k, last: k, hits: 1 });
    }
    open.forEach(done);
  }
  for (let again = true; again;) {
    again = false;
    for (const g of found) {
      if (g.out) continue;
      const cell = (k, q) => (g.column ? k * w + q : q * w + k), [k0, k1] = g.column ? [r.y0, r.y1] : [r.x0, r.x1], mid = (g.s + g.e) >> 1;
      const leads = (k, dir) => { for (let d = 0; d <= 8; d++) { const at = k + d * dir; if (at < k0 || at >= k1 || !mask[cell(at, mid)]) return true; } return false; };
      if (!leads(g.from, -1) && !leads(g.last, 1)) continue;
      g.out = again = true;
      const across = (k) => { let n = 0; for (let q = g.s; q < g.e; q++) if (!on[cell(k, q)]) n++; return n >= (g.e - g.s) * 0.9; };
      while (g.from > k0 && across(g.from - 1)) g.from--; // through the crossing with the next gap
      while (g.last < k1 - 1 && across(g.last + 1)) g.last++;
      for (let k = g.from; k <= g.last; k++) for (let q = g.s - 1; q <= g.e; q++) if (!on[cell(k, q)]) mask[cell(k, q)] = 0;
    }
  }
}

/** Closing of a 0/1 mask with a (2r+1)^2 square: gaps up to 2r px wide (a card's dashed frame, its print) are filled. */
function closed(m, w, h, r) {
  const run = (src, value, reach) => { // every pixel within reach of one with that value gets it
    for (const [n, len, step, line] of [[h, w, 1, w], [w, h, w, 1]]) for (let q = 0; q < n; q++) {
      const at = q * line, was = [];
      for (let k = 0, last = -1e9; k < len; k++) { if (src[at + k * step] === value) last = k; was.push(k - last <= reach); }
      for (let k = len - 1, last = 1e9; k >= 0; k--) { if (src[at + k * step] === value) last = k; if (was[k] || last - k <= reach) src[at + k * step] = value; }
    }
  };
  run(m, 1, r); run(m, 0, r);
}

/** A part and everything it encloses. */
function filled(part, w, h) {
  const m = new Uint8Array(w * h), out = new Uint8Array(w * h), list = [];
  for (const j of part.list) m[j] = 1;
  const go = (x, y) => { const j = y * w + x; if (!m[j]) { m[j] = 2; list.push(j); } };
  for (let x = part.x0; x < part.x1; x++) { go(x, part.y0); go(x, part.y1 - 1); }
  for (let y = part.y0; y < part.y1; y++) { go(part.x0, y); go(part.x1 - 1, y); }
  for (let k = 0; k < list.length; k++) { const x = list[k] % w, y = (list[k] - x) / w; if (x > part.x0) go(x - 1, y); if (x < part.x1 - 1) go(x + 1, y); if (y > part.y0) go(x, y - 1); if (y < part.y1 - 1) go(x, y + 1); }
  for (let y = part.y0; y < part.y1; y++) for (let x = part.x0; x < part.x1; x++) if (m[y * w + x] !== 2) out[y * w + x] = 1;
  return out;
}

/** The rest of a card's white edge that its cut-out missed (a side not quite straight, its blur, a white patch beside it) would print as a black line: take it along. */
function rims(px, w, mask, on, body, x0, y0, bw, steps) {
  let edge = [];
  const near = (j, go) => { const x = j % bw; if (x) go(j - 1); if (x < bw - 1) go(j + 1); if (j >= bw) go(j - bw); if (j + bw < on.length) go(j + bw); };
  const at = (j) => (y0 + Math.floor(j / bw)) * w + x0 + (j % bw);
  for (let j = 0; j < on.length; j++) if (!mask[at(j)] && on[j]) { let by = false; near(j, (q) => { if (mask[at(q)] === CARD) by = true; }); if (by) edge.push(j); }
  for (let s = 0; edge.length; s++) {
    const next = [];
    for (const j of edge) {
      const i = at(j) * 4, lo = Math.min(px[i], px[i + 1], px[i + 2]), hi = Math.max(px[i], px[i + 1], px[i + 2]);
      // coloured: writing across the edge. Further out only a broad white patch, no white writing
      if (mask[at(j)] || hi - lo > 40 || (s >= steps && !(body[j] && lo > 200))) continue;
      mask[at(j)] = CARD;
      if (lo < 110) continue; // the blur of the edge, or something dark: no further
      near(j, (q) => { if (on[q] && !mask[at(q)]) next.push(q); });
    }
    edge = next;
  }
}

/** A pasted screenshot of another dark slide: one flat dark colour with a little on it. Better inverted than kept. */
function darkSlide(px, W, b, r) {
  const n = new Uint32Array(512), at = (x, y) => ((b.y0 + y) * W + b.x0 + x) * 4;
  let sum = 0, all = 0;
  for (let y = r.y0; y < r.y1; y += 2) for (let x = r.x0; x < r.x1; x += 2) { const i = at(x, y); sum += lum(px, i); all++; n[((px[i] >> 5) << 6) | ((px[i + 1] >> 5) << 3) | (px[i + 2] >> 5)]++; }
  return sum / all < 70 && Math.max(...n) > all * 0.75;
}

/**
 * Marks in mask (SOLID, CARD) the pictures and cards inside box b that have sides of their own. far(x0, y0, x1, y1): how far
 * every pixel of that box is from the slide's background; noise: the distance the bare slide itself reaches; opened:
 * removes strokes thinner than 2r+1 px from a mask; panels: boxes of dark panels that belong to the slide. b.type, b.light: what the detector made of it.
 * Returns true when nothing else in the box is left to look at.
 */
export function cutSolid(px, w, h, b, mask, { far, noise, opened, panels = [] }) {
  const pad = Math.round(w / 90), x0 = Math.max(0, Math.floor(b.x0) - pad), y0 = Math.max(0, Math.floor(b.y0) - pad), x1 = Math.min(w, Math.ceil(b.x1) + pad), y1 = Math.min(h, Math.ceil(b.y1) + pad);
  const bw = x1 - x0, bh = y1 - y0, box = { x0, y0 };
  if (bw < 24 || bh < 24) return false;
  const dist = far(x0, y0, x1, y1), on = new Uint8Array(bw * bh);
  for (let j = 0; j < on.length; j++) if (dist[j] > noise) on[j] = 1;
  // a dark panel of the slide that touches a light card (a heading's bar beside its icon) is no part of the card
  if (b.light) for (const p of panels) for (let y = Math.max(y0, Math.floor(p.y0)); y < Math.min(y1, p.y1); y++) for (let x = Math.max(x0, Math.floor(p.x0)); x < Math.min(x1, p.x1); x++) {
    const i = (y * w + x) * 4;
    if (lum(px, i) < 70 && Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 30) on[(y - y0) * bw + x - x0] = 0;
  }
  const card = b.type === "question-box", atEdge = { l: !x0, t: !y0, r: x1 === w, b: y1 === h };
  // what is no slide around a card: a patch painted over it in nearly the slide's colour is the slide too
  const paperish = on.slice();
  if (card) for (let j = 0; j < on.length; j++) { const x = j % bw; if (on[j] && dist[j] < 34 && lum(px, ((y0 + (j - x) / bw) * w + x0 + x) * 4) < 40) paperish[j] = 0; }
  const body = on.slice();
  opened(body, bw, bh, Math.max(2, Math.round(w / 275)));
  let all = 0, done = 0;
  for (let j = 0; j < body.length; j++) all += body[j];
  const paint = (m) => { for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (m[y * bw + x]) mask[(y0 + y) * w + x0 + x] = b.light ? CARD : SOLID; };
  const straight = card ? 0.7 : 0.55, shapes = [], bright = b.light ? new Uint8Array(bw * bh) : null;
  if (bright) for (let y = 0, j = 0; y < bh; y++) for (let x = 0; x < bw; x++, j++) if (lum(px, ((y0 + y) * w + x0 + x) * 4) > 120) bright[j] = 1;
  for (const part of parts(body, bw, bh, Math.max(400, w * h * 0.01))) {
    const r = rectangle(on, part, bw, bh, atEdge, straight, bright);
    if (r) shapes.push([part, r]);
    else if (!card) for (const half of halves(part, bw)) if (half.list.length > w * h * 0.01) { const q = rectangle(on, half, bw, bh, atEdge, straight, bright); if (q) shapes.push([half, q]); }
  }
  for (const [part, r] of shapes) {
    if (darkSlide(px, w, box, r)) continue;
    const m = new Uint8Array(bw * bh);
    for (let y = r.y0; y < r.y1; y++) m.fill(1, y * bw + r.x0, y * bw + r.x1);
    openCorners(m, card ? paperish : on, bw, r, card, pad);
    if (b.light) openGaps(m, paperish, bw, r);
    paint(m);
    done += part.list.length;
  }
  if (b.light) rims(px, w, mask, on, body, x0, y0, bw, pad);
  if (done >= all * 0.85) return true;
  if (!b.light) return false;
  // a light card with another shape (a step, a circle): its paper and everything printed on it
  const paper = new Uint8Array(bw * bh);
  for (let y = 0, j = 0; y < bh; y++) for (let x = 0; x < bw; x++, j++) if (on[j] && !mask[(y0 + y) * w + x0 + x] && lum(px, ((y0 + y) * w + x0 + x) * 4) > 140) paper[j] = 1;
  closed(paper, bw, bh, Math.max(1, Math.round(w / 370)));
  opened(paper, bw, bh, Math.max(2, Math.round(w / 275)));
  const cards = parts(paper, bw, bh, w * h * 0.0015);
  for (const part of cards) if (part.list.length > cards[0].list.length * 0.1) {
    const m = filled(part, bw, bh);
    for (let step = 0; step < 2; step++) { const was = m.slice(); for (let j = bw; j < m.length - bw; j++) if (!was[j] && on[j] && dist[j] > noise * 2 && (was[j - 1] || was[j + 1] || was[j - bw] || was[j + bw])) m[j] = 1; }
    paint(m);
  }
  rims(px, w, mask, on, body, x0, y0, bw, pad);
  return true;
}

// ------------------------------------------------------------------ light cards that nearly cover a dark slide
/**
 * The colour of a dark slide that mostly disappeared under pasted light cards, or null: a flat dark colour along the
 * edges of a page that is otherwise light. Without this such a page counts as light and its dark margins are printed.
 * A dark band with writing on it (a slide's title bar) is not a margin unless it goes round the page.
 */
export function darkMargins(px, w, h) {
  if (w < 60 || h < 40) return null;
  const W = Math.min(w, 320), H = Math.max(1, Math.round((h * W) / w)), at = (x, y) => (Math.min(h - 1, Math.floor(((y + 0.5) * h) / H)) * w + Math.min(w - 1, Math.floor(((x + 0.5) * w) / W))) * 4;
  const edge = [];
  for (let x = 0; x < W; x++) edge.push(at(x, 1), at(x, H - 2));
  for (let y = 0; y < H; y++) edge.push(at(1, y), at(W - 2, y));
  const dark = edge.filter((i) => lum(px, i) < 60);
  if (dark.length < edge.length * 0.28) return null;
  const mid = [0, 1, 2].map((c) => dark.map((i) => px[i + c]).sort((a, b) => a - b)[dark.length >> 1]);
  const near = (i) => Math.max(Math.abs(px[i] - mid[0]), Math.abs(px[i + 1] - mid[1]), Math.abs(px[i + 2] - mid[2])) <= 22;
  const share = edge.filter(near).length / edge.length;
  if (share < 0.28) return null;
  // the light part is clean paper, not the grey page of a scan with black borders
  let light = 0, white = 0;
  const m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = at(x, y), l = lum(px, i); if (l >= 128) { light++; if (l >= 236) white++; } if (near(i)) m[y * W + x] = 1; }
  if (light < W * H * 0.35 || white < light * 0.6) return null;
  if (share >= 0.45) return { r: mid[0], g: mid[1], b: mid[2] };
  // only a side or two: margins when they are empty
  let area = 0, marks = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (m[y * W + x]) { area++; continue; }
    const row = x > 4 && x < W - 5 && m[y * W + x - 5] && m[y * W + x + 5], col = y > 4 && y < H - 5 && m[(y - 5) * W + x] && m[(y + 5) * W + x];
    if (row || col) marks++;
  }
  return marks < area * 0.02 ? { r: mid[0], g: mid[1], b: mid[2] } : null;
}

// Highlighter drawn over a heading on a dark slide: a dark, strongly coloured band with the letters shining through in a
// paler shade. Both are "coloured marks", so printed as ink the word disappears in its own highlight. Found here, the
// band prints as a light tint, like every other coloured fill, and the word on it stays readable.

const Y = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * px: the small copy of the page the background was measured on; cw, ch: its cell size; fill: per cell, the colour (luma,
 * Cb, Cr) of a coloured fill there, or -1e4. Writes the bands' colours into the cells they cross.
 */
export function markerBands({ px, w, h, cw, ch }, gw, gh, fill) {
  const r = Math.max(2, Math.round(w / 210)), n = w * h, on = new Uint8Array(n), I = new Int32Array((w + 1) * (h + 1));
  for (let y = 0, j = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x < w; x++, j++) {
      const i = j * 4, top = Math.max(px[i], px[i + 1], px[i + 2]);
      if (top > 90 && top - Math.min(px[i], px[i + 1], px[i + 2]) > 70) { on[j] = 1; run++; }
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + run;
    }
  }
  // the bodies of thick marks only
  const core = new Uint8Array(n), s = 2 * r + 1;
  for (let y = 0; y + s <= h; y++) for (let x = 0; x + s <= w; x++) if (I[(y + s) * (w + 1) + x + s] - I[y * (w + 1) + x + s] - I[(y + s) * (w + 1) + x] + I[y * (w + 1) + x] >= s * s * 0.94) core[(y + r) * w + x + r] = 1;
  const seen = new Uint8Array(n);
  let found = 0;
  for (let k0 = 0; k0 < n; k0++) {
    if (!core[k0] || seen[k0]) continue;
    const list = [k0];
    seen[k0] = 1;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let k = 0; k < list.length; k++) {
      const j = list[k], x = j % w, y = (j - x) / w;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const q of [x ? j - 1 : j, x < w - 1 ? j + 1 : j, y ? j - w : j, y < h - 1 ? j + w : j]) if (core[q] && !seen[q]) { seen[q] = 1; list.push(q); }
    }
    x0 -= r; y0 -= r; x1 += r; y1 += r;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < bh * 2.2 || bw < w * 0.05 || bh > h * 0.12) continue;
    // one filled strip in two shades: the dull band, and the brighter letters on it
    const all = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const j = y * w + x, i = j * 4; if (on[j]) all.push([Y(px[i], px[i + 1], px[i + 2]), j]); }
    if (all.length < bw * bh * 0.76) continue;
    all.sort((a, b) => a[0] - b[0]);
    const base = all[Math.floor(all.length * 0.18)][0];
    if (base > 100) continue;
    const band = all.filter(([l]) => Math.abs(l - base) < 16), bright = all.filter(([l]) => l > base + 40);
    if (band.length < all.length * 0.2 || bright.length < all.length * 0.1 || band.length + bright.length < all.length * 0.55) continue;
    const c = [0, 0, 0];
    for (const [, j] of band) for (let q = 0; q < 3; q++) c[q] += px[j * 4 + q] / band.length;
    const l = Y(...c), u = 0.564 * (c[2] - l), v = 0.713 * (c[0] - l);
    for (let gy = Math.floor(y0 / ch); gy <= Math.min(gh - 1, Math.floor(y1 / ch)); gy++) for (let gx = Math.floor(x0 / cw); gx <= Math.min(gw - 1, Math.floor(x1 / cw)); gx++) { const f = (gy * gw + gx) * 3; fill[f] = l; fill[f + 1] = u; fill[f + 2] = v; }
    found++;
  }
  return found;
}

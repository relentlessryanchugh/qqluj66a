// Small drawn pages for the unit tests. Everything is seeded, so a test sees the same pixels on every run.
export const random = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export function page(w, h, bg = [255, 255, 255]) {
  const px = new Uint8ClampedArray(w * h * 4);
  const set = (x, y, c) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const i = (y * w + x) * 4; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255; };
  const p = {
    px, w, h, set,
    get: (x, y) => [px[(y * w + x) * 4], px[(y * w + x) * 4 + 1], px[(y * w + x) * 4 + 2]],
    rect(x, y, rw, rh, c) { for (let Y = Math.round(y); Y < Math.round(y + rh); Y++) for (let X = Math.round(x); X < Math.round(x + rw); X++) set(X, Y, c); },
    ring(cx, cy, r, width, c) { for (let y = cy - r - width; y <= cy + r + width; y++) for (let x = cx - r - width; x <= cx + r + width; x++) if (Math.abs(Math.hypot(x - cx, y - cy) - r) <= width / 2) set(x, y, c); },
  };
  p.rect(0, 0, w, h, bg);
  return p;
}

/** Lines of letter-like thin strokes. */
export function text(p, x, y, w, h, ink, size = 8) {
  const rnd = random(3);
  for (let Y = y; Y + size <= y + h; Y += size * 2) for (let X = x; X + 5 <= x + w; X += 7) {
    if (rnd() < 0.16) continue; // a space
    if (rnd() < 0.7) p.rect(X, Y, 1, size, ink);
    if (rnd() < 0.5) p.rect(X + 4, Y, 1, size, ink);
    p.rect(X, Y + Math.floor(rnd() * size), 5, 1, ink);
  }
}

/** Something like a photo: shaded, colourful, a little noisy. */
export function photo(p, x, y, w, h) {
  const rnd = random(11);
  for (let Y = Math.round(y); Y < Math.round(y + h); Y++) for (let X = Math.round(x); X < Math.round(x + w); X++) {
    const a = (X - x) / w, b = (Y - y) / h, n = rnd() * 8;
    p.set(X, Y, [70 + 160 * a + n, 60 + 90 * Math.abs(Math.sin(a * 5 + b * 4)) + n, 40 + 130 * b + n]);
  }
}

// Pictures and cards with edges of their own on a dark slide, block letters, highlighted headings: node --test test/
import test from "node:test";
import assert from "node:assert/strict";
import { INK_WINDOW, processPage } from "../site/js/filters.js";
import { darkMargins } from "../site/js/cutout.js";
import { detectPage } from "../site/js/lib/preserve/detect.js";
import { page, photo, text } from "./draw.mjs";

const SLIDE = [6, 12, 40], WHITE = [255, 255, 255];
const small = (p, w = 400) => { const s = p.w / w, h = Math.round(p.h / s), q = page(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) q.set(x, y, p.get(Math.floor(x * s), Math.floor(y * s))); return q; };
const detect = (p) => { const s = small(p); return detectPage({ data: s.px, width: s.w, height: s.h }); };
/** As the site does it: look at a small copy, then convert the page with what was found. */
const convert = (p, filters = ["invert", "posterize"]) => { const { regions } = detect(p); processPage(p.px, p.w, p.h, { filters, preserveImages: true, regions, weight: "standard", windowSize: INK_WINDOW.standard, masks: [] }); return p; };
const share = (p, fn, x0, y0, w, h) => { let n = 0; for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (fn(...p.get(x, y))) n++; return n / (w * h); };
const white = (r, g, b) => Math.min(r, g, b) >= 245, dark = (r, g, b) => Math.max(r, g, b) < 110;

test("a picture with a border of its own keeps the parts that are as dark as the slide", () => {
  for (const [w, h] of [[1100, 619], [1600, 900]]) {
    const k = w / 1100, box = (p, x, y, bw, bh, c) => p.rect(Math.round(x * k), Math.round(y * k), Math.round(bw * k), Math.round(bh * k), c);
    const p = page(w, h, SLIDE);
    photo(p, Math.round(600 * k), Math.round(60 * k), Math.round(400 * k), Math.round(480 * k));
    box(p, 700, 300, 200, 200, [22, 20, 24]); // a black shirt
    convert(p);
    assert.ok(share(p, dark, Math.round(710 * k), Math.round(310 * k), Math.round(180 * k), Math.round(180 * k)) > 0.98, `${w}: the shirt is still dark`);
    assert.ok(share(p, white, 0, 0, Math.round(560 * k), h) > 0.99, `${w}: the slide is white`);
  }
});

test("big block letters are writing, not a picture: they print dark", () => {
  const p = page(1100, 619, SLIDE);
  // T, H, I: strokes 26 px thick
  for (const [x, y, w, h] of [[200, 200, 110, 26], [242, 200, 26, 120], [330, 200, 26, 120], [330, 247, 90, 26], [394, 200, 26, 120], [440, 200, 26, 120]]) p.rect(x, y, w, h, WHITE);
  convert(p);
  assert.ok(share(p, dark, 246, 230, 18, 80) > 0.95);
  assert.ok(share(p, dark, 334, 205, 18, 110) > 0.95);
});

test("light cards that leave little of a dark slide: the slide turns white, the cards stay", () => {
  const p = page(1100, 619, SLIDE);
  p.rect(30, 40, 500, 550, WHITE); p.rect(545, 60, 520, 530, WHITE);
  text(p, 60, 70, 440, 480, [20, 20, 20], 12); text(p, 575, 90, 460, 470, [190, 30, 30], 12);
  assert.ok(darkMargins(small(p).px, 400, 225), "the margins are found");
  convert(p);
  assert.ok(share(p, white, 0, 0, 1100, 30) > 0.99, "above the cards");
  assert.ok(share(p, white, 1075, 0, 25, 619) > 0.99, "beside the cards");
  assert.ok(share(p, dark, 60, 70, 440, 480) > 0.05, "the print on a card is still dark");
  assert.ok(share(p, (r, g, b) => r > 150 && g < 90 && b < 90, 575, 90, 460, 470) > 0.05, "and red where it was red");
});

test("a light page, and a scan with black borders, have no dark margins", () => {
  const p = page(400, 225);
  text(p, 20, 20, 360, 180, [20, 20, 20]);
  assert.equal(darkMargins(p.px, 400, 225), null);
  const bar = page(400, 225);
  bar.rect(0, 0, 400, 40, [10, 20, 60]); text(bar, 20, 10, 300, 20, WHITE); // a title bar with writing on it
  assert.equal(darkMargins(bar.px, 400, 225), null);
  const scan = page(400, 225, [12, 12, 12]);
  scan.rect(20, 15, 360, 195, [205, 203, 198]);
  assert.equal(darkMargins(scan.px, 400, 225), null);
});

test("handwriting in the empty corner of a stepped card prints like the rest of the slide", () => {
  const p = page(1100, 619, SLIDE);
  p.rect(40, 60, 520, 250, WHITE); p.rect(40, 310, 200, 250, WHITE);
  text(p, 60, 80, 460, 200, [20, 20, 20], 12);
  for (let k = 0; k < 6; k++) p.rect(330 + k * 22, 400, 4, 60, [255, 90, 90]); // strokes in the corner
  convert(p);
  assert.ok(share(p, white, 400, 330, 30, 40) > 0.99, "no dark block");
  assert.ok(share(p, (r, g, b) => r - g > 60, 331, 405, 2, 50) > 0.95, "the strokes are still red");
});

test("a word under a dark highlighter stays readable", () => {
  const p = page(1100, 619, SLIDE);
  p.rect(300, 100, 220, 26, [132, 13, 10]);
  for (let k = 0; k < 9; k++) { p.rect(310 + k * 22, 102, 6, 22, [250, 132, 124]); p.rect(310 + k * 22, 102, 14, 6, [250, 132, 124]); }
  convert(p);
  const luma = (x, y) => { const [r, g, b] = p.get(x, y); return 0.299 * r + 0.587 * g + 0.114 * b; };
  assert.ok(luma(324, 118) - luma(312, 118) > 50, `band ${luma(324, 118)}, letter ${luma(312, 118)}`);
});

test("the slide between cards that were taken for one turns white, a table's lines stay", () => {
  const p = page(1100, 619, SLIDE);
  p.rect(20, 60, 500, 180, WHITE); p.rect(20, 240, 290, 340, WHITE); // a text column beside...
  p.rect(328, 258, 420, 322, WHITE); // ...a picture, with an L of slide between them
  p.rect(532, 60, 548, 186, WHITE);
  text(p, 40, 75, 450, 150, [20, 20, 20], 12); text(p, 40, 255, 250, 300, [20, 20, 20], 12); text(p, 560, 75, 480, 150, [20, 20, 20], 12);
  p.rect(400, 330, 280, 180, [120, 190, 90]);
  convert(p);
  assert.ok(share(p, white, 314, 300, 10, 260) > 0.97, "the upright gap");
  assert.ok(share(p, white, 340, 244, 170, 10) > 0.97, "the level gap");
  assert.ok(share(p, dark, 40, 255, 250, 300) > 0.05, "the print beside it is still dark");
  const t = page(2200, 1238, SLIDE);
  t.rect(100, 100, 1500, 1000, WHITE);
  for (let k = 0; k < 5; k++) { t.rect(100, 300 + k * 180, 1500, 5, [10, 10, 14]); t.rect(400 + k * 250, 100, 5, 1000, [10, 10, 14]); }
  text(t, 130, 130, 220, 140, [20, 20, 20], 24);
  convert(t);
  assert.ok(share(t, dark, 700, 481, 400, 3) > 0.95, "a level line of the table");
  assert.ok(share(t, dark, 901, 520, 3, 100) > 0.95, "an upright one");
});

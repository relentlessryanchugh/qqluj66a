// Preserve detection on drawn pages: node --test test/
import test from "node:test";
import assert from "node:assert/strict";
import { PRESERVE_CONFIG } from "../site/js/lib/preserve/config.js";
import { detectPage, estimateBackground, mergeRegions, scoreCell } from "../site/js/lib/preserve/detect.js";
import { isFlattened, overlap } from "../site/js/lib/preserve/structure.js";
import { page, photo, random, text } from "./draw.mjs";

const covers = (region, box) => overlap(region, box) / (box.w * box.h);
const detect = (p, structure = null) => detectPage({ data: p.px, width: p.w, height: p.h, structure, pageIndex: 4 });

test("background: most common colour, and the 0.35 luminance line between dark and light pages", () => {
  const p = page(400, 225, [12, 14, 30]);
  p.rect(150, 80, 90, 60, [240, 240, 240]);
  const bg = estimateBackground(p.px, p.w, p.h);
  assert.deepEqual([bg.r, bg.g, bg.b].map(Math.round), [12, 14, 30]);
  assert.equal(detect(p).isDarkBackground, true);
  assert.equal(detect(page(400, 225, [89, 89, 89])).isDarkBackground, true);
  assert.equal(detect(page(400, 225, [92, 92, 92])).isDarkBackground, false);
});

test("a plain text slide has nothing to preserve, dark or light", () => {
  for (const [bg, ink] of [[[8, 8, 12], [250, 250, 250]], [[8, 8, 12], [255, 210, 60]], [[255, 255, 255], [20, 20, 20]]]) {
    const p = page(400, 225, bg);
    text(p, 20, 20, 360, 180, ink);
    const r = detect(p);
    assert.equal(r.preserved, false, JSON.stringify(r.regions));
    assert.deepEqual(r.regions, []);
    assert.equal(r.pageIndex, 4);
  }
});

test("lines of small text of equal length are not a ruled table", () => {
  const p = page(400, 566);
  // letters that nearly touch, as 12 pt text does at this size, with bars on the same baseline
  for (let line = 0; line < 24; line++) for (let x = 30; x < 365; x += 4) { p.rect(x, 60 + line * 12, 3, 1, [30, 30, 30]); p.rect(x, 60 + line * 12 - 4, 1, 4, [30, 30, 30]); }
  assert.deepEqual(detect(p).regions, []);
});

test("a photo on a dark slide is found where it is, and the text beside it is not part of it", () => {
  const p = page(400, 225, [10, 10, 14]);
  text(p, 15, 20, 170, 180, [255, 255, 255]);
  photo(p, 220, 40, 150, 130);
  const r = detect(p), box = { x: 220 / 400, y: 40 / 225, w: 150 / 400, h: 130 / 225 };
  assert.equal(r.preserved, true);
  assert.equal(r.regions.length, 1);
  assert.ok(["photo", "illustration"].includes(r.regions[0].type), r.regions[0].type);
  assert.ok(covers(r.regions[0], box) > 0.97);
  assert.ok(r.regions[0].x > 190 / 400, "stays clear of the text");
  assert.ok(r.regions[0].confidence > 0 && r.regions[0].confidence <= 1);
  assert.ok(r.reasons.length > 0);
});

test("a ruled table is one table region", () => {
  const p = page(400, 225);
  for (let k = 0; k <= 4; k++) p.rect(60, 50 + k * 30, 281, 2, [0, 0, 0]);
  for (let k = 0; k <= 3; k++) p.rect(60 + k * 93, 50, 2, 122, [0, 0, 0]);
  const r = detect(p);
  assert.equal(r.regions.length, 1);
  assert.equal(r.regions[0].type, "table");
  assert.ok(covers(r.regions[0], { x: 60 / 400, y: 50 / 225, w: 281 / 400, h: 122 / 225 }) > 0.95);
});

test("a light card pasted on a dark slide is a question box", () => {
  const p = page(400, 225, [10, 10, 14]);
  p.rect(60, 50, 260, 110, [255, 255, 255]);
  text(p, 72, 62, 236, 90, [20, 20, 20]);
  const r = detect(p);
  assert.equal(r.regions.length, 1);
  assert.equal(r.regions[0].type, "question-box");
  assert.equal(r.regions[0].lineArt, false);
});

test("a drawing of thin strokes is a diagram marked as line art", () => {
  const p = page(400, 225, [10, 10, 14]);
  p.ring(140, 110, 60, 2, [120, 220, 255]);
  p.ring(240, 110, 60, 2, [255, 180, 80]);
  const r = detect(p);
  assert.equal(r.regions.length, 1);
  assert.equal(r.regions[0].type, "diagram");
  assert.equal(r.regions[0].lineArt, true);
});

test("a page that is all picture is one whole-page region", () => {
  const p = page(400, 225);
  photo(p, 0, 0, 400, 225);
  const r = detect(p);
  assert.equal(r.regions.length, 1);
  assert.deepEqual([r.regions[0].x, r.regions[0].y, r.regions[0].w, r.regions[0].h], [0, 0, 1, 1]);
});

test("an empty page and a tiny mark are not preserved", () => {
  assert.equal(detect(page(400, 225)).preserved, false);
  const p = page(400, 225, [0, 0, 0]);
  photo(p, 375, 4, 18, 18); // an institute logo
  assert.deepEqual(detect(p).regions, []);
});

test("PDF structure: an embedded image counts even where the pixels say little; a full-page image is a flattened slide", () => {
  const p = page(400, 225);
  p.rect(100, 50, 160, 100, [225, 225, 225]);
  const image = { x: 100 / 400, y: 50 / 225, w: 160 / 400, h: 100 / 225 };
  const r = detect(p, { images: [image], paths: [], texts: [], chars: 300 });
  assert.equal(r.preserved, true);
  assert.ok(covers(r.regions[0], image) > 0.95);
  const whole = { images: [{ x: 0, y: 0, w: 1, h: 1 }], paths: [], texts: [], chars: 0 };
  assert.equal(isFlattened(whole, PRESERVE_CONFIG), true);
  assert.equal(isFlattened({ ...whole, chars: 900 }, PRESERVE_CONFIG), false);
  const slide = page(400, 225, [8, 8, 12]);
  text(slide, 20, 20, 360, 180, [250, 250, 250]);
  assert.deepEqual(detect(slide, whole).regions, [], "the flat image itself is not a picture to keep");
});

test("thresholds come from the config object", () => {
  const p = page(400, 225, [100, 100, 100]);
  assert.equal(detectPage({ data: p.px, width: p.w, height: p.h }, { darkLuminance: 0.5 }).isDarkBackground, true);
  assert.equal(PRESERVE_CONFIG.darkLuminance, 0.35);
  assert.ok(Object.isFrozen(PRESERVE_CONFIG));
});

test("cell score: shaded colour beats a flat fill", () => {
  const p = page(64, 64);
  photo(p, 0, 0, 32, 64);
  p.rect(32, 0, 32, 64, [40, 40, 40]);
  const a = scoreCell(p.px, 64, 64, 8, 8, 16, null).score, b = scoreCell(p.px, 64, 64, 40, 8, 16, null).score;
  assert.ok(a > PRESERVE_CONFIG.visualScore && b < PRESERVE_CONFIG.visualScore, `${a} ${b}`);
});

test("merging: overlapping regions become one, separate ones stay", () => {
  const r = (x, y, w, h, type = "illustration") => ({ x, y, w, h, type, confidence: 0.6, lineArt: false });
  const out = mergeRegions([r(0.1, 0.1, 0.3, 0.3), r(0.2, 0.2, 0.3, 0.3), r(0.7, 0.7, 0.2, 0.2)]);
  assert.equal(out.length, 2);
  assert.ok(Math.abs(out[0].w - 0.4) < 1e-9 && Math.abs(out[0].h - 0.4) < 1e-9);
});

test("every region is inside the page, whatever the page holds", () => {
  const rnd = random(7);
  for (let k = 0; k < 12; k++) {
    const p = page(400, 225, [rnd() * 255, rnd() * 255, rnd() * 255]);
    for (let n = 0; n < 6; n++) {
      const x = rnd() * 380, y = rnd() * 200, w = rnd() * 200, h = rnd() * 120;
      if (rnd() > 0.5) photo(p, x, y, w, h); else p.rect(x, y, w, h, [rnd() * 255, rnd() * 255, rnd() * 255]);
    }
    for (const r of detect(p).regions) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1 + 1e-9 && r.y + r.h <= 1 + 1e-9, JSON.stringify(r));
  }
});

// The print styles with the detector's regions ("Keep diagrams") and ink weight: node --test test/
import test from "node:test";
import assert from "node:assert/strict";
import { INK_WINDOW, processPage } from "../site/js/filters.js";
import { WEIGHTS, despeckle, inkWeight, strokeGrow } from "../site/js/keep.js";
import { page, photo, text } from "./draw.mjs";

const STYLES = { color: ["invert", "posterize"], gray: ["invert", "posterize", "grayscale"], bw: ["invert", "posterize", "grayscale", "threshold"] };
const run = (p, style, msg = {}) => {
  const weight = msg.weight || "standard";
  processPage(p.px, p.w, p.h, { filters: STYLES[style] || style, preserveImages: true, regions: [], weight, windowSize: INK_WINDOW[weight], masks: [], ...msg });
  return p;
};
const share = (p, fn, b = { x: 0, y: 0, w: p.w, h: p.h }) => { let n = 0; for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) if (fn(...p.get(x, y))) n++; return n / (b.w * b.h); };
const white = (r, g, b) => Math.min(r, g, b) >= 250, black = (r, g, b) => Math.max(r, g, b) < 60, middle = (r) => r >= 60 && r < 235;
const DARK = [10, 12, 20], BLACK = [0, 0, 0];
const slide = (ink = [255, 255, 255]) => { const p = page(800, 450, DARK); text(p, 40, 40, 700, 340, ink, 14); return p; };
const region = (p, x, y, w, h, type) => ({ x: x / p.w, y: y / p.h, w: w / p.w, h: h / p.h, type, lineArt: false });

test("a dark slide becomes white paper with dark ink in every style", () => {
  for (const style of Object.keys(STYLES)) {
    const p = run(slide(), style);
    assert.ok(share(p, white) > 0.6, `${style}: paper ${share(p, white)}`);
    assert.ok(share(p, (r, g, b) => Math.max(r, g, b) < 110) > 0.02, `${style}: ink`);
  }
  assert.equal(share(run(slide(), "bw"), middle), 0, "no half tones in Black & White");
});

test("a picture on a dark slide keeps its own pixels, and is soft grey in Black & White", () => {
  const inner = { x: 470, y: 110, w: 220, h: 180 };
  const make = () => { const p = page(800, 450, DARK); text(p, 30, 40, 360, 340, [255, 255, 255], 14); photo(p, 440, 90, 280, 225); return p; };
  const before = make(), regions = [region(before, 440, 90, 280, 225, "photo")], color = run(make(), "color", { regions });
  let off = 0;
  for (let y = inner.y; y < inner.y + inner.h; y++) for (let x = inner.x; x < inner.x + inner.w; x++) { const a = before.get(x, y), b = color.get(x, y); off = Math.max(off, ...a.map((v, c) => Math.abs(v - b[c]))); }
  assert.ok(off <= 2, `largest difference ${off}`);
  const bw = run(make(), "bw", { regions });
  assert.ok(share(bw, middle, inner) > 0.9, `soft grey ${share(bw, middle, inner)}`);
  assert.equal(share(bw, (r) => r < 20, inner), 0, "no black block");
});

// a pasted page: a line of type, a highlighted line and a shaded drawing on white paper
const card = (bg) => {
  const p = page(1100, 620, bg);
  p.rect(100, 60, 900, 500, [255, 255, 255]);
  text(p, 130, 90, 400, 150, BLACK, 14);
  p.rect(126, 286, 408, 92, [255, 226, 90]);
  text(p, 130, 290, 400, 84, BLACK, 14);
  photo(p, 620, 150, 300, 260);
  return p;
};

test("Black & White: type and highlighted type on a pasted page print solid black, its drawing soft grey", () => {
  for (const bg of [DARK, [255, 255, 255]]) {
    const p = card(bg), raw = card(bg), regions = [region(p, 100, 60, 900, 500, "question-box")];
    run(p, "bw", { regions });
    for (const [name, b] of [["type", { x: 130, y: 90, w: 400, h: 150 }], ["highlighted type", { x: 130, y: 290, w: 400, h: 80 }]]) {
      const ink = share(raw, black, b), got = share(p, black, b);
      assert.ok(got >= ink * 0.95, `${name} on ${bg}: ${got} of ${ink}`);
      assert.ok(share(p, middle, b) < 0.005, `${name} on ${bg}: grey ${share(p, middle, b)}`);
      assert.ok(share(p, white, b) > 0.5, `${name} on ${bg}: paper ${share(p, white, b)}`);
    }
    assert.ok(share(p, middle, { x: 640, y: 170, w: 260, h: 220 }) > 0.9, `drawing on ${bg}`);
  }
});

test("a strip of slide between the detector's box and the photo is not left as a black line", () => {
  for (const style of Object.keys(STYLES)) {
    const p = page(800, 450, DARK);
    photo(p, 500, 40, 280, 360);
    for (let y = 40; y < 400; y++) if (y % 24 < 16) p.rect(494, y, 6, 1, [26, 26, 34]); // the ragged edge of a pasted photo
    run(p, style, { regions: [region(p, 492, 36, 292, 368, "photo")], imageBoxes: [{ x0: 494, y0: 40, x1: 780, y1: 400, opaque: true }] });
    assert.equal(share(p, (r, g, b) => Math.max(r, g, b) < 120, { x: 480, y: 30, w: 18, h: 390 }), 0, style);
  }
});

test("Keep diagrams on a light slide: the photo keeps its colours, the tinted paper turns white", () => {
  const make = () => { const p = page(800, 450, [251, 244, 228]); text(p, 30, 40, 360, 340, BLACK, 14); photo(p, 440, 90, 280, 225); return p; };
  const before = make(), p = run(make(), "color", { regions: [region(before, 436, 86, 288, 233, "photo")] });
  assert.ok(white(...p.get(5, 5)) && white(...p.get(437, 88)), "paper");
  for (const [x, y] of [[480, 120], [600, 200], [700, 300]]) assert.ok(p.get(x, y).every((v, c) => Math.abs(v - before.get(x, y)[c]) <= 2), `${x},${y}`);
});

test("a slide that is one picture is returned as it is in Color", () => {
  const p = page(400, 225), q = page(400, 225);
  photo(p, 0, 0, 400, 225); photo(q, 0, 0, 400, 225);
  run(p, "color", { regions: [{ x: 0, y: 0, w: 1, h: 1, type: "photo", lineArt: false }] });
  assert.deepEqual(p.px, q.px);
});

test("line drawings and switched-off Keep diagrams are converted like the rest", () => {
  const make = () => { const p = page(800, 450, DARK); p.ring(600, 200, 80, 3, [255, 255, 255]); return p; };
  const lines = { ...region(make(), 500, 100, 200, 200, "illustration"), lineArt: true };
  assert.ok(black(...run(make(), "color", { regions: [lines] }).get(680, 200)), "white strokes print dark");
  const pic = () => { const p = page(800, 450, DARK); photo(p, 440, 90, 280, 225); return p; }, regions = [region(pic(), 440, 90, 280, 225, "photo")];
  assert.notDeepEqual(run(pic(), "color", { regions }).get(600, 200), run(pic(), "color", { regions, preserveImages: false }).get(600, 200));
});

test("ink weight: what each weight does in each style", () => {
  const grow = (style) => Object.keys(WEIGHTS).map((w) => strokeGrow(w, style));
  assert.deepEqual(grow([]), [0, 0, 0], "Original colours");
  assert.deepEqual(grow(["invert"]), [0, 0, 0], "Original colours on a dark slide");
  assert.deepEqual(grow(STYLES.color), [-1, 0, 1]);
  assert.deepEqual(grow(STYLES.gray), [-1, 0, 1]);
  assert.deepEqual(grow(STYLES.bw), [0, 0, 1], "Black & White is never thinned");
  assert.deepEqual(INK_WINDOW, { fine: 22, standard: 34, bold: 48 });
  for (const style of Object.keys(STYLES)) {
    const make = () => { const p = page(1600, 900, DARK); text(p, 100, 100, 1400, 600, [255, 255, 255], 18); return p; };
    const [fine, standard, bold] = ["fine", "standard", "bold"].map((weight) => share(run(make(), style, { weight }), (r, g, b) => Math.max(r, g, b) < 128));
    assert.ok(bold > standard && standard >= fine, `${style}: ${fine} ${standard} ${bold}`);
  }
});

test("ink weight leaves pictures as they are and never thins a one-pixel line away", () => {
  const make = () => { const p = page(1600, 900, DARK); photo(p, 900, 200, 500, 400); p.rect(100, 100, 600, 1, [255, 255, 255]); return p; };
  const regions = [region(make(), 900, 200, 500, 400, "photo")], inner = { x: 910, y: 210, w: 480, h: 380 };
  const [fine, standard, bold] = ["fine", "standard", "bold"].map((weight) => run(make(), "color", { regions, weight }));
  for (const p of [fine, bold]) for (let y = inner.y; y < inner.y + inner.h; y += 7) for (let x = inner.x; x < inner.x + inner.w; x += 7) assert.deepEqual(p.get(x, y), standard.get(x, y));
  assert.ok(fine.get(300, 100)[0] < 128, "the line is still there");
  const p = page(1600, 60); p.rect(100, 20, 7, 20, BLACK);
  const before = p.px.slice();
  inkWeight(p.px, p.w, p.h, 1, new Uint8Array(1600 * 60).fill(7));
  assert.deepEqual(p.px, before);
});

test("specks go; strokes, dots and pale tints stay", () => {
  const p = page(1600, 100, [252, 252, 251]);
  p.rect(50, 50, 1, 1, BLACK); p.rect(20, 20, 1, 12, BLACK); p.rect(70, 70, 3, 3, BLACK); p.rect(200, 20, 300, 40, [248, 250, 255]);
  despeckle(p.px, p.w, p.h);
  assert.deepEqual(p.get(50, 50), [255, 255, 255]);
  assert.deepEqual(p.get(20, 25), BLACK);
  assert.deepEqual(p.get(71, 71), BLACK);
  assert.deepEqual(p.get(0, 0), [255, 255, 255]);
  assert.deepEqual(p.get(300, 40), [248, 250, 255]);
});

test("logo boxes are white over a kept picture; without a detector result the old look for light boxes still works", () => {
  const p = page(800, 450, DARK);
  photo(p, 640, 0, 160, 90);
  run(p, "color", { masks: [{ shape: "rectangle", x: 0.8, y: 0, width: 0.2, height: 0.2 }], regions: [region(p, 640, 0, 160, 90, "photo")] });
  assert.equal(share(p, white, { x: 640, y: 0, w: 159, h: 89 }), 1);
  const q = page(800, 450, DARK);
  q.rect(300, 100, 300, 200, [255, 255, 255]); text(q, 320, 120, 260, 160, [200, 30, 30], 14);
  run(q, "color", { regions: null });
  assert.ok(share(q, (r, g, b) => r > 150 && g < 90 && b < 90, { x: 320, y: 120, w: 260, h: 160 }) > 0.05, "red type on the white card is still red");
});

test("a big round letter in a tinted box prints solid black, not as a small grey picture", () => {
  const p = page(600, 600, [255, 184, 200]), paper = [184, 208, 255], ink = [34, 34, 34], regions = [region(p, 0, 300, 600, 300, "question-box")];
  p.rect(0, 300, 600, 300, paper);
  for (let y = 420; y < 480; y++) for (let x = 270; x < 330; x++) { // an O with the soft edge every drawn letter has
    const a = Math.max(0, Math.min(1, 5.5 - Math.abs(Math.hypot(x - 300, y - 450) - 14)));
    p.set(x, y, ink.map((v, c) => Math.round(v * a + paper[c] * (1 - a))));
  }
  run(p, "bw", { regions });
  assert.equal(share(p, middle), 0, "no grey");
  assert.ok(p.get(314, 450)[0] < 20 && p.get(300, 450)[0] === 255, "black letter, white middle");
});

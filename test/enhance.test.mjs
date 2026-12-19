// Image filters, sheet geometry and settings of the Notes Enhancer: node --test test/
import test from "node:test";
import assert from "node:assert/strict";
import { MODES, WEIGHTS, despeckle, enhancePage, inkWeight, packGray4, softGray } from "../site/js/enhance/image.js";
import { DEFAULTS, LAYOUTS, PAPERS, cleanSettings, defaultLayout, fit, layoutById, layoutSize, paperShapes, slideBoxes } from "../site/js/enhance/sheets.js";
import { page, photo, text } from "./draw.mjs";

const MM = 72 / 25.4;
const base = { mode: "color", weight: "standard", preserve: false, regions: [], dark: true, masks: [] };
const run = (p, msg) => { enhancePage(p.px, p.w, p.h, { ...base, ...msg }); return p; };
const share = (p, fn, b = { x: 0, y: 0, w: p.w, h: p.h }) => { let n = 0; for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) if (fn(...p.get(x, y))) n++; return n / (b.w * b.h); };
const white = (r, g, b) => Math.min(r, g, b) >= 250;
const slide = (ink = [255, 255, 255]) => { const p = page(800, 450, [10, 12, 20]); text(p, 40, 40, 700, 340, ink, 14); return p; };

test("a dark slide becomes white paper with dark ink in every mode", () => {
  for (const mode of Object.keys(MODES)) {
    const p = run(slide(), { mode });
    assert.ok(share(p, white) > 0.6, `${mode}: paper ${share(p, white)}`);
    assert.ok(share(p, (r, g, b) => Math.max(r, g, b) < 110) > 0.02, `${mode}: ink`);
    assert.ok(white(...p.get(5, 5)), mode);
  }
});

test("color keeps the hue of the ink; grayscale has none; black & white is pure", () => {
  const red = run(slide([255, 90, 90]), { mode: "color" });
  assert.ok(share(red, (r, g, b) => r > g + 60 && r > b + 60) > 0.02, "red ink stays red");
  for (const mode of ["gray", "bw"]) assert.equal(share(run(slide([255, 90, 90]), { mode }), (r, g, b) => r !== g || g !== b), 0, mode);
  assert.equal(share(run(slide(), { mode: "bw" }), (r) => r > 60 && r < 200), 0, "no half tones");
});

test("a light page stays a light page", () => {
  const p = page(800, 450);
  text(p, 40, 40, 700, 340, [20, 20, 20], 14);
  run(p, { dark: false, mode: "gray" });
  assert.ok(share(p, white) > 0.6);
});

test("a preserved region keeps its own pixels, and is not inverted when made grey", () => {
  const region = { x: 0.55, y: 0.2, w: 0.35, h: 0.5, type: "photo", lineArt: false };
  const inner = { x: 470, y: 110, w: 220, h: 180 };
  const make = () => { const p = page(800, 450, [10, 12, 20]); text(p, 30, 40, 360, 340, [255, 255, 255], 14); photo(p, 440, 90, 280, 225); return p; };
  const before = make(), color = run(make(), { preserve: true, regions: [region] });
  let off = 0;
  for (let y = inner.y; y < inner.y + inner.h; y++) for (let x = inner.x; x < inner.x + inner.w; x++) { const a = before.get(x, y), b = color.get(x, y); off = Math.max(off, ...a.map((v, c) => Math.abs(v - b[c]))); }
  assert.ok(off <= 2, `largest difference ${off}`);
  assert.ok(white(...color.get(5, 5)), "the slide around it is white");
  const gray = run(make(), { mode: "bw", preserve: true, regions: [region] });
  const [x0, x1] = [480, 680], lum = (p, x) => { const [r, g, b] = p.get(x, 200); return r * 0.3 + g * 0.59 + b * 0.11; };
  assert.equal(Math.sign(lum(before, x1) - lum(before, x0)), Math.sign(lum(gray, x1) - lum(gray, x0)), "light stays light");
  assert.equal(share(gray, (r) => r < 20, inner), 0, "no black block");
});

test("preserve off converts the region like the rest", () => {
  const make = () => { const p = page(800, 450, [10, 12, 20]); photo(p, 440, 90, 280, 225); return p; };
  const on = run(make(), { preserve: true, regions: [{ x: 0.55, y: 0.2, w: 0.35, h: 0.5 }] }), off = run(make(), { preserve: false, regions: [{ x: 0.55, y: 0.2, w: 0.35, h: 0.5 }] });
  assert.notDeepEqual(on.get(600, 200), off.get(600, 200));
});

test("a whole-page picture is returned untouched in color", () => {
  const p = page(400, 225), q = page(400, 225);
  photo(p, 0, 0, 400, 225); photo(q, 0, 0, 400, 225);
  run(p, { preserve: true, regions: [{ x: 0, y: 0, w: 1, h: 1 }] });
  assert.deepEqual(p.px, q.px);
});

test("ink weight: deep is heavier than standard, fine lighter, and a hairline survives", () => {
  const make = () => { const p = page(1600, 200); for (let k = 0; k < 10; k++) p.rect(100 + k * 60, 20, 7, 160, [0, 0, 0]); p.rect(900, 20, 1, 160, [0, 0, 0]); return p; };
  const ink = (grow) => { const p = make(); inkWeight(p.px, p.w, p.h, grow); return { n: share(p, (r) => r < 128), width: [...Array(20)].filter((_, k) => p.get(94 + k, 100)[0] < 128).length, hair: p.get(900, 100)[0] }; };
  const [fine, standard, deep] = [WEIGHTS.fine, WEIGHTS.standard, WEIGHTS.deep].map((w) => ink(w.grow));
  assert.ok(fine.n < standard.n && standard.n < deep.n);
  assert.deepEqual([fine.width, standard.width, deep.width], [5, 7, 9]);
  assert.ok(fine.hair < 128, "a one-pixel line is not thinned away");
});

test("ink weight leaves kept pixels alone", () => {
  const p = page(1600, 60); p.rect(100, 20, 7, 20, [0, 0, 0]);
  const before = p.px.slice();
  inkWeight(p.px, p.w, p.h, 1, new Uint8Array(1600 * 60).fill(1));
  assert.deepEqual(p.px, before);
});

test("specks go, strokes and dots stay, paper tint turns white", () => {
  const p = page(100, 100, [252, 252, 251]);
  p.rect(50, 50, 1, 1, [0, 0, 0]); p.rect(20, 20, 1, 12, [0, 0, 0]); p.rect(70, 70, 3, 3, [0, 0, 0]);
  despeckle(p.px, 100, 100);
  assert.deepEqual(p.get(50, 50), [255, 255, 255]);
  assert.deepEqual(p.get(20, 25), [0, 0, 0]);
  assert.deepEqual(p.get(71, 71), [0, 0, 0]);
  assert.deepEqual(p.get(0, 0), [255, 255, 255]);
});

test("logo boxes are white on any page, at the same place whatever its size", () => {
  for (const [w, h] of [[800, 450], [400, 566]]) {
    const p = page(w, h, [10, 12, 20]);
    photo(p, w * 0.8, 0, w * 0.2, h * 0.2);
    run(p, { masks: [{ x: 0.8, y: 0, w: 0.2, h: 0.2 }], preserve: true, regions: [{ x: 0.8, y: 0, w: 0.2, h: 0.2 }] });
    assert.equal(share(p, white, { x: Math.ceil(w * 0.8), y: 0, w: Math.floor(w * 0.2) - 1, h: Math.floor(h * 0.2) - 1 }), 1);
  }
});

test("soft grey lifts shadows and keeps order; 4-bit packing keeps both pixels of a byte", () => {
  assert.equal(softGray(90, false), 90);
  assert.ok(softGray(0, true) >= 25);
  for (let l = 1; l < 256; l++) assert.ok(softGray(l, true) >= softGray(l - 1, true));
  const p = page(3, 2); p.set(0, 0, [0, 0, 0]); p.set(2, 1, [136, 136, 136]);
  assert.deepEqual([...packGray4(p.px, 3, 2)], [0x0f, 0xf0, 0xff, 0x80]);
});

test("every layout keeps its slides on the sheet, apart, and in number", () => {
  for (const l of LAYOUTS) for (const orientation of ["portrait", "landscape"]) for (const [margin, gap] of [[8, 5], [0, 0], [25, 20]]) {
    const { W, H, boxes } = slideBoxes({ ...DEFAULTS, orientation, layout: l.id, per: l.per, advanced: true, margin, gap, pageNumbers: true });
    assert.ok(orientation === "portrait" ? W < H : W > H);
    assert.equal(boxes.length, l.per);
    for (const [i, b] of boxes.entries()) {
      assert.ok(b.w > 20 && b.h > 20 && b.x >= margin * MM - 0.01 && b.y >= margin * MM - 0.01 && b.x + b.w <= W - margin * MM + 0.01 && b.y + b.h <= H - margin * MM + 0.01, `${l.id} ${orientation} ${JSON.stringify(b)}`);
      for (const c of boxes.slice(i + 1)) assert.ok(b.x + b.w <= c.x + 0.01 || c.x + c.w <= b.x + 0.01 || b.y + b.h <= c.y + 0.01 || c.y + c.h <= b.y + 0.01, `${l.id} overlaps`);
    }
  }
  assert.equal(layoutSize(layoutById("4-grid")), "2×2");
  for (const per of [1, 2, 3, 4]) for (const o of ["portrait", "landscape"]) assert.equal(layoutById(defaultLayout(per, o)).per, per);
});

test("a slide is fitted without stretching", () => {
  const pl = fit({ x: 10, y: 20, w: 300, h: 300 }, 960, 540);
  assert.ok(Math.abs(pl.w / pl.h - 16 / 9) < 1e-6);
  assert.ok(pl.x >= 10 && pl.y >= 20 && pl.x + pl.w <= 310.01 && pl.y + pl.h <= 320.01);
});

test("paper patterns are drawn at true size", () => {
  const W = 210 * MM, H = 297 * MM;
  const steps = (id, key) => { const at = [...new Set(paperShapes(id, W, H).filter((d) => d.t === "line" && (key === "y1" ? d.y1 === d.y2 : d.x1 === d.x2)).map((d) => d[key]))].sort((a, b) => a - b); return at.slice(1).map((v, i) => (v - at[i]) / MM); };
  assert.deepEqual(paperShapes("blank", W, H), []);
  for (const [id, mm] of [["squared", 5], ["narrow", 6], ["wide", 9]]) for (const s of steps(id, "y1")) assert.ok(Math.abs(s - mm) < 0.01, `${id} ${s}`);
  for (const s of steps("squared", "x1")) assert.ok(Math.abs(s - 5) < 0.01);
  const dots = paperShapes("dots", W, H);
  assert.ok(Math.abs(dots[0].step / MM - 5) < 0.01 && Math.abs((dots[1].y - dots[0].y) / MM - 5) < 0.01);
  assert.equal(PAPERS.length, 5);
});

test("saved settings that make no sense fall back to the defaults", () => {
  assert.deepEqual(cleanSettings(null), { ...DEFAULTS, masks: [] });
  const s = cleanSettings({ mode: "sepia", per: 9, layout: "toString", margin: "x", gap: 900, dpi: 1e9, paper: "dots", preserve: false });
  assert.equal(s.mode, DEFAULTS.mode);
  assert.equal(layoutById(s.layout).per, s.per);
  assert.ok(s.gap <= 20 && s.margin === DEFAULTS.margin && [150, 200, 300].includes(s.dpi));
  assert.equal(s.paper, "dots");
  assert.equal(s.preserve, false);
});

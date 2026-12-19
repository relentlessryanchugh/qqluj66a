// Sheet layouts with a gap and margin of one's own, paper patterns, lines and borders: node --test test/
import test from "node:test";
import assert from "node:assert/strict";
import { GAP_MM, MARGIN_MM, MM, PRINT_PRESETS, boxToSheet, cornerRadius, customPreset, marginPt, notePageDecor, placeOnSheet, resolveLayout, sheetDecor, slideNumberDecor, slotDecor } from "../site/js/layout.js";
import { PAPER_STYLES, SEPARATORS, paperShapes, sheetOver, sheetUnder } from "../site/js/sheet-styles.js";
import { packGray4 } from "../site/js/keep.js";

const base = { paper: "a4", margin: 5, gap: null, paperStyle: "blank", separator: "none", notesFillStyle: "ruled", showNotesHeader: true };
const every = [...PRINT_PRESETS, customPreset(8, 8, "horizontal", "landscape"), customPreset(1, 8, "horizontal", "portrait"), customPreset(8, 1, "vertical", "landscape")];
const close = (a, b, e = 0.02) => Math.abs(a - b) <= e;
const apart = (a, b) => a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01;

test("every layout keeps its slides and note spaces apart and inside the margins, at any margin and gap", () => {
  for (const paper of ["a4", "letter"]) for (const p of every) for (const [margin, gap] of [[5, null], [MARGIN_MM[0], GAP_MM[0]], [MARGIN_MM[1], GAP_MM[1]], [10, 5]]) {
    const g = resolveLayout({ ...base, paper, margin, gap }, p), [W, H] = g.sheet, m = marginPt(margin) - 0.01;
    assert.equal(g.preset.slideBoxes.length, p.slides);
    assert.equal(g.preset.noteZones.length, p.noteZones?.length ?? 0);
    const boxes = [...g.preset.slideBoxes, ...(g.preset.noteZones || [])].map((b) => boxToSheet(b, g));
    boxes.forEach((b, i) => {
      assert.ok(b.w > 3 && b.h > 3 && b.x >= m && b.y >= m && b.x + b.w <= W - m && b.y + b.h <= H - m, `${p.id} ${margin}/${gap} ${JSON.stringify(b)}`);
      for (const c of boxes.slice(i + 1)) assert.ok(apart(b, c), `${p.id} ${margin}/${gap} overlaps`);
    });
  }
});

test("a gap is as wide as asked, and automatic leaves a layout as designed", () => {
  const grid = PRINT_PRESETS.find((p) => p.id === "4s-portrait-2x2"), large = PRINT_PRESETS.find((p) => p.id === "3s-large-landscape");
  for (const [p, i, j, k] of [[grid, 0, 1, 2], [large, 1, 2, 1]]) {
    const g = resolveLayout({ ...base, gap: 8 }, p), b = (n) => boxToSheet(g.preset.slideBoxes[n], g);
    assert.ok(close(b(j).x - b(i).x - b(i).w, 8 * MM), p.id);
    assert.ok(close(b(0).y - b(k).y - b(k).h, 8 * MM), p.id);
    assert.equal(resolveLayout(base, p).preset, p);
  }
});

test("one large and two small: the large one is on top and bigger", () => {
  for (const p of PRINT_PRESETS.filter((x) => x.name === "1 Large + 2 Small")) {
    const [a, b, c] = p.slideBoxes;
    assert.ok(a.h > b.h * 1.5 && a.w > b.w * 1.9 && a.y < b.y && b.y === c.y && b.x < c.x);
  }
  assert.equal(new Set(PRINT_PRESETS.map((p) => p.id)).size, PRINT_PRESETS.length);
});

test("margins: at least 3 mm, at most 25", () => {
  assert.equal(marginPt(0.5), 3 * MM);
  assert.equal(marginPt(40), 25 * MM);
  assert.equal(marginPt(12), 12 * MM);
});

test("paper patterns are true to scale and stay on the sheet", () => {
  for (const { id, mm } of PAPER_STYLES) {
    const shapes = paperShapes(id, 595, 842), rows = shapes.filter((d) => d.y1 === d.y2);
    if (id === "blank") { assert.equal(shapes.length, 0); continue; }
    assert.ok(close(rows[0].y1 - rows[1].y1, mm * MM, 1e-6) && close(842 - rows[0].y1, mm * MM, 1e-6), id);
    assert.ok(shapes.every((d) => d.x1 >= 0 && d.x2 <= 595 && d.y1 >= 0 && d.y2 <= 842));
    if (id === "dots") assert.ok(close(rows[0].dash[1], 5 * MM, 1e-6));
    if (id === "squared") assert.ok(shapes.some((d) => d.x1 === d.x2));
  }
});

test("ruled note space covers the paper pattern, blank note space lets it through", () => {
  const p = PRINT_PRESETS.find((x) => x.hasNotes), zone = (s) => sheetUnder(resolveLayout({ ...base, ...s }, p)).find((d) => d.zone);
  assert.equal(zone({ paperStyle: "squared" }).bg, 1);
  assert.equal(zone({ paperStyle: "squared", notesFillStyle: "blank" }).bg, undefined);
  assert.equal(zone({}).bg, undefined);
  const pl = { x: 0, y: 0, width: 200, height: 100 };
  assert.equal(notePageDecor(pl, resolveLayout({ ...base, paperStyle: "dots" }, p))[0].bg, 1);
  const under = sheetUnder(resolveLayout({ ...base, paperStyle: "wide" }, p));
  assert.ok(under.findIndex((d) => d.zone) > 5, "the paper comes first");
});

test("lines go in the gaps, borders around the slides, cut lines stay dashed", () => {
  const p = PRINT_PRESETS.find((x) => x.id === "4s-portrait-2x2"), over = (s) => sheetOver(resolveLayout({ ...base, ...s }, p));
  assert.deepEqual(SEPARATORS.map((s) => s.id), ["none", "lines", "sharp", "rounded"]);
  assert.equal(over({}).length, 0);
  assert.ok(over({ cutLines: true }).every((d) => d.dash));
  const solid = over({ cutLines: true, separator: "lines", gap: 6 });
  assert.ok(solid.length === p.cuts.length && solid.every((d) => !d.dash));
  const g = resolveLayout({ ...base, separator: "lines", gap: 6 }, p);
  for (const d of solid) for (let k = 0; k < 4; k++) {
    const { box: b } = placeOnSheet(k, 16, 9, g), [x0, x1] = [d.x1, d.x2], y = d.y1;
    assert.ok(x1 <= b.x || x0 >= b.x + b.w || y <= b.y || d.y2 >= b.y + b.h || (x0 === x1 && (x0 <= b.x || x0 >= b.x + b.w)) || (y === d.y2 && (y <= b.y || y >= b.y + b.h)));
  }
  const pl = { x: 0, y: 0, width: 300, height: 170 }, round = resolveLayout({ ...base, separator: "rounded" }, p), sharp = resolveLayout({ ...base, separator: "sharp" }, p);
  assert.ok(slotDecor(pl, round)[0].r > 3 && cornerRadius(pl, round) === slotDecor(pl, round)[0].r);
  assert.equal(slotDecor(pl, sharp)[0].r, 0);
  assert.equal(slotDecor(pl, resolveLayout(base, p)).length, 0);
  assert.ok(sheetDecor(round).every((d) => !d.dash || d.fill), "cut lines are no longer part of the note spaces");
});

test("slide numbers: plain, badge and #12", () => {
  const pl = { x: 0, y: 0, width: 300, height: 170 }, text = (style) => slideNumberDecor(pl, 12, { style }).find((d) => d.t === "text").text;
  assert.deepEqual(["plain", "pill", "hash"].map(text), ["12", "12", "#12"]);
  assert.equal(slideNumberDecor(pl, 12, { style: "plain" }).length, 1);
  assert.ok(slideNumberDecor(pl, 12, { style: "hash" })[0].w > slideNumberDecor(pl, 12, { style: "pill" })[0].w);
});

test("4-bit grey keeps both pixels of a byte, and refuses a page with colour", () => {
  const px = new Uint8ClampedArray([0, 255, 120, 255, 255, 136].flatMap((v) => [v, v, v, 255]));
  assert.deepEqual([...packGray4(px, 3, 2)], [0x0f, 0x70, 0xff, 0x80]);
  px.set([200, 40, 40], 0);
  assert.equal(packGray4(px, 3, 2), null);
});

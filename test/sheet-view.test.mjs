// The sheet view: which slides are on which sheet, and what is drawn there: node --test test/
import test from "node:test";
import assert from "node:assert/strict";
import { PRINT_PRESETS } from "../site/js/layout.js";
import { sheetNumberDecor } from "../site/js/sheet-styles.js";
import { composeSheet, sheetOf } from "../site/js/sheet-view.js";

const s = { presetId: "4s-across-grid", paper: "a4", margin: 5, gap: null, paperStyle: "blank", separator: "none", notesFillStyle: "ruled", showNotesHeader: true, slideNumbers: true, slideNumStart: 5, slideNumPos: "br", slideNumStyle: "hash", pageNumbers: true, pageNumberStyle: "of", dpi: 200 };
const page = (n, extra = {}) => ({ key: `a:${n}`, size: [960, 540], include: true, ...extra });
const deck = (n, at = {}) => Array.from({ length: n }, (_, i) => page(i, at[i]));
const texts = (shapes) => shapes.filter((d) => d.t === "text").map((d) => d.text);

test("slides fill the sheets in order, the last one with what is left", () => {
  const pages = deck(10), keys = (n) => composeSheet(pages, s, n).slots.map((q) => q.page.key);
  assert.deepEqual(keys(0), ["a:0", "a:1", "a:2", "a:3"]);
  assert.deepEqual(keys(2), ["a:8", "a:9"]);
  assert.equal(composeSheet(pages, s, 0).sheets, 3);
});

test("slide numbers go on from sheet to sheet and skip note pages", () => {
  const pages = deck(8, { 1: { blank: true } }), nums = (n) => composeSheet(pages, s, n).slots.map((q) => texts(q.over).join());
  assert.deepEqual(nums(0), ["#5", "", "#6", "#7"]);
  assert.deepEqual(nums(1), ["#8", "#9", "#10", "#11"]);
});

test("the sheet of a page: pages that do not print are skipped", () => {
  const pages = deck(10, { 0: { include: false }, 9: { include: false } });
  assert.equal(sheetOf(pages, 0, 4), 0);
  assert.equal(sheetOf(pages, 4, 4), 0);
  assert.equal(sheetOf(pages, 5, 4), 1);
  assert.equal(sheetOf(pages, 9, 4), 1, "past the last one: the last sheet");
  assert.equal(sheetOf(deck(3, { 0: { include: false }, 1: { include: false }, 2: { include: false } }), 1, 4), 0);
});

test("every slide of every layout is drawn inside the sheet", () => {
  for (const p of PRINT_PRESETS) {
    const { W, H, slots } = composeSheet(deck(p.slides), { ...s, presetId: p.id }, 0);
    assert.equal(slots.length, p.slides);
    for (const { pl } of slots) assert.ok(pl.x >= 0 && pl.y >= 0 && pl.x + pl.width <= W && pl.y + pl.height <= H, p.id);
  }
});

test("the sheet number is centred in the bottom margin, on white where the paper has lines", () => {
  for (const marginMm of [3, 8, 25]) {
    const g = { sheet: [595, 842], marginMm, paperStyle: "blank" }, [t] = sheetNumberDecor(g, { pageNumberStyle: "of" }, 1, 12);
    assert.equal(t.text, "2 / 12");
    assert.ok(t.y > 0 && t.y + t.size * 0.718 < (marginMm * 72) / 25.4 && t.x > 270 && t.x < 297.5);
    assert.equal(sheetNumberDecor({ ...g, paperStyle: "wide" }, { pageNumberStyle: "plain" }, 1, 12)[0].bg, 1);
  }
  assert.deepEqual(texts(composeSheet(deck(5), { ...s, pageNumberStyle: "plain" }, 1).over), ["2"]);
});

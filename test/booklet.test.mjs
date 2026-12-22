// Booklet printing: printed on both sides, stacked and folded, the pages must read in order.
import test from "node:test";
import assert from "node:assert/strict";
import { firstPage, moved, paperSheets, printSides, printedSides, sideWith } from "../site/js/booklet.js";
import { PRINT_PRESETS, chosenPreset, paperSavings, presetsFor, resolveLayout, twinPreset } from "../site/js/layout.js";
import { sanitizeSettings } from "../site/js/settings.js";
import { composeSheet, sidesOf } from "../site/js/sheet-view.js";

const both = { booklet: "both", paper: [842, 595] }, one = { ...both, booklet: "one" };
const s = sanitizeSettings({ booklet: true, presetId: "2s-stacked-center", slideNumbers: true, pageNumbers: true });
const deck = (n, at = {}) => Array.from({ length: n }, (_, i) => ({ key: `a:${i}`, size: [960, 540], include: true, ...at[i] }));

/**
 * Fold a printed booklet as paper does and turn its leaves: what is on each page from the front cover to the back.
 * A sheet is turned over on its short edge, so the right half of the front has the left half of the back behind it.
 */
function fold(sides) {
  const sheets = [];
  for (const { sheet, back, halves } of sides) (sheets[sheet] ??= {})[back ? "back" : "front"] = halves.map((h) => h.page);
  const leaves = [];
  // the outer sheet comes first: its right half is the first leaf, and its left half the last
  sheets.forEach(({ front: [fl, fr], back: [bl, br] = [null, null] }, i) => {
    leaves[i] = [fr, bl];
    leaves[2 * sheets.length - 1 - i] = [br, fl];
  });
  return leaves.flat();
}

test("a folded booklet of any size reads from the first page to the last, blank pages at the end", () => {
  for (let n = 1; n <= 120; n++) for (const g of [both, one]) {
    const read = fold(printSides(n, g));
    assert.equal(read.length, 4 * Math.ceil(n / 4));
    assert.deepEqual(read, Array.from(read, (_, i) => (i < n ? i : null)), `${n} pages`);
  }
});

test("both sides at once: front and back of each sheet in turn; one side at a time: all fronts, then all backs", () => {
  const order = (n, g) => printSides(n, g).map((x) => `${x.sheet}${x.back ? "b" : "f"}`).join(" ");
  assert.equal(order(12, both), "0f 0b 1f 1b 2f 2b");
  assert.equal(order(12, one), "0f 1f 2f 0b 1b 2b");
  assert.deepEqual(printSides(8, both)[0].halves, [{ page: 7, x: 0 }, { page: 0, x: 421 }]);
  assert.equal(order(1, both), "0f", "the back of a single page is not printed");
  assert.deepEqual(printSides(0, both), []);
  for (let n = 0; n < 40; n++) {
    assert.equal(printSides(n, both).length, printedSides(n, true));
    assert.equal(new Set(printSides(n, both).map((x) => x.sheet)).size, paperSheets(n, true));
  }
});

test("without a booklet every page is a sheet of its own", () => {
  assert.deepEqual(printSides(2, { booklet: false, paper: [595, 842] }), [0, 1].map((page) => ({ sheet: page, back: false, halves: [{ page, x: 0 }] })));
  const g = resolveLayout({ ...s, booklet: false });
  assert.deepEqual([g.booklet, g.sheet], [false, g.paper]);
});

test("a booklet page is half a landscape sheet, always upright", () => {
  for (const paper of ["a4", "letter"]) for (const p of [...PRINT_PRESETS.map((x) => x.id), "custom"]) {
    const x = { ...s, paper, presetId: p, orientation: "landscape", rows: 2, cols: 2 }, g = resolveLayout(x);
    assert.ok(g.paper[0] > g.paper[1] && g.sheet[0] * 2 === g.paper[0] && g.sheet[1] === g.paper[1]);
    assert.equal(g.preset.orientation, "portrait", p);
    assert.equal(g.per, chosenPreset({ ...x, booklet: false }).slides, "the same number of slides");
  }
  for (const filter of ["all", "1", "2", "3", "4", "5", "6", "7", "8", "9"]) {
    const list = presetsFor(filter, true);
    assert.ok(list.length && list.every((p) => p.orientation === "portrait"), filter);
  }
  assert.equal(twinPreset(PRINT_PRESETS.find((p) => p.id === "2s-side-by-side"), "portrait").id, "2s-stacked-center");
});

test("the sheet view: slides land in their own half, numbered in reading order", () => {
  const pages = deck(13), g = resolveLayout(s), W = g.paper[0], sides = sidesOf(pages, g); // 7 booklet pages on 2 sheets
  assert.equal(sides.length, 4);
  const seen = [];
  sides.forEach((side, n) => {
    const { slots, sheets, over } = composeSheet(pages, s, n);
    assert.equal(sheets, 4);
    for (const { page, pl, over: o } of slots) {
      const i = Number(page.key.slice(2)), half = side.halves.find((h) => h.page === Math.floor(i / 2));
      assert.ok(pl.x >= half.x && pl.x + pl.width <= half.x + W / 2, `slide ${i}`);
      assert.equal(o.find((d) => d.num).text, String(i + 1));
      assert.ok(o.every((d) => d.x >= half.x && d.x <= half.x + W / 2));
      seen.push(i);
    }
    assert.deepEqual(over.filter((d) => d.t === "text").map((d) => d.text), side.halves.filter((h) => h.page !== null).map((h) => `${h.page + 1} / 7`));
  });
  assert.deepEqual(seen.sort((a, b) => a - b), pages.map((_, i) => i));
  assert.deepEqual(sides.map(firstPage), [0, 1, 2, 3], "going through the sheets meets a new slide on each side");
  assert.deepEqual(sides.map((x) => sideWith(sides, firstPage(x))), [0, 1, 2, 3]);
});

test("shapes move with their half", () => {
  assert.deepEqual(moved({ t: "line", x1: 1, y1: 2, x2: 3, y2: 4 }, 10), { t: "line", x1: 11, y1: 2, x2: 13, y2: 4 });
  assert.equal(moved({ t: "text", x: 1, y: 2 }, 10).x, 11);
});

test("savings count sheets of paper, and money by printed side", () => {
  assert.deepEqual(paperSavings(64, 2, 2, 64, true), { sheetsNeeded: 8, sheetsSaved: 56, percentSaved: 88, printsSaved: 48, moneySaved: 96 });
  assert.deepEqual(paperSavings(64, 8, 2), { sheetsNeeded: 8, sheetsSaved: 56, percentSaved: 88, printsSaved: 56, moneySaved: 112 });
  assert.equal(paperSavings(4, 1, 2, 4, true).printsSaved, 2);
});

test("saved settings: off for everyone who never chose it, and only known values", () => {
  assert.deepEqual([sanitizeSettings({}).booklet, sanitizeSettings({}).bookletPrint], [false, "both"]);
  assert.deepEqual([sanitizeSettings({ booklet: "yes", bookletPrint: "x" }).booklet, sanitizeSettings({ bookletPrint: "x" }).bookletPrint], [false, "both"]);
  const on = sanitizeSettings({ booklet: true, bookletPrint: "one", presetId: "2s-side-by-side" });
  assert.deepEqual([on.booklet, on.bookletPrint, on.presetId], [true, "one", "2s-side-by-side"], "the landscape layout is still there when the booklet is switched off");
});

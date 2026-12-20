// The order of files and pages, blank slides and note pages, and where the ink close-up looks.
import test from "node:test";
import assert from "node:assert/strict";
import { orderPages, sizeNote } from "../site/js/file-order.js";
import { addedText, blankPages, blankShapes } from "../site/js/blank-pages.js";
import { composeSheet } from "../site/js/sheet-view.js";
import { sanitizeSettings } from "../site/js/settings.js";
import { busiest } from "../site/js/ink-ui.js";

const A = { id: 1 }, B = { id: 2 }, C = { id: 3 };
const page = (source, index) => ({ source, index, key: `${source.id}:${index}`, size: [960, 540], include: true });
const keys = (pages) => pages.map((p) => p.key).join(" ");
const settings = (s) => sanitizeSettings({ presetId: "4s-portrait-2x2", ...s });

test("pages follow the order of their files and keep their own", () => {
  const pages = [page(A, 1), page(A, 0), page(B, 0), page(B, 1), page(C, 0)];
  assert.equal(keys(orderPages(pages, [B, A, C])), "2:0 2:1 1:1 1:0 3:0");
  assert.equal(keys(orderPages(pages, [A, B, C])), keys(pages));
  assert.equal(keys(orderPages([page(A, 0), page(B, 0), page(A, 1)], [B, A])), "2:0 1:0 1:1");
});

test("added pages stay after the slide they follow", () => {
  const { make } = blankPages({ settings });
  const note = make([960, 540], false), blank = make([960, 540], true), first = make([960, 540], true);
  assert.equal(keys(orderPages([first, page(A, 0), note, blank, page(B, 0)], [B, A])), `${first.key} 2:0 1:0 ${note.key} ${blank.key}`);
});

test("blank slides are numbered like slides and show the paper; note pages are not", () => {
  const { make } = blankPages({ settings }), note = make([960, 540], false), blank = make([960, 540], true);
  const s = settings({ slideNumbers: true, paperStyle: "squared", separator: "sharp" });
  const pages = [page(A, 0), blank, note, page(A, 1), blank, page(A, 2)];
  const numbers = (n) => composeSheet(pages, s, n).slots.map((x) => x.over.find((d) => d.t === "text")?.text ?? "");
  assert.deepEqual([numbers(0), numbers(1)], [["1", "2", "", "3"], ["4", "5"]]);
  const over = composeSheet(pages, s, 0).slots[1].over;
  assert.ok(over.some((d) => d.frame) && !over.some((d) => d.fill), "a border, and no lines of its own");
  const { shapes, W, H } = blankShapes(blank, s);
  const inside = shapes.filter((d) => d.fill && d.x1 === d.x2 && d.x1 > 0 && d.x1 < W);
  assert.ok(inside.length > 10 && H > 0, "the squares of the paper");
  assert.equal(blankShapes(blank, settings({})).shapes.length, 0, "nothing at all on plain paper");
  assert.ok(blankShapes(note, settings({ notesFillStyle: "ruled" })).shapes.some((d) => d.fill), "a note page has lines");
});

test("what was added, in words", () => {
  const { make } = blankPages({ settings }), n = () => make([1, 1], false), b = () => make([1, 1], true);
  assert.equal(addedText([page(A, 0)]), "");
  assert.equal(addedText([n(), page(A, 0), b(), b()]), " + 1 note page + 2 blank slides");
});

test("a warning only above 200 MB in all", () => {
  assert.equal(sizeNote(200 * 1048576), "");
  assert.match(sizeNote(312.4 * 1048576), /^312 MB .*phone/);
});

test("drawings are stale once after a change", () => {
  let s = settings({});
  const pages = blankPages({ settings: () => s });
  assert.deepEqual([pages.stale(), pages.stale()], [true, false]);
  s = { ...s, paperStyle: "dots" };
  assert.deepEqual([pages.stale(), pages.stale()], [true, false]);
});

test("the close-up finds the writing and leaves kept pictures out", () => {
  const W = 600, H = 338, data = new Uint8ClampedArray(W * H * 4).fill(255);
  const lines = (x0, y0, w, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if ((x >> 2) % 2) data.fill(0, (y * W + x) * 4, (y * W + x) * 4 + 3); };
  lines(400, 200, 100, 60); // writing
  lines(20, 20, 200, 120); // a busy picture
  const has = (b, x, y) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  const img = { width: W, height: H, data };
  assert.ok(!has(busiest(img), 450, 230));
  const b = busiest(img, [{ x: 0, y: 0, w: 0.5, h: 0.5 }]);
  assert.ok(has(b, 440, 230), JSON.stringify(b));
  assert.ok(b.x + b.w <= W && b.y + b.h <= H);
  const tiny = busiest({ width: 3, height: 2, data: new Uint8ClampedArray(24) });
  assert.ok(tiny.w >= 1 && tiny.h >= 1 && tiny.x >= 0 && tiny.y >= 0);
});

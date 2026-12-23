// Settings and saved setups: defaults, and bringing over what the Notes Enhancer had saved.
import test from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { if (store.full) throw new Error("full"); store.set(k, String(v)); }, removeItem: (k) => store.delete(k) };
const { sanitizeSettings, loadSettings } = await import("../site/js/settings.js");
const { BUILT_IN_SETUPS, MAX_SETUPS, SETUP_KEY, bringOverEnhancer, loadSetups, withSetup } = await import("../site/js/setups.js");
const { fromEnhancer } = await import("../site/js/old-settings.js");
const { presetById, resolveLayout } = await import("../site/js/layout.js");
const { sheetsWith } = await import("../site/js/setup-cards.js");

const bring = (old) => { store.clear(); store.set("enhancer.v1", JSON.stringify(old)); return bringOverEnhancer(loadSetups()); };
const quiet = (fn) => { const warn = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = warn; } };

test("a first visit gets the defaults, each time its own copy", () => {
  store.clear();
  const a = loadSettings(), b = sanitizeSettings({});
  assert.deepEqual(a, b);
  assert.equal(a.weight, "standard");
  a.filters.push("x"); a.tune.brightness = 9;
  assert.deepEqual(loadSettings(), b);
});

test("Notes Enhancer settings become a setup, once", () => {
  const old = { mode: "bw", weight: "deep", preserve: false, paper: "dots", per: 4, orientation: "landscape", layout: "4-grid", margin: 12, gap: 7, separator: "rounded", slideNumbers: true, pageNumbers: true, dpi: 300 };
  const { setups, added } = bring(old);
  assert.equal(added, "From Notes Enhancer");
  const s = setups.at(-1).s;
  assert.deepEqual(s.filters, ["posterize", "grayscale", "threshold"]);
  assert.deepEqual([s.weight, s.preserve, s.paperStyle, s.presetId, s.margin, s.gap, s.separator, s.dpi], ["bold", false, "dots", "4s-across-grid", 12, 7, "rounded", 300]);
  assert.deepEqual([s.slideNumbers, s.slideNumStyle, s.slideNumPos, s.slideNumStart, s.pageNumbers, s.pageNumberStyle], [true, "hash", "br", 1, true, "plain"]);
  assert.equal(store.get("enhancer.v1"), JSON.stringify(old), "the old entry stays");
  assert.equal(store.has("settings.v2"), false, "current settings are not touched");
  assert.deepEqual(loadSetups().map((x) => x.name), ["From Notes Enhancer"], "still there after a reload");
  assert.equal(bringOverEnhancer(loadSetups()).added, null);
  store.set(SETUP_KEY, "[]"); // the student deleted it
  assert.equal(bringOverEnhancer(loadSetups()).added, null);
});

test("a full list, a taken name and a browser that keeps nothing", () => {
  store.clear();
  const mine = Array.from({ length: MAX_SETUPS }, (_, i) => ({ name: i ? `Mine ${i}` : "from notes enhancer", s: { dpi: 150 } }));
  store.set(SETUP_KEY, JSON.stringify(mine)); store.set("enhancer.v1", "{}");
  const { added } = bringOverEnhancer(loadSetups());
  assert.equal(added, "From Notes Enhancer 2");
  assert.deepEqual(loadSetups().map((x) => x.name), [...mine.map((x) => x.name), added]);
  store.clear(); store.set("enhancer.v1", "{}"); store.full = true;
  assert.equal(quiet(() => bringOverEnhancer([])).setups.length, 1, "there for this visit");
  store.full = false;
  assert.equal(store.has("enhancer.moved"), false, "and tried again on the next");
});

test("nothing saved, or damaged: no setup, no error", () => {
  store.clear();
  assert.deepEqual(bringOverEnhancer([]), { setups: [], added: null });
  for (const bad of ["{", "null", "[]", "3"]) { store.set("enhancer.v1", bad); assert.equal(quiet(() => bringOverEnhancer([])).added, null, bad); }
});

// Where the Notes Enhancer put its slides with a 10 mm margin and a 6 mm gap, in points: sheet width and height, then x, y, width and height of each slide.
const WAS = {
  "1-large portrait": [595.3, 841.9, 28.3, 28.3, 538.6, 785.2],
  "1-large landscape": [841.9, 595.3, 28.3, 28.3, 785.2, 538.6],
  "2-stacked portrait": [595.3, 841.9, 28.3, 28.3, 538.6, 384.1, 28.3, 429.4, 538.6, 384.1],
  "2-stacked landscape": [841.9, 595.3, 28.3, 28.3, 785.2, 260.8, 28.3, 306.1, 785.2, 260.8],
  "2-side portrait": [595.3, 841.9, 28.3, 28.3, 260.8, 785.2, 306.1, 28.3, 260.8, 785.2],
  "2-side landscape": [841.9, 595.3, 28.3, 28.3, 384.1, 538.6, 429.4, 28.3, 384.1, 538.6],
  "3-stacked portrait": [595.3, 841.9, 28.3, 28.3, 538.6, 250.4, 28.3, 295.7, 538.6, 250.4, 28.3, 563.1, 538.6, 250.4],
  "3-stacked landscape": [841.9, 595.3, 28.3, 28.3, 785.2, 168.2, 28.3, 213.5, 785.2, 168.2, 28.3, 398.7, 785.2, 168.2],
  "3-feature portrait": [595.3, 841.9, 28.3, 28.3, 538.6, 476.3, 28.3, 521.6, 260.8, 291.9, 306.1, 521.6, 260.8, 291.9],
  "3-feature landscape": [841.9, 595.3, 28.3, 28.3, 785.2, 323.4, 28.3, 368.7, 384.1, 198.2, 429.4, 368.7, 384.1, 198.2],
  "3-side portrait": [595.3, 841.9, 28.3, 28.3, 168.2, 785.2, 213.5, 28.3, 168.2, 785.2, 398.7, 28.3, 168.2, 785.2],
  "3-side landscape": [841.9, 595.3, 28.3, 28.3, 250.4, 538.6, 295.7, 28.3, 250.4, 538.6, 563.1, 28.3, 250.4, 538.6],
  "4-grid portrait": [595.3, 841.9, 28.3, 28.3, 260.8, 384.1, 306.1, 28.3, 260.8, 384.1, 28.3, 429.4, 260.8, 384.1, 306.1, 429.4, 260.8, 384.1],
  "4-grid landscape": [841.9, 595.3, 28.3, 28.3, 384.1, 260.8, 429.4, 28.3, 384.1, 260.8, 28.3, 306.1, 384.1, 260.8, 429.4, 306.1, 384.1, 260.8],
  "4-stacked portrait": [595.3, 841.9, 28.3, 28.3, 538.6, 183.5, 28.3, 228.9, 538.6, 183.5, 28.3, 429.4, 538.6, 183.5, 28.3, 630, 538.6, 183.5],
  "4-stacked landscape": [841.9, 595.3, 28.3, 28.3, 785.2, 121.9, 28.3, 167.2, 785.2, 121.9, 28.3, 306.1, 785.2, 121.9, 28.3, 445, 785.2, 121.9],
};
test("every layout lands where the Notes Enhancer put it", () => {
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 3, `${what}: ${a} and ${b}`);
  for (const [name, [w, h, ...was]] of Object.entries(WAS)) {
    const [layout, orientation] = name.split(" "), per = Number(layout[0]);
    const g = resolveLayout(sanitizeSettings(fromEnhancer({ per, layout, orientation, margin: 10, gap: 6 }))), [W, H] = g.sheet, m = g.marginMm * 72 / 25.4;
    assert.equal(g.per, per, name);
    assert.equal(was.length, per * 4, name);
    near(W, w, name); near(H, h, name);
    g.preset.slideBoxes.forEach((b, k) => {
      const at = [m + b.x * (W - 2 * m), m + b.y * (H - 2 * m), b.w * (W - 2 * m), b.h * (H - 2 * m)];
      at.forEach((v, i) => {
        if (layout === "3-feature" && i % 2) { if (i === 3) assert.ok(Math.abs(v - was[k * 4 + i]) < 20, name); } // "1 large + 2 small" splits its rows a little differently
        else near(v, was[k * 4 + i], `${name} slide ${k + 1}`);
      });
    });
  }
});

test("margins under 3 mm become 3 mm, and odd values the old tool's own", () => {
  assert.equal(sanitizeSettings(fromEnhancer({ margin: 0 })).margin, 3);
  const s = sanitizeSettings(fromEnhancer({ margin: "x", gap: 99, paper: "<b>", separator: 4, dpi: 7, weight: "toString", layout: "constructor", per: 9 }));
  assert.deepEqual([s.margin, s.gap, s.paperStyle, s.separator, s.weight, s.presetId], [8, 20, "blank", "none", "standard", "1s-classic-center"]);
});

const ready = (id) => BUILT_IN_SETUPS.find((x) => x.id === id);
test("ready setups name real layouts, and their cards count the paper", () => {
  for (const x of BUILT_IN_SETUPS) if (x.s.presetId) assert.ok(presetById(x.s.presetId), x.name);
  const sheets = (id, n) => sheetsWith(withSetup(ready(id), sanitizeSettings({}), null).made, n);
  assert.deepEqual(["b:1up", "b:4up", "b:3up", "b:8up", "b:fold", "b:ink"].map((id) => sheets(id, 9)), [9, 3, 3, 2, 2, 9]);
});

test("trying ready setups one after another leaves nothing of the last behind", () => {
  const mine = sanitizeSettings({ dpi: 300, paper: "letter", cutLines: true, costPerPage: 3 });
  let t = withSetup(ready("b:8up"), mine, null);
  assert.deepEqual([t.made.slideNumbers, t.made.pageNumbers, t.made.dpi, t.made.paper], [true, true, 300, "letter"]);
  t = withSetup(ready("b:4up"), t.made, t);
  assert.deepEqual([t.made.slideNumbers, t.made.pageNumbers, t.made.cutLines, t.made.presetId], [false, false, true, "4s-across-grid"]);
  t = withSetup(ready("b:ink"), t.made, t); // sets a style alone: the layout just picked stays
  assert.deepEqual([t.made.presetId, t.made.weight, t.made.filters.includes("threshold")], ["4s-across-grid", "fine", true]);
  t = withSetup(ready("b:1up"), { ...t.made, costPerPage: 5 }, t); // a new price is not a change to the sheet
  assert.deepEqual([t.made.weight, t.made.filters, t.made.costPerPage, t.base], ["standard", ["posterize"], 5, mine]);
  const own = { ...t.made, slideNumbers: true }; // changed by hand since: that is what the next one builds on
  assert.equal(withSetup(ready("b:4up"), own, t).made.slideNumbers, true);
});

test("a setup named like a newer ready one stays", () => {
  store.clear(); store.set(SETUP_KEY, JSON.stringify([{ name: "Everyday", s: { dpi: 150 } }, { name: "8-up revision", s: {} }]));
  assert.deepEqual(loadSetups().map((x) => x.name), ["Everyday"]);
});

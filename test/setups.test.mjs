// Settings and saved setups: defaults, and bringing over what the Notes Enhancer had saved.
import test from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { if (store.full) throw new Error("full"); store.set(k, String(v)); }, removeItem: (k) => store.delete(k) };
const { sanitizeSettings, loadSettings } = await import("../site/js/settings.js");
const { MAX_SETUPS, SETUP_KEY, bringOverEnhancer, loadSetups } = await import("../site/js/setups.js");
const { fromEnhancer } = await import("../site/js/old-settings.js");
const { resolveLayout } = await import("../site/js/layout.js");
const { slideBoxes, cleanSettings, LAYOUTS } = await import("../site/js/enhance/sheets.js");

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

test("every layout lands where the Notes Enhancer put it", () => {
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 3, `${what}: ${a} and ${b}`); // points; "1 large + 2 small" splits its rows a little differently
  for (const { id, per } of LAYOUTS) for (const orientation of ["portrait", "landscape"]) {
    const old = cleanSettings({ per, layout: id, orientation, margin: 10, gap: 6 }), was = slideBoxes(old);
    const g = resolveLayout(sanitizeSettings(fromEnhancer(old))), [W, H] = g.sheet, m = g.marginMm * 72 / 25.4;
    assert.equal(g.per, per, id);
    near(W, was.W, id); near(H, was.H, id);
    g.preset.slideBoxes.forEach((b, k) => {
      const o = was.boxes[k], name = `${id} ${orientation} slide ${k + 1}`, at = { x: m + b.x * (W - 2 * m), y: m + b.y * (H - 2 * m), w: b.w * (W - 2 * m), h: b.h * (H - 2 * m) };
      if (id === "3-feature") { near(at.x, o.x, name); near(at.w, o.w, name); assert.ok(Math.abs(at.h - o.h) < 20, name); } else for (const side of ["x", "y", "w", "h"]) near(at[side], o[side], `${name} ${side}`);
    });
  }
});

test("margins under 3 mm become 3 mm, and odd values the old tool's own", () => {
  assert.equal(sanitizeSettings(fromEnhancer({ margin: 0 })).margin, 3);
  const s = sanitizeSettings(fromEnhancer({ margin: "x", gap: 99, paper: "<b>", separator: 4, dpi: 7, weight: "toString", layout: "constructor", per: 9 }));
  assert.deepEqual([s.margin, s.gap, s.paperStyle, s.separator, s.weight, s.presetId], [8, 20, "blank", "none", "standard", "1s-classic-center"]);
});

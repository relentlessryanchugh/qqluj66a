// Keep diagrams: each slide's choice, the reason shown for it, and the order slides are checked in. node --test test/
import test from "node:test";
import assert from "node:assert/strict";
import { applyChoice, isKept, keptFor, findKept, foundOn, takeTurns, whyKept } from "../site/js/preserve.js";

const photo = { x: 0.1, y: 0.2, w: 0.3, h: 0.4, type: "photo", confidence: 0.9, lineArt: false };
const some = { preserved: true, regions: [photo], reasons: ["1 photo"] };
const none = { preserved: false, regions: [], reasons: [] };

test("without a choice a slide follows the detector", () => {
  assert.equal(isKept(some), true);
  assert.equal(isKept(none), false);
  assert.equal(isKept(undefined), false);
  assert.deepEqual(applyChoice(some).regions, [photo]);
  assert.deepEqual(applyChoice(none).regions, []);
  assert.equal(applyChoice(null), null); // not checked: the filters look for themselves
});

test("switched off, nothing is kept, even when the slide could not be checked", () => {
  assert.equal(isKept(some, false), false);
  assert.deepEqual(applyChoice(some, false).regions, []);
  assert.deepEqual(applyChoice(null, false).regions, []);
});

test("switched on, what was found is kept, or the whole slide when nothing was", () => {
  assert.equal(isKept(none, true), true);
  assert.deepEqual(applyChoice(some, true).regions, [photo]);
  for (const found of [none, null]) {
    const [r, ...more] = applyChoice(found, true).regions;
    assert.equal(more.length, 0);
    assert.deepEqual([r.x, r.y, r.w, r.h], [0, 0, 1, 1]);
  }
});

test("the detector's own result is never changed by a choice", () => {
  const before = JSON.stringify(some);
  applyChoice(some, false); applyChoice(some, true);
  assert.equal(JSON.stringify(some), before);
});

test("every state has its own reason", () => {
  assert.match(whyKept(some), /Kept as on the slide: 1 photo/);
  assert.match(whyKept(some, false), /^Off/);
  assert.match(whyKept(none), /^No pictures/);
  assert.match(whyKept(none, true), /whole slide/);
  assert.match(whyKept(undefined), /^Checking/);
  assert.match(whyKept(null), /could not be checked/);
});

test("a slide switched off is not checked at all, and a note page never is", async () => {
  const slide = { source: { kind: "pdf" }, index: 0 };
  assert.deepEqual((await keptFor(slide, null, false)).regions, []);
  assert.equal(foundOn(slide), undefined);
  assert.equal(await findKept({ source: { kind: "blank" }, index: 0 }, null), null);
});

test("slides needed now go ahead of the ones checked in the background", async () => {
  const order = [], queue = takeTurns(), jobs = [];
  const job = (name, urgent) => new Promise((done) => { const j = { urgent, run: async () => { await null; order.push(name); done(); } }; jobs.push(j); queue(j); });
  const all = [job("first", false), job("later", false), job("raised", false), job("now", true)];
  jobs[2].urgent = true; // asked for while it waited
  await Promise.all(all);
  assert.deepEqual(order, ["first", "raised", "now", "later"]);
});

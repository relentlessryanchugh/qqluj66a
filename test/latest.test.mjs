// The page previews: calls to draw may come at any time, even while a page is still being drawn.
import test from "node:test";
import assert from "node:assert/strict";
import { latest } from "../site/js/tools/ui.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("two draws never overlap, and the last one asked for is the one that ends up drawn", async () => {
  let page = 0, busy = 0, shown = null;
  const ran = [], draw = latest(async (isNewest) => {
    const want = page;
    assert.equal(++busy, 1, "one at a time");
    ran.push(want);
    await wait(10);
    busy--;
    if (isNewest()) shown = want;
  });
  draw();
  await wait(2);
  for (page = 1; page < 6; page++) draw();
  page = 6;
  await draw();
  assert.equal(shown, 6);
  assert.deepEqual(ran, [0, 6], "the ones in between are skipped");
});

test("a draw that fails does not stop the next one", async (t) => {
  const said = t.mock.method(console, "error", () => {});
  let file = "closed";
  const seen = [], draw = latest(async () => { await wait(5); if (file === "closed") throw new Error("closed"); seen.push(file); });
  const first = draw();
  await wait(1);
  file = "closed";
  const second = draw();
  await first;
  assert.equal(said.mock.callCount(), 0, "nothing is said about a draw that is out of date");
  await second;
  assert.equal(said.mock.callCount(), 1);
  file = "new";
  await draw();
  assert.deepEqual(seen, ["new"]);
});

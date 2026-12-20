// Invert zones: a dark snippet on white paper, and an area of a dark slide.
import test from "node:test";
import assert from "node:assert/strict";
import { processPage } from "../site/js/filters.js";

const W = 600, H = 300;
/** A page with one background, a box of another colour, and lines of writing (3 px on, 5 px off) from x 60 to 360. */
function page(paper, ink, box) {
  const px = new Uint8ClampedArray(W * H * 4).fill(255);
  const put = (x, y, v) => { const i = (y * W + x) * 4; px[i] = px[i + 1] = px[i + 2] = v; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, box && x >= box[0] && x < box[2] && y >= box[1] && y < box[3] ? box[4] : paper);
  for (let line = 100; line < 220; line += 24) for (let y = line; y < line + 9; y++) for (let x = 60; x < 360; x++) if (x % 8 < 3) put(x, y, ink);
  return px;
}
const zone = (shape) => ({ regions: [{ shape, action: "invert", x: 8, y: 25, width: 60, height: 55 }] });
const dark = (px, x, y) => px[(y * W + x) * 4] < 100;

for (const shape of ["rectangle", "ellipse"]) test(`no writing is lost on a dark slide (${shape})`, () => {
  const px = page(17, 240);
  processPage(px, W, H, { filters: ["invert", "posterize"], finalTouch: zone(shape) });
  for (let line = 100; line < 220; line += 24) for (let y = line + 1; y < line + 8; y++) for (const x of [121, 201, 281]) assert.ok(dark(px, x, y), `writing at ${x}, ${y}`);
  assert.ok(!dark(px, 205, 118) && !dark(px, 500, 280), "paper is light");
});

test("a dark snippet on white paper still turns light, and the paper around it stays white", () => {
  const px = page(255, 240, [54, 94, 366, 212, 17]);
  processPage(px, W, H, { filters: [], finalTouch: zone("rectangle") });
  assert.ok(!dark(px, 205, 112) && dark(px, 201, 104), "light paper, dark writing");
  assert.equal(px[(85 * W + 200) * 4], 255, "white around it");
});

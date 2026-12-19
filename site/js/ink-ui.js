// The ink weight slider, and a close-up of the slide before and after, where the weight of the lines can be seen.
const $ = (sel) => document.querySelector(sel);
export const WEIGHTS = ["fine", "standard", "bold"];
const NAMES = { fine: "Fine", standard: "Standard", bold: "Bold" };
const ACROSS = 6; // the close-up is a sixth of the slide wide

/**
 * Where to look: the place with the most fine detail, so writing rather than paper. img: ImageData. skip: the regions
 * Keep diagrams leaves alone, as fractions of the page. Returns { x, y, w, h } in pixels.
 */
export function busiest(img, skip = []) {
  const { width: W, height: H, data } = img;
  const w = Math.max(1, Math.round(W / ACROSS)), h = Math.max(1, Math.min(H, Math.round(w * 9 / 16)));
  const cw = w / 2, ch = h / 2, cols = Math.max(2, Math.floor(W / cw)), rows = Math.max(2, Math.floor(H / ch)), count = new Uint32Array(cols * rows);
  const kept = (c, r) => { const x = (c + 0.5) * cw / W, y = (r + 0.5) * ch / H; return skip.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h); };
  const light = (i) => data[i] * 2 + data[i + 1] * 5 + data[i + 2];
  for (let y = 1; y < H; y += 3) for (let x = 0; x < W - 3; x += 2) {
    const i = (y * W + x) * 4;
    if (Math.abs(light(i) - light(i + 12)) > 640) count[Math.min(rows - 1, (y / ch) | 0) * cols + Math.min(cols - 1, (x / cw) | 0)]++; // a step of 80 of 255
  }
  let best = -1, at = [0, 0];
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const cells = [[c, r], [c + 1, r], [c, r + 1], [c + 1, r + 1]];
    const n = cells.reduce((sum, [a, b]) => sum + (kept(a, b) ? 0 : count[b * cols + a]), 0);
    if (n > best) { best = n; at = [c, r]; }
  }
  return { x: Math.min(W - w, Math.round(at[0] * cw)), y: Math.min(H - h, Math.round(at[1] * ch)), w, h };
}

/** set(weight): use this weight. Returns { sync(settings), before(key, img, kept) → after(img) }. */
export function inkControls(set) {
  const input = $("#ink-weight"), place = { key: null, x: 0, y: 0 };
  input.oninput = () => set(WEIGHTS[Number(input.value)] || "standard");
  const copy = (img, { x, y, w, h }) => { const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").putImageData(img, -x, -y, x, y, w, h); return c; };
  const show = (sel, c) => { const to = $(sel); to.width = c.width; to.height = c.height; to.getContext("2d").drawImage(c, 0, 0); };
  return {
    sync(s) {
      const on = s.filters.length > 0; // every style but Original colours
      input.value = WEIGHTS.indexOf(s.weight);
      input.disabled = !on;
      input.setAttribute("aria-valuetext", NAMES[s.weight]);
      $("#ink-out").textContent = on ? NAMES[s.weight] : "Not used by Original colours";
      $("#ink").classList.toggle("off", !on);
    },
    /** Take the close-up of a slide as it came, before its pixels are handed on. The result shows it next to the same place on the finished slide. */
    before(key, img, kept) {
      if (place.key !== key) { const b = busiest(img, kept); Object.assign(place, { key, x: b.x / img.width, y: b.y / img.height }); } // one place for each slide, so only the ink changes
      const w = Math.max(1, Math.round(img.width / ACROSS)), h = Math.max(1, Math.min(img.height, Math.round(w * 9 / 16)));
      const box = { x: Math.min(img.width - w, Math.round(place.x * img.width)), y: Math.min(img.height - h, Math.round(place.y * img.height)), w, h };
      const from = copy(img, box);
      return (after) => {
        show("#ink-before", from);
        show("#ink-after", copy(after, box));
        $("#ink-pair").hidden = false;
      };
    },
  };
}

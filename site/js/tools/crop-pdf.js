// Crop PDF: drag a crop box (same margins on every page) or auto-trim each page's empty border.
import { $, $$, actionPanel, baseName, checkAbort, closeSource, deliver, displaySize, displayToUser, escapeHtml, formatBytes, latest, libDoc, nextToolsHtml, openPdfs, radioValue, renderPage, rotationOf, setupIntake, showError, showFor, showWorkspace, visibleBox } from "./kit.js?v=f1d9b556db";

const MM = 2.83464567;
let src = null, cur = 0, drawn = ""; // drawn: which file, page and size is on the canvas
let m = { t: 0, r: 0, b: 0, l: 0 }; // manual margins in points, on the page as displayed
const autoCache = new Map(); // page index -> margins in points (before padding)
const panel = actionPanel();
const MIN = 36; // smallest crop side, points

async function load(list) {
  const { sources, errors } = await openPdfs(list.slice(0, 1));
  showError(errors.join(" · "));
  if (!sources.length) return;
  closeSource(src);
  src = sources[0];
  cur = 0; m = { t: 0, r: 0, b: 0, l: 0 }; autoCache.clear();
  $("#fname").textContent = `${src.name} · ${src.pageCount} pages`;
  showWorkspace();
  update();
}

const size = (i) => src.pageSizes[i];
const scale = () => parseFloat($("#canvas").style.width) / size(cur)[0];

/** Margins of the empty border around the content of page i (points, display orientation). */
async function detect(i) {
  if (autoCache.has(i)) return autoCache.get(i);
  const { canvas, ctx } = await renderPage(src, i, { width: 360 });
  const { width: w, height: h } = canvas, px = ctx.getImageData(0, 0, w, h).data;
  // background = the most common of the four corner colours
  const at = (x, y) => { const k = (y * w + x) * 4; return [px[k], px[k + 1], px[k + 2]]; };
  const corners = [at(1, 1), at(w - 2, 1), at(1, h - 2), at(w - 2, h - 2)];
  const close = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 36;
  const bg = corners.map((c) => [c, corners.filter((d) => close(c, d)).length]).sort((a, b) => b[1] - a[1])[0][0];
  const ink = (x, y) => { const k = (y * w + x) * 4; return Math.abs(px[k] - bg[0]) + Math.abs(px[k + 1] - bg[1]) + Math.abs(px[k + 2] - bg[2]) > 60; };
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink(x, y)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  canvas.width = canvas.height = 0;
  const [W, H] = size(i), sx = W / w, sy = H / h;
  const r = x1 < 0 ? null : { l: x0 * sx, r: (w - 1 - x1) * sx, t: y0 * sy, b: (h - 1 - y1) * sy };
  autoCache.set(i, r);
  return r;
}
/** Margins to apply to page i for the current mode. */
async function marginsFor(i) {
  const [W, H] = size(i);
  if (radioValue("mode") === "auto") {
    const d = await detect(i), pad = +$("#pad").value * MM;
    if (!d) return null;
    return { t: Math.max(0, d.t - pad), r: Math.max(0, d.r - pad), b: Math.max(0, d.b - pad), l: Math.max(0, d.l - pad) };
  }
  // manual margins are clamped per page, so a smaller page never gets a crop larger than itself
  const k = Math.min(1, (W - MIN) / Math.max(1, m.l + m.r), (H - MIN) / Math.max(1, m.t + m.b));
  return { t: m.t * k, r: m.r * k, b: m.b * k, l: m.l * k };
}
const applies = (i) => ({ all: true, odd: i % 2 === 0, even: i % 2 === 1, this: i === cur })[$("#apply").value];

const draw = latest(async (isNewest) => {
  const c = $("#canvas"), [w, h] = size(cur);
  const css = Math.min($(".stage2").clientWidth - 40, (window.innerHeight * 0.62) * (w / h)), want = `${src.id} ${cur} ${css}`;
  if (drawn !== want) {
    drawn = "";
    await renderPage(src, cur, { width: Math.round(css * devicePixelRatio), canvas: c });
    c.style.width = `${css}px`;
    c.style.height = `${css * h / w}px`;
    drawn = want;
    if (!isNewest()) return;
  }
  const box = $("#cropbox"), s = scale(), [W, H] = size(cur);
  const g = applies(cur) ? await marginsFor(cur) : { t: 0, r: 0, b: 0, l: 0 };
  if (!isNewest()) return;
  const mm = g || { t: 0, r: 0, b: 0, l: 0 };
  Object.assign(box.style, { left: `${mm.l * s}px`, top: `${mm.t * s}px`, width: `${(W - mm.l - mm.r) * s}px`, height: `${(H - mm.t - mm.b) * s}px` });
  box.style.pointerEvents = radioValue("mode") === "manual" && applies(cur) ? "" : "none";
  $$(".h", box).forEach((h) => { h.hidden = radioValue("mode") !== "manual"; });
  $("#dims").textContent = `${Math.round((W - mm.l - mm.r) / MM)} × ${Math.round((H - mm.t - mm.b) / MM)} mm${applies(cur) ? "" : " · not cropped"}`;
  $("#page-label").textContent = `Page ${cur + 1} of ${src.pageCount}`;
});

function syncInputs() { for (const k of "tblr") $(`#m-${k}`).value = +(m[k] / MM).toFixed(1); }
function update() { $("#pad-out").textContent = $("#pad").value; syncInputs(); if (src) draw(); }

// drag the box or a handle
let drag = null;
$("#cropbox").addEventListener("pointerdown", (e) => {
  if (radioValue("mode") !== "manual") return;
  e.preventDefault();
  drag = { h: e.target.dataset.h || "move", x: e.clientX, y: e.clientY, start: { ...m } };
  $("#cropbox").setPointerCapture(e.pointerId);
});
$("#cropbox").addEventListener("pointermove", (e) => {
  if (!drag) return;
  const s = scale(), [W, H] = size(cur), dx = (e.clientX - drag.x) / s, dy = (e.clientY - drag.y) / s, o = drag.start, n = { ...o };
  if (drag.h === "move") {
    const cw = W - o.l - o.r, ch = H - o.t - o.b;
    n.l = Math.min(Math.max(0, o.l + dx), W - cw); n.r = W - cw - n.l;
    n.t = Math.min(Math.max(0, o.t + dy), H - ch); n.b = H - ch - n.t;
  } else {
    if (drag.h.includes("w")) n.l = Math.min(Math.max(0, o.l + dx), W - o.r - MIN);
    if (drag.h.includes("e")) n.r = Math.min(Math.max(0, o.r - dx), W - o.l - MIN);
    if (drag.h.includes("n")) n.t = Math.min(Math.max(0, o.t + dy), H - o.b - MIN);
    if (drag.h.includes("s")) n.b = Math.min(Math.max(0, o.b - dy), H - o.t - MIN);
  }
  m = n;
  update();
});
const stop = () => { drag = null; };
$("#cropbox").addEventListener("pointerup", stop);
$("#cropbox").addEventListener("pointercancel", stop);

for (const k of "tblr") $(`#m-${k}`).addEventListener("change", (e) => {
  const [W, H] = size(cur), v = Math.max(0, +e.target.value || 0) * MM;
  const other = { t: m.b, b: m.t, l: m.r, r: m.l }[k], full = "tb".includes(k) ? H : W;
  m[k] = Math.min(v, full - other - MIN);
  update();
});
$("#reset-crop").onclick = () => { m = { t: 0, r: 0, b: 0, l: 0 }; update(); };
$$('input[name="mode"]').forEach((r) => r.addEventListener("change", () => { showFor(r.value); update(); }));
$("#pad").oninput = update;
$("#apply").onchange = update;
$("#prev").onclick = () => { if (cur > 0) { cur--; update(); } };
$("#next").onclick = () => { if (cur < src.pageCount - 1) { cur++; update(); } };
document.addEventListener("keydown", (e) => {
  if (!src || e.target.closest?.("input, select, textarea")) return;
  if (e.key === "ArrowLeft") $("#prev").click();
  if (e.key === "ArrowRight") $("#next").click();
});
addEventListener("resize", () => { if (src) draw(); });
$("#change").onclick = () => $("#file-input").click();
setupIntake({ zone: $(".dropzone"), input: $("#file-input"), accept: "pdf", onFiles: load, onReject: showError });

$("#run").onclick = () => panel.run(async (signal, set) => {
  const doc = await libDoc(src);
  const pages = doc.getPages();
  let n = 0;
  for (let i = 0; i < pages.length; i++) {
    checkAbort(signal);
    if (!applies(i)) continue;
    if (radioValue("mode") === "auto") set(i + 1, pages.length, `Finding content on page ${i + 1}`);
    const g = await marginsFor(i);
    if (!g || (g.t + g.r + g.b + g.l) < 0.5) continue;
    const page = pages[i], box = visibleBox(page), rot = rotationOf(page), [W, H] = displaySize(box, rot);
    // pdf.js sizes and pdf-lib boxes can differ by rounding: scale margins to this page's real size
    const kx = W / size(i)[0], ky = H / size(i)[1];
    const a = displayToUser(box, rot, g.l * kx, g.b * ky), b = displayToUser(box, rot, W - g.r * kx, H - g.t * ky);
    const r = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
    page.setMediaBox(r.x, r.y, r.w, r.h);
    page.setCropBox(r.x, r.y, r.w, r.h);
    page.setTrimBox(r.x, r.y, r.w, r.h);
    page.setBleedBox(r.x, r.y, r.w, r.h);
    page.setArtBox(r.x, r.y, r.w, r.h);
    n++;
  }
  if (!n) throw new Error(radioValue("mode") === "auto" ? "No empty margins were found to trim." : "Drag the crop box in first.");
  set(1, 1, "Saving");
  const bytes = await doc.save();
  const name = `${baseName(src.name)}-cropped.pdf`;
  deliver([{ name, data: bytes }]);
  return `Downloaded <b>${escapeHtml(name)}</b>: ${n} page${n === 1 ? "" : "s"} cropped, ${formatBytes(bytes.length)}.${nextToolsHtml("crop-pdf")}`;
});

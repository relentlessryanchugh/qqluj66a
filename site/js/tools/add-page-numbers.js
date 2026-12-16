// Add page numbers: 6 positions, 5 formats, start number, skip/only pages, font, colour, size, edge distance.
import { StandardFonts, degrees, rgb } from "../../vendor/pdf-lib.esm.min.js";
import { $, $$, actionPanel, baseName, checkAbort, closeSource, deliver, displaySize, displayToUser, escapeHtml, formatBytes, libDoc, nextToolsHtml, openPdfs, parseRanges, rangesToIndices, renderPage, rotationOf, setupIntake, showError, showWorkspace, visibleBox } from "./kit.js?v=dd91585d53";

let src = null, cur = 0, pos = "bc", drawn = -1, pending = null;
const MM = 2.83464567;
const panel = actionPanel();
const CSS_FONT = { Helvetica: "Helvetica, Arial, sans-serif", HelveticaBold: "Helvetica, Arial, sans-serif", TimesRoman: '"Times New Roman", Times, serif', Courier: '"Courier New", Courier, monospace' };

function opts() {
  return {
    fmt: $("#fmt").value, start: Math.floor(+$("#start").value || 0), skip: Math.max(0, Math.floor(+$("#skip").value || 0)),
    only: $("#only").value.trim(), font: $("#font").value, color: $("#color").value, size: +$("#size").value, edge: +$("#edge").value * MM, mirror: $("#mirror").checked,
  };
}
/** 0-based indices that get a number, in order. Throws on a bad "only" range. */
function numbered(o) {
  const all = Array.from({ length: src.pageCount }, (_, i) => i);
  const only = o.only ? new Set(rangesToIndices(parseRanges(o.only, src.pageCount))) : null;
  return all.filter((i) => i >= o.skip && (!only || only.has(i)));
}
function label(o, k, total) {
  const n = o.start + k, last = o.start + total - 1;
  return { n: `${n}`, page: `Page ${n}`, of: `${n} / ${last}`, pageof: `Page ${n} of ${last}`, dash: `– ${n} –` }[o.fmt];
}
/** Where the text goes on the displayed page (points, origin bottom-left). */
function place(o, i, W, H, tw, th) {
  let h = pos[1];
  if (o.mirror && (i + 1) % 2 === 0 && h !== "c") h = h === "l" ? "r" : "l";
  const x = h === "l" ? o.edge : h === "r" ? W - o.edge - tw : (W - tw) / 2;
  const y = pos[0] === "b" ? o.edge : H - o.edge - th;
  return [x, y];
}

async function load(list) {
  const { sources, errors } = await openPdfs(list.slice(0, 1));
  showError(errors.join(" · "));
  if (!sources.length) return;
  closeSource(src);
  src = sources[0];
  cur = 0; drawn = -1;
  $("#fname").textContent = `${src.name} · ${src.pageCount} pages`;
  showWorkspace();
  update();
}

async function draw() {
  if (drawn === cur) return;
  const want = cur;
  pending = (pending || Promise.resolve()).then(async () => {
    if (want !== cur) return;
    const c = $("#canvas");
    const [w0, h0] = src.pageSizes[want];
    const width = Math.round(Math.min($(".stage2").clientWidth - 40, innerHeight * 0.62 * (w0 / h0), 760) * devicePixelRatio);
    await renderPage(src, want, { width, canvas: c });
    const [w, h] = src.pageSizes[want];
    const css = Math.min($(".stage2").clientWidth - 40, innerHeight * 0.62 * (w / h), 760);
    c.style.width = `${css}px`;
    c.style.height = `${css * h / w}px`;
    drawn = want;
    ghost();
  });
  await pending;
}

function ghost() {
  const g = $("#ghost"), o = opts();
  let list;
  try { list = numbered(o); $("#only-err").hidden = true; $("#only").classList.remove("invalid"); }
  catch (err) { $("#only-err").textContent = err.message; $("#only-err").hidden = false; $("#only").classList.add("invalid"); g.hidden = true; return; }
  const k = list.indexOf(cur);
  $("#page-label").textContent = `Page ${cur + 1} of ${src.pageCount}${k < 0 ? " · not numbered" : ""}`;
  $("#run").disabled = !list.length;
  g.hidden = k < 0;
  if (k < 0) return;
  const [W, H] = src.pageSizes[cur];
  const s = parseFloat($("#canvas").style.width) / W;
  g.textContent = label(o, k, list.length);
  Object.assign(g.style, { fontFamily: CSS_FONT[o.font], fontWeight: o.font === "HelveticaBold" ? "700" : "400", fontSize: `${o.size * s}px`, color: o.color, left: "0", bottom: "0" });
  const tw = g.offsetWidth / s, th = o.size * 0.72;
  const [x, y] = place(o, cur, W, H, tw, th);
  g.style.left = `${x * s}px`;
  g.style.bottom = `${(y - o.size * 0.2) * s}px`;
}

function update() {
  $("#size-out").textContent = $("#size").value;
  $("#edge-out").textContent = $("#edge").value;
  $$("#pos button[data-v]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === pos)));
  if (src) { drawn === cur ? ghost() : draw(); }
}

$$("#pos button[data-v]").forEach((b) => b.addEventListener("click", () => { pos = b.dataset.v; update(); }));
["#fmt", "#start", "#skip", "#only", "#font", "#color", "#size", "#edge", "#mirror"].forEach((s) => $(s).addEventListener("input", update));
$("#prev").onclick = () => { if (cur > 0) { cur--; update(); } };
$("#next").onclick = () => { if (cur < src.pageCount - 1) { cur++; update(); } };
document.addEventListener("keydown", (e) => {
  if (!src || e.target.closest?.("input, select, textarea")) return;
  if (e.key === "ArrowLeft") $("#prev").click();
  if (e.key === "ArrowRight") $("#next").click();
});
addEventListener("resize", () => { drawn = -1; if (src) draw(); });
$("#change").onclick = () => $("#file-input").click();
setupIntake({ zone: $(".dropzone"), input: $("#file-input"), accept: "pdf", onFiles: load, onReject: showError });
update();

$("#run").onclick = () => panel.run(async (signal, set) => {
  const o = opts();
  const list = numbered(o);
  const doc = await libDoc(src);
  const font = await doc.embedFont(StandardFonts[o.font]);
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(o.color.slice(k, k + 2), 16) / 255);
  const pages = doc.getPages();
  const th = font.heightAtSize(o.size, { descender: false });
  list.forEach((i, k) => {
    if (k % 50 === 0) checkAbort(signal);
    const page = pages[i], box = visibleBox(page), rot = rotationOf(page);
    const [W, H] = displaySize(box, rot);
    const text = label(o, k, list.length);
    const [vx, vy] = place(o, i, W, H, font.widthOfTextAtSize(text, o.size), th);
    const at = displayToUser(box, rot, vx, vy);
    page.drawText(text, { x: at.x, y: at.y, size: o.size, font, color: rgb(r, g, b), rotate: degrees(at.angle) });
  });
  set(1, 1, "Saving");
  const bytes = await doc.save();
  const name = `${baseName(src.name)}-numbered.pdf`;
  deliver([{ name, data: bytes }]);
  return `Downloaded <b>${escapeHtml(name)}</b>: ${list.length} of ${src.pageCount} pages numbered, ${formatBytes(bytes.length)}.${nextToolsHtml("add-page-numbers")}`;
});

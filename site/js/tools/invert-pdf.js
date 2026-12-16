// Invert PDF: dark mode (light pages), white background (dark pages) or every page. Vector, text stays sharp.
import { BlendMode, PDFArray, PDFName, fill, popGraphicsState, pushGraphicsState, rectangle, rgb, setFillingRgbColor } from "../../vendor/pdf-lib.esm.min.js";
import { isLightPage } from "../filters.js?v=c6b2e3804f";
import { $, $$, actionPanel, baseName, checkAbort, closeSource, deliver, escapeHtml, formatBytes, libDoc, nextToolsHtml, openPdfs, parseRanges, radioValue, rangesToIndices, renderPage, setupIntake, showError, showWorkspace, visibleBox } from "./kit.js?v=c6b2e3804f";

let src = null, cur = 0;
const light = new Map(); // page index -> is a light page
const panel = actionPanel();

async function load(list) {
  const { sources, errors } = await openPdfs(list.slice(0, 1));
  showError(errors.join(" · "));
  if (!sources.length) return;
  closeSource(src);
  src = sources[0];
  cur = 0;
  light.clear();
  $("#fname").textContent = `${src.name} · ${src.pageCount} pages`;
  showWorkspace();
  draw();
}

async function isLight(i) {
  if (!light.has(i)) {
    const { canvas, ctx } = await renderPage(src, i, { width: 160 });
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    canvas.width = canvas.height = 0;
    light.set(i, isLightPage(img.data, img.width, img.height));
  }
  return light.get(i);
}
function only() {
  const text = $("#only").value.trim();
  $("#only-err").hidden = true;
  $("#only").classList.remove("invalid");
  if (!text) return null;
  try { return new Set(rangesToIndices(parseRanges(text, src.pageCount))); }
  catch (err) { $("#only-err").textContent = err.message; $("#only-err").hidden = false; $("#only").classList.add("invalid"); throw err; }
}
async function shouldInvert(i, set) {
  if (set && !set.has(i)) return false;
  const mode = radioValue("mode");
  if (mode === "all") return true;
  const l = await isLight(i);
  return mode === "dark" ? l : !l;
}

let token = 0;
async function draw() {
  const t = ++token;
  const before = $("#before"), after = $("#after");
  const [w, h] = src.pageSizes[cur];
  const css = Math.min(($(".stage2").clientWidth - 60) / 2, (innerHeight * 0.52) * (w / h));
  await renderPage(src, cur, { width: Math.round(css * devicePixelRatio), canvas: before });
  if (t !== token) return;
  let set = null;
  try { set = only(); } catch { /* shown next to the field */ }
  const inv = await shouldInvert(cur, set);
  if (t !== token) return;
  after.width = before.width; after.height = before.height;
  const g = after.getContext("2d", { willReadFrequently: true });
  const canFilter = "filter" in CanvasRenderingContext2D.prototype;
  if (inv && canFilter) g.filter = "invert(1)";
  g.drawImage(before, 0, 0);
  if (canFilter) g.filter = "none";
  if (inv && !canFilter) {
    const id = g.getImageData(0, 0, after.width, after.height), p = id.data;
    for (let k = 0; k < p.length; k += 4) { p[k] = 255 - p[k]; p[k + 1] = 255 - p[k + 1]; p[k + 2] = 255 - p[k + 2]; }
    g.putImageData(id, 0, 0);
  }
  for (const c of [before, after]) { c.style.width = `${css}px`; c.style.height = `${css * h / w}px`; }
  $("#after-cap").textContent = inv ? "Result" : "Result · this page stays as it is";
  $("#page-label").textContent = `Page ${cur + 1} of ${src.pageCount}`;
}

/** Paint white under the page's own content, so blank areas invert too in every viewer. */
function whiteUnderlay(doc, page, box) {
  const ops = [pushGraphicsState(), setFillingRgbColor(1, 1, 1), rectangle(box.x, box.y, box.width, box.height), fill(), popGraphicsState()];
  const ref = doc.context.register(doc.context.contentStream(ops));
  page.node.normalize();
  const contents = page.node.lookup(PDFName.of("Contents"));
  if (contents instanceof PDFArray) contents.insert(0, ref);
  else page.node.set(PDFName.of("Contents"), doc.context.obj([ref, page.node.get(PDFName.of("Contents"))].filter(Boolean)));
}

$$('input[name="mode"]').forEach((r) => r.addEventListener("change", draw));
$("#only").addEventListener("input", draw);
$("#prev").onclick = () => { if (cur > 0) { cur--; draw(); } };
$("#next").onclick = () => { if (cur < src.pageCount - 1) { cur++; draw(); } };
document.addEventListener("keydown", (e) => {
  if (!src || e.target.closest?.("input, select, textarea")) return;
  if (e.key === "ArrowLeft") $("#prev").click();
  if (e.key === "ArrowRight") $("#next").click();
});
addEventListener("resize", () => { if (src) draw(); });
$("#change").onclick = () => $("#file-input").click();
setupIntake({ zone: $(".dropzone"), input: $("#file-input"), accept: "pdf", onFiles: load, onReject: showError });

$("#run").onclick = () => panel.run(async (signal, set) => {
  const sel = only();
  const doc = await libDoc(src);
  const pages = doc.getPages();
  let n = 0;
  for (let i = 0; i < pages.length; i++) {
    checkAbort(signal);
    set(i + 1, pages.length, `Checking page ${i + 1} of ${pages.length}`);
    if (!(await shouldInvert(i, sel))) continue;
    const box = visibleBox(pages[i]);
    whiteUnderlay(doc, pages[i], box);
    pages[i].drawRectangle({ x: box.x, y: box.y, width: box.width, height: box.height, color: rgb(1, 1, 1), blendMode: BlendMode.Difference });
    n++;
  }
  if (!n) throw new Error(radioValue("mode") === "dark" ? "No light pages were found to turn dark." : radioValue("mode") === "light" ? "No dark pages were found to turn white." : "No pages were chosen.");
  set(1, 1, "Saving");
  const bytes = await doc.save();
  const name = `${baseName(src.name)}-${radioValue("mode") === "dark" ? "dark" : "inverted"}.pdf`;
  deliver([{ name, data: bytes }]);
  return `Downloaded <b>${escapeHtml(name)}</b>: ${n} of ${pages.length} pages inverted, ${formatBytes(bytes.length)}.${nextToolsHtml("invert-pdf")}`;
});

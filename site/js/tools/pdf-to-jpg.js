// PDF to JPG/PNG/WebP: pick pages, format, DPI and quality; one image or a ZIP.
import { $, $$, el, Thumbs, actionPanel, baseName, checkAbort, closeSource, deliver, escapeHtml, formatBytes, nextToolsHtml, openPdfs, renderPage, segs, setupIntake, showError, showWorkspace } from "./kit.js?v=f1d9b556db";

let src = null;
let picked = new Set();
let anchor = null;
const thumbs = new Thumbs({ width: 200 });
const panel = actionPanel();
const MAX_SIDE = 4096; // the renderer caps each side here
const format = segs("format", update);
const dpi = segs("dpi", update);
const TYPES = { jpg: ["image/jpeg", "jpg"], png: ["image/png", "png"], webp: ["image/webp", "webp"] };

async function load(list) {
  const { sources, errors } = await openPdfs(list.slice(0, 1));
  showError(errors.join(" · "));
  if (!sources.length) return;
  closeSource(src);
  src = sources[0];
  picked = new Set(Array.from({ length: src.pageCount }, (_, i) => i));
  showWorkspace();
  thumbs.reset();
  $("#pages").replaceChildren(...Array.from({ length: src.pageCount }, (_, i) => {
    const c = el("canvas");
    thumbs.watch(c, src, i);
    return el("li", { class: "pg", dataset: { i }, tabindex: 0, role: "checkbox" }, el("span", { class: "tick" }, "✓"), el("div", { class: "frame" }, c), el("span", { class: "cap" }, `Page ${i + 1}`));
  }));
  update();
}

function pxSize(i) {
  const [w, h] = src.pageSizes[i];
  const k = Math.min(+dpi.value / 72, MAX_SIDE / Math.max(w, h));
  return [Math.round(w * k), Math.round(h * k)];
}
function update() {
  if (!src) return;
  $$("#pages .pg").forEach((li) => { const on = picked.has(+li.dataset.i); li.classList.toggle("sel", on); li.setAttribute("aria-checked", String(on)); });
  const n = picked.size, f = format.value;
  $("#count").textContent = `${src.name} · ${n} of ${src.pageCount} pages selected`;
  $("#quality-row").hidden = f === "png";
  $("#quality-out").textContent = $("#quality").value;
  const first = [...picked].sort((a, b) => a - b)[0];
  $("#estimate").textContent = n ? `${n} image${n === 1 ? "" : "s"}, about ${pxSize(first ?? 0).join(" × ")} px each${n > 1 ? ", saved in a ZIP" : ""}.` : "";
  $("#run").disabled = !n;
  $("#run").textContent = n ? `Convert ${n} page${n === 1 ? "" : "s"} to ${{ jpg: "JPG", png: "PNG", webp: "WebP" }[f]}` : "Pick at least one page";
}
function toggle(i, e) {
  if (e?.shiftKey && anchor != null) { const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)]; for (let k = a; k <= b; k++) picked.add(k); }
  else picked.has(i) ? picked.delete(i) : picked.add(i);
  anchor = i;
  update();
}

$("#pages").addEventListener("click", (e) => { const li = e.target.closest(".pg"); if (li) toggle(+li.dataset.i, e); });
$("#pages").addEventListener("keydown", (e) => { const li = e.target.closest(".pg"); if (li && (e.key === " " || e.key === "Enter")) { e.preventDefault(); toggle(+li.dataset.i, e); } });
$("#sel-all").onclick = () => { picked = new Set(Array.from({ length: src.pageCount }, (_, i) => i)); update(); };
$("#sel-none").onclick = () => { picked.clear(); update(); };
$("#quality").oninput = update;
$("#change").onclick = () => $("#file-input").click();
setupIntake({ zone: $(".dropzone"), input: $("#file-input"), accept: "pdf", onFiles: load, onReject: showError });

$("#run").onclick = () => panel.run(async (signal, set) => {
  const pages = [...picked].sort((a, b) => a - b);
  const [type, ext] = TYPES[format.value];
  const q = +$("#quality").value / 100;
  const pad = String(src.pageCount).length;
  const outs = [];
  const canvas = document.createElement("canvas");
  for (let k = 0; k < pages.length; k++) {
    checkAbort(signal);
    set(k, pages.length, `Page ${pages[k] + 1} (${k + 1} of ${pages.length})`);
    const [w] = pxSize(pages[k]);
    await renderPage(src, pages[k], { width: w, canvas, intent: "print" });
    const blob = await new Promise((r) => canvas.toBlob(r, type, q));
    if (!blob || (format.value === "webp" && blob.type !== "image/webp")) throw new Error(`This browser can't save ${ext.toUpperCase()} images. Try JPG or PNG.`);
    outs.push({ name: `${baseName(src.name)}-${String(pages[k] + 1).padStart(pad, "0")}.${ext}`, data: new Uint8Array(await blob.arrayBuffer()), type });
  }
  canvas.width = canvas.height = 0;
  const { name, blob } = deliver(outs, `${baseName(src.name)}-${ext}.zip`);
  return `Downloaded <b>${escapeHtml(name)}</b> (${formatBytes(blob.size)})${outs.length > 1 ? `, ${outs.length} images inside` : ""}.${nextToolsHtml("pdf-to-jpg")}`;
});

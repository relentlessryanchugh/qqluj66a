// Merge PDF: file cards in order, optional page ranges per file, pages copied as they are (pdf-lib).
import { PDFDocument } from "../../vendor/pdf-lib.esm.min.js";
import { $, el, ICON, actionPanel, checkAbort, closeSource, deliver, escapeHtml, formatBytes, libDoc, moveItem, nextToolsHtml, openPdfs, parseRanges, rangesToIndices, renderPage, setupIntake, showError, showWorkspace, sortable } from "./kit.js?v=5806fb4c0f";

let files = []; // { src, range: "" }
const panel = actionPanel();

async function add(list) {
  document.body.style.cursor = "progress";
  const { sources, errors } = await openPdfs(list);
  document.body.style.cursor = "";
  showError(errors.join(" · "));
  files.push(...sources.map((src) => ({ src, range: "" })));
  if (files.length) { showWorkspace(); render(); }
}

function render() {
  const ol = $("#files");
  ol.replaceChildren(...files.map((f, i) => {
    const canvas = el("canvas");
    const input = el("input", { type: "text", value: f.range, placeholder: f.src.pageCount === 1 ? "The only page" : `All ${f.src.pageCount} pages`, "aria-label": `Pages to keep from ${f.src.name}`, spellcheck: "false" });
    input.addEventListener("input", () => { f.range = input.value; validate(input, f); });
    validate(input, f);
    const li = el("li", { class: "fcard", dataset: { sort: "" } },
      el("span", { class: "order" }, i + 1),
      el("button", { class: "mini x", type: "button", "aria-label": `Remove ${f.src.name}`, trustedHtml: ICON.x, onclick: () => remove(f) }),
      el("div", { class: "frame" }, canvas),
      el("div", { class: "name", title: f.src.name }, f.src.name),
      el("div", { class: "meta" }, `${f.src.pageCount} page${f.src.pageCount === 1 ? "" : "s"} · ${formatBytes(f.src.size)}`),
      input);
    if (!f.thumb) f.thumb = renderPage(f.src, 0, { width: 240 }).then((r) => r.canvas).catch(() => null);
    f.thumb.then((c) => { if (c) { canvas.width = c.width; canvas.height = c.height; canvas.getContext("2d").drawImage(c, 0, 0); } });
    return li;
  }), el("li", {}, el("label", { class: "add-card", trustedHtml: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>Add more PDFs<input type="file" accept="application/pdf,.pdf" multiple hidden class="more">` })));
  $(".more", ol).addEventListener("change", (e) => { add([...e.target.files]); e.target.value = ""; });
  const pages = files.reduce((s, f) => s + f.src.pageCount, 0);
  $("#count").textContent = `${files.length} file${files.length === 1 ? "" : "s"} · ${pages} pages`;
  $("#run").disabled = files.length < 1;
  $("#run").textContent = files.length < 2 ? "Add another PDF to merge" : `Merge ${files.length} PDFs`;
  if (files.length < 2) $("#run").disabled = true;
}
function validate(input, f) {
  try { if (input.value.trim()) parseRanges(input.value, f.src.pageCount); input.classList.remove("invalid"); input.title = ""; return true; }
  catch (err) { input.classList.add("invalid"); input.title = err.message; return false; }
}
function remove(f) {
  files = files.filter((x) => x !== f);
  closeSource(f.src);
  if (!files.length) { showWorkspace(false); panel.clear(); return; }
  render();
}

sortable($("#files"), { item: ".fcard", onMove: (a, b) => { moveItem(files, a, b); render(); } });
$("#sort").onclick = () => { files.sort((a, b) => a.src.name.localeCompare(b.src.name, undefined, { numeric: true })); render(); };
$("#reverse").onclick = () => { files.reverse(); render(); };
setupIntake({ zone: $(".dropzone"), input: [$("#file-input"), $("#add-input")], accept: "pdf", onFiles: add, onReject: showError });

$("#run").onclick = () => panel.run(async (signal, set) => {
  const plan = files.map((f) => {
    try { return { f, idx: f.range.trim() ? rangesToIndices(parseRanges(f.range, f.src.pageCount)) : null }; }
    catch (err) { throw new Error(`${f.src.name}: ${err.message}`); }
  });
  const out = await PDFDocument.create();
  const pad = $("#pad").checked;
  let n = 0;
  for (const { f, idx } of plan) {
    checkAbort(signal);
    set(n, plan.length, `Adding ${f.src.name}`);
    const doc = await libDoc(f.src);
    if (pad && out.getPageCount() % 2 === 1) {
      const prev = out.getPage(out.getPageCount() - 1).getSize();
      out.addPage([prev.width, prev.height]);
    }
    const pages = await out.copyPages(doc, idx ?? doc.getPageIndices());
    pages.forEach((p) => out.addPage(p));
    n++;
  }
  set(n, plan.length, "Saving");
  const bytes = await out.save();
  let name = ($("#outname").value.trim() || "merged.pdf").replace(/[\\/:*?"<>|]+/g, "-");
  if (!/\.pdf$/i.test(name)) name += ".pdf";
  deliver([{ name, data: bytes }]);
  return `Downloaded <b>${escapeHtml(name)}</b>: ${out.getPageCount()} pages, ${formatBytes(bytes.length)}.${nextToolsHtml("merge-pdf")}`;
});

// Split PDF: extract chosen pages, custom ranges, every N pages, or one file per page.
import { PDFDocument } from "../../vendor/pdf-lib.esm.min.js";
import { $, $$, el, Thumbs, actionPanel, baseName, checkAbort, closeSource, deliver, escapeHtml, formatBytes, indicesToText, libDoc, nextToolsHtml, openPdfs, parseRanges, radioValue, rangesToIndices, setupIntake, showError, showFor, showWorkspace } from "./kit.js?v=216aa49f6d";

let src = null;
let picked = new Set();
let anchor = null;
const thumbs = new Thumbs({ width: 200 });
const panel = actionPanel();

async function load(list) {
  const { sources, errors } = await openPdfs(list.slice(0, 1));
  showError(errors.join(" · "));
  if (!sources.length) return;
  closeSource(src);
  src = sources[0];
  picked = new Set();
  showWorkspace();
  render();
  plan();
}

function render() {
  thumbs.reset();
  const ol = $("#pages");
  ol.replaceChildren(...Array.from({ length: src.pageCount }, (_, i) => {
    const c = el("canvas");
    thumbs.watch(c, src, i);
    return el("li", { class: "pg", dataset: { i }, tabindex: 0, role: "checkbox", "aria-label": `Page ${i + 1}` },
      el("span", { class: "tick" }, "✓"), el("div", { class: "frame" }, c), el("span", { class: "cap" }, `Page ${i + 1}`));
  }));
  $("#count").textContent = `${src.name} · ${src.pageCount} pages`;
}

function toggle(i, e) {
  if (radioValue("mode") !== "extract") { document.querySelector('input[name="mode"][value="extract"]').checked = true; showFor("extract"); }
  if (e?.shiftKey && anchor != null) {
    const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)];
    for (let k = a; k <= b; k++) picked.add(k);
  } else if (picked.has(i)) picked.delete(i); else picked.add(i);
  anchor = i;
  $("#pick").value = indicesToText([...picked]);
  plan();
}

/** Work out the output files for the current mode; marks pages and lists files. Returns [{ name, idx }] or throws. */
function files() {
  const mode = radioValue("mode"), max = src.pageCount, stem = baseName(src.name);
  const pad = (n) => String(n).padStart(String(max).length, "0");
  const label = (idx) => idx.length === 1 ? `${idx[0] + 1}` : `${idx[0] + 1}-${idx[idx.length - 1] + 1}`;
  if (mode === "extract") {
    const text = $("#pick").value.trim();
    if (!text) return [];
    const idx = rangesToIndices(parseRanges(text, max));
    if ($("#separate").checked) return idx.map((i) => ({ name: `${stem}-page-${pad(i + 1)}.pdf`, idx: [i] }));
    return [{ name: `${stem}-pages-${text.replace(/\s+/g, "").replace(/,/g, "_")}.pdf`.slice(0, 120), idx }];
  }
  if (mode === "ranges") {
    const text = $("#ranges").value.trim();
    if (!text) return [];
    return parseRanges(text, max).map((r) => { const idx = rangesToIndices([r]); return { name: `${stem}-${label(idx)}.pdf`, idx }; });
  }
  if (mode === "every") {
    const n = Math.max(1, Math.floor(+$("#every").value || 1));
    const out = [];
    for (let a = 0; a < max; a += n) { const idx = Array.from({ length: Math.min(n, max - a) }, (_, k) => a + k); out.push({ name: `${stem}-${label(idx)}.pdf`, idx }); }
    return out;
  }
  return Array.from({ length: max }, (_, i) => ({ name: `${stem}-page-${pad(i + 1)}.pdf`, idx: [i] }));
}

function plan() {
  if (!src) return;
  const mode = radioValue("mode");
  const errEl = mode === "extract" ? $("#pick-err") : mode === "ranges" ? $("#ranges-err") : null;
  $$(".opt .err").forEach((e) => { e.hidden = true; });
  $$("#pick, #ranges").forEach((i) => i.classList.remove("invalid"));
  let list = [];
  try { list = files(); }
  catch (err) { if (errEl) { errEl.textContent = err.message; errEl.hidden = false; errEl.previousElementSibling.classList.add("invalid"); } }
  // mark pages: selected (extract) or group number (others)
  const group = new Map();
  list.forEach((f, k) => f.idx.forEach((i) => { if (!group.has(i)) group.set(i, k + 1); }));
  if (mode === "extract") picked = new Set(list.flatMap((f) => f.idx));
  $$("#pages .pg").forEach((li) => {
    const i = +li.dataset.i;
    const on = group.has(i);
    li.classList.toggle("sel", mode === "extract" && on);
    li.classList.toggle("dim", mode !== "extract" && !on && list.length > 0);
    li.setAttribute("aria-checked", String(on));
    li.querySelector(".group-tag")?.remove();
    if (mode !== "extract" && on) li.append(el("span", { class: "group-tag" }, `File ${group.get(i)}`));
  });
  const p = $("#plan");
  p.replaceChildren(...(list.length ? [el("div", {}, el("b", {}, `${list.length} file${list.length === 1 ? "" : "s"}`), el("span", {}, list.length > 1 ? "in one ZIP" : "PDF"))] : []),
    ...list.slice(0, 40).map((f) => el("div", {}, el("span", {}, f.name), el("span", {}, `${f.idx.length} p`))),
    ...(list.length > 40 ? [el("div", {}, el("span", {}, `…and ${list.length - 40} more`))] : []));
  $("#run").disabled = !list.length;
  $("#run").textContent = !list.length ? (mode === "extract" ? "Pick pages to extract" : "Split PDF") : list.length === 1 ? "Download PDF" : `Split into ${list.length} files`;
}

$("#pages").addEventListener("click", (e) => { const li = e.target.closest(".pg"); if (li) toggle(+li.dataset.i, e); });
$("#pages").addEventListener("keydown", (e) => { const li = e.target.closest(".pg"); if (li && (e.key === " " || e.key === "Enter")) { e.preventDefault(); toggle(+li.dataset.i, e); } });
$$('input[name="mode"]').forEach((r) => r.addEventListener("change", () => { showFor(r.value); plan(); }));
["#pick", "#ranges", "#every", "#separate"].forEach((s) => $(s).addEventListener("input", plan));
$("#sel-all").onclick = () => { document.querySelector('input[name="mode"][value="extract"]').checked = true; showFor("extract"); $("#pick").value = `1-${src.pageCount}`; plan(); };
$("#sel-none").onclick = () => { $("#pick").value = ""; plan(); };
$("#change").onclick = () => $("#file-input").click();
setupIntake({ zone: $(".dropzone"), input: $("#file-input"), accept: "pdf", onFiles: load, onReject: showError });

$("#run").onclick = () => panel.run(async (signal, set) => {
  const list = files();
  if (!list.length) throw new Error("Choose which pages to split out first.");
  const doc = await libDoc(src);
  const outs = [];
  for (let k = 0; k < list.length; k++) {
    checkAbort(signal);
    set(k, list.length, `Making file ${k + 1} of ${list.length}`);
    const out = await PDFDocument.create();
    (await out.copyPages(doc, list[k].idx)).forEach((p) => out.addPage(p));
    outs.push({ name: list[k].name, data: await out.save() });
    if (k % 10 === 9) await new Promise((r) => setTimeout(r, 0));
  }
  const { name, blob } = deliver(outs, `${baseName(src.name)}-split.zip`);
  return `Downloaded <b>${escapeHtml(name)}</b> (${formatBytes(blob.size)})${outs.length > 1 ? `, ${outs.length} PDFs inside` : ""}.${nextToolsHtml("split-pdf")}`;
});

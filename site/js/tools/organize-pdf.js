// Organize PDF: reorder, rotate, delete, duplicate, insert blank pages, combine files. Undo/redo.
import { PDFDocument, degrees } from "../../vendor/pdf-lib.esm.min.js";
import { $, el, ICON, Thumbs, actionPanel, checkAbort, deliver, escapeHtml, formatBytes, libDoc, moveItem, nextToolsHtml, openPdfs, setupIntake, showError, showWorkspace, sortable } from "./kit.js?v=86e9ec159c";

let items = []; // { id, src, index, rot, blank?: [w, h] }
let sel = new Set();
let anchor = null;
let nextId = 1;
const undo = [], redo = [];
const nodes = new Map(); // id -> li
const thumbs = new Thumbs({ width: 200 });
const panel = actionPanel();
const snap = () => items.map((x) => ({ ...x }));

function commit(change) {
  undo.push(snap());
  if (undo.length > 100) undo.shift();
  redo.length = 0;
  change();
  render();
}
function step(from, to) {
  if (!from.length) return;
  to.push(snap());
  items = from.pop();
  sel = new Set([...sel].filter((id) => items.some((x) => x.id === id)));
  render();
}

async function add(list) {
  document.body.style.cursor = "progress";
  const { sources, errors } = await openPdfs(list);
  document.body.style.cursor = "";
  showError(errors.join(" · "));
  if (!sources.length) return;
  const fresh = sources.flatMap((src) => Array.from({ length: src.pageCount }, (_, index) => ({ id: nextId++, src, index, rot: 0 })));
  if (items.length) commit(() => items.push(...fresh)); else { items = fresh; render(); }
  showWorkspace();
}

function node(it) {
  let li = nodes.get(it.id);
  if (li) return li;
  const c = el("canvas");
  if (!it.blank) thumbs.watch(c, it.src, it.index);
  const mini = (icon, label, fn) => el("button", { class: "mini", type: "button", "aria-label": label, title: label, trustedHtml: icon, onclick: (e) => { e.stopPropagation(); fn(); } });
  li = el("li", { class: `pg${it.blank ? " blank" : ""}`, dataset: { id: it.id }, tabindex: 0 },
    el("span", { class: "tick" }, "✓"),
    el("div", { class: "tools" },
      mini(ICON.rotL, "Rotate left", () => commit(() => rotate([it.id], -90))),
      mini(ICON.rotR, "Rotate right", () => commit(() => rotate([it.id], 90))),
      mini(ICON.copy, "Duplicate", () => commit(() => duplicate([it.id]))),
      mini(ICON.x, "Delete", () => commit(() => remove([it.id])))),
    el("div", { class: "frame" }, c), el("span", { class: "cap" }));
  nodes.set(it.id, li);
  return li;
}

function render() {
  const ol = $("#pages");
  const multi = new Set(items.filter((x) => x.src).map((x) => x.src.id)).size > 1;
  ol.replaceChildren(...items.map((it, i) => {
    const li = node(it);
    li.classList.toggle("sel", sel.has(it.id));
    li.setAttribute("aria-selected", String(sel.has(it.id)));
    const [w, h] = it.blank || it.src.pageSizes[it.index];
    const s = it.rot % 180 ? Math.min(w / h, h / w) : 1;
    li.querySelector("canvas").style.transform = it.rot ? `rotate(${it.rot}deg) scale(${s})` : "";
    li.querySelector(".cap").textContent = it.blank ? `${i + 1} · blank` : multi ? `${i + 1} · ${it.src.name.replace(/\.pdf$/i, "").slice(0, 14)} p${it.index + 1}` : `${i + 1}`;
    li.title = it.blank ? "Blank page" : `${it.src.name}, page ${it.index + 1}`;
    return li;
  }));
  for (const id of nodes.keys()) if (!items.some((x) => x.id === id)) nodes.delete(id);
  $("#count").textContent = `${items.length} page${items.length === 1 ? "" : "s"}${sel.size ? ` · ${sel.size} selected` : ""}`;
  $("#undo").disabled = !undo.length;
  $("#redo").disabled = !redo.length;
  for (const b of ["#rot-l", "#rot-r", "#dup", "#del"]) $(b).disabled = !sel.size;
  $("#run").disabled = !items.length;
  const files = new Set(items.filter((x) => x.src).map((x) => x.src.name));
  $("#summary").textContent = items.length ? `${items.length} pages from ${files.size} file${files.size === 1 ? "" : "s"}${items.some((x) => x.blank) ? ", including blank pages" : ""}.` : "Every page was removed. Add a PDF or undo.";
}

const targets = () => sel.size ? [...sel] : [];
function rotate(ids, by) { for (const it of items) if (ids.includes(it.id)) it.rot = (((it.rot + by) % 360) + 360) % 360; }
function remove(ids) { items = items.filter((x) => !ids.includes(x.id)); ids.forEach((id) => sel.delete(id)); }
function duplicate(ids) {
  const out = [];
  for (const it of items) { out.push(it); if (ids.includes(it.id)) out.push({ ...it, id: nextId++ }); }
  items = out;
}
function insertBlank() {
  const at = sel.size ? Math.max(...items.map((x, i) => (sel.has(x.id) ? i : -1))) + 1 : items.length;
  const ref = items[Math.max(0, at - 1)];
  const size = ref ? (ref.blank || ref.src.pageSizes[ref.index]) : [595.28, 841.89];
  const sized = ref && ref.rot % 180 ? [size[1], size[0]] : size;
  items.splice(at, 0, { id: nextId++, blank: [...sized], rot: 0 });
}

function clickPage(li, e) {
  const id = +li.dataset.id;
  const ids = items.map((x) => x.id);
  if (e.shiftKey && anchor != null) {
    const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
    if (!(e.ctrlKey || e.metaKey)) sel.clear();
    ids.slice(a, b + 1).forEach((x) => sel.add(x));
  } else if (e.ctrlKey || e.metaKey) { sel.has(id) ? sel.delete(id) : sel.add(id); anchor = id; }
  else { const only = sel.size === 1 && sel.has(id); sel.clear(); if (!only) sel.add(id); anchor = id; }
  render();
}

sortable($("#pages"), {
  item: ".pg",
  onClick: (li, e) => clickPage(li, e),
  onMove: (from, to) => {
    const id = items[from].id;
    // dragging a selected page moves the whole selection together
    if (sel.has(id) && sel.size > 1) {
      commit(() => {
        // where the dragged page lands decides the spot: just after the nearest unselected page before it
        const moved = moveItem([...items], from, to);
        const pos = moved.findIndex((x) => x.id === id);
        let prev = null;
        for (let k = pos - 1; k >= 0; k--) if (!sel.has(moved[k].id)) { prev = moved[k]; break; }
        const moving = items.filter((x) => sel.has(x.id));
        const rest = items.filter((x) => !sel.has(x.id));
        rest.splice(prev ? rest.indexOf(prev) + 1 : 0, 0, ...moving);
        items = rest;
      });
    } else commit(() => moveItem(items, from, to));
  },
});
$("#pages").addEventListener("keydown", (e) => { const li = e.target.closest(".pg"); if (li && (e.key === " " || e.key === "Enter")) { e.preventDefault(); clickPage(li, e); } });
$("#rot-l").onclick = () => commit(() => rotate(targets(), -90));
$("#rot-r").onclick = () => commit(() => rotate(targets(), 90));
$("#dup").onclick = () => commit(() => duplicate(targets()));
$("#del").onclick = () => commit(() => remove(targets()));
$("#blank").onclick = () => commit(insertBlank);
$("#reverse").onclick = () => commit(() => items.reverse());
$("#sel-all").onclick = () => { sel = new Set(items.map((x) => x.id)); render(); };
$("#sel-none").onclick = () => { sel.clear(); render(); };
$("#undo").onclick = () => step(undo, redo);
$("#redo").onclick = () => step(redo, undo);
document.addEventListener("keydown", (e) => {
  if ($("#work").hidden || e.target.closest?.("input, textarea, select")) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === "z") { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); }
  else if (mod && k === "y") { e.preventDefault(); step(redo, undo); }
  else if (mod && k === "a") { e.preventDefault(); sel = new Set(items.map((x) => x.id)); render(); }
  else if ((e.key === "Delete" || e.key === "Backspace") && sel.size) { e.preventDefault(); commit(() => remove(targets())); }
  else if (k === "r" && !mod && sel.size) commit(() => rotate(targets(), e.shiftKey ? -90 : 90));
  else if (e.key === "Escape") { sel.clear(); render(); }
});
setupIntake({ zone: $(".dropzone"), input: [$("#file-input"), $("#add-input")], accept: "pdf", onFiles: add, onReject: showError });

$("#run").onclick = () => panel.run(async (signal, set) => {
  if (!items.length) throw new Error("There are no pages to save.");
  const out = await PDFDocument.create();
  const libs = new Map(), copies = new Map(); // src.id -> doc; "src:index" -> [copied pages not yet used]
  // copy each source's pages in one call so shared fonts and images are stored once
  for (const it of items) {
    if (it.blank || libs.has(it.src.id)) continue;
    checkAbort(signal);
    const doc = await libDoc(it.src);
    libs.set(it.src.id, doc);
    const wanted = [...new Set(items.filter((x) => x.src?.id === it.src.id).map((x) => x.index))];
    const pages = await out.copyPages(doc, wanted);
    wanted.forEach((index, k) => copies.set(`${it.src.id}:${index}`, [pages[k]]));
  }
  let n = 0;
  const used = new Set();
  for (const it of items) {
    checkAbort(signal);
    if (it.blank) { out.addPage(it.blank); continue; }
    const key = `${it.src.id}:${it.index}`;
    let page;
    if (!used.has(key)) { page = copies.get(key)[0]; used.add(key); }
    else [page] = await out.copyPages(libs.get(it.src.id), [it.index]); // a duplicate needs its own copy
    if (it.rot) page.setRotation(degrees((((page.getRotation().angle + it.rot) % 360) + 360) % 360));
    out.addPage(page);
    if (++n % 25 === 0) set(n, items.length, "Arranging pages");
  }
  set(items.length, items.length, "Saving");
  const bytes = await out.save();
  let name = ($("#outname").value.trim() || "organized.pdf").replace(/[\\/:*?"<>|]+/g, "-");
  if (!/\.pdf$/i.test(name)) name += ".pdf";
  deliver([{ name, data: bytes }]);
  return `Downloaded <b>${escapeHtml(name)}</b>: ${items.length} pages, ${formatBytes(bytes.length)}.${nextToolsHtml("organize-pdf")}`;
});

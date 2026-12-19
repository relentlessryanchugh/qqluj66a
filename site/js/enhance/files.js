// Steps 1 and 2: Upload, and Re-order & Merge.
import { $, closeSource, el, formatBytes, moveItem, openPdfs, setupIntake, sortable } from "../tools/kit.js?v=967dddf384";
import { fileHash } from "./detector.js?v=967dddf384";
import { mergeFiles, set, state, totalSize } from "./store.js?v=967dddf384";
import { iconButton, ICON, plural } from "./ui.js?v=967dddf384";

const MAX_BYTES = 200 * 1024 * 1024;
let busy = false;

async function isPdf(file) {
  const head = new TextDecoder("latin1").decode(await file.slice(0, 1024).arrayBuffer());
  return head.includes("%PDF-");
}

export function initFiles({ go }) {
  const upError = $("#up-error"), status = $("#up-status"), list = $("#file-list"), mergeError = $("#merge-error");
  const say = (text) => { for (const n of [upError, mergeError]) { n.textContent = text; n.hidden = !text; } };

  async function add(files) {
    if (busy) return;
    busy = true;
    const bad = [], good = [];
    status.hidden = false;
    try {
      for (const f of files) {
        if (!f.size) bad.push(`${f.name} is empty.`);
        else if (f.size > MAX_BYTES) bad.push(`${f.name} is ${formatBytes(f.size)}. The limit is ${formatBytes(MAX_BYTES)} a file.`);
        else if (!(await isPdf(f))) bad.push(`${f.name} isn't a PDF, even though it is named like one.`);
        else good.push(f);
      }
      for (const f of good) {
        status.textContent = `Opening ${f.name} (${formatBytes(f.size)})…`;
        const { sources, errors } = await openPdfs([f]);
        bad.push(...errors.map((e) => `${e}.`));
        for (const src of sources) set({ files: [...state.files, { id: src.id, name: src.name, size: src.size, src, hash: null }], output: null });
      }
    } finally { busy = false; status.hidden = true; }
    say(bad.join(" "));
    if (state.files.length && state.step === 1) go(2);
  }
  setupIntake({ zone: $("#up-zone"), input: [$("#up-input"), $("#more-input")], onFiles: (f) => { if (state.step <= 2) add(f); }, onReject: (t) => { if (state.step <= 2) say(t); } });
  $("#browse").addEventListener("click", () => $("#up-input").click());
  $("#add-more").addEventListener("click", () => $("#more-input").click());

  const remove = (f) => {
    closeSource(f.src);
    const files = state.files.filter((x) => x !== f);
    set({ files, output: null });
    if (!files.length) go(1);
  };
  $("#clear-all").addEventListener("click", () => {
    for (const f of state.files) closeSource(f.src);
    set({ files: [], pages: [], merged: "", output: null, reached: 1 });
    say("");
    go(1);
  });
  const move = (from, to) => { if (to >= 0 && to < state.files.length) set({ files: moveItem([...state.files], from, to), output: null }); };
  sortable(list, { item: ".ne-file", ignore: ".ne-file > :not(.ne-grip)", onMove: move });

  // ---------------------------------------------------------------- continue
  const bar = $("#merge-progress"), next = $("#merge-next");
  next.addEventListener("click", async () => {
    if (busy || !state.files.length) return;
    busy = true;
    const files = state.files, total = files.reduce((n, f) => n + f.src.pageCount, 0);
    let pages = 0;
    const show = (text, share) => { $("#merge-text").textContent = `${text} ${Math.round(share * 100)}%`; $("#merge-bar").style.width = `${share * 100}%`; };
    bar.hidden = false;
    next.disabled = true;
    try {
      for (const f of files) {
        show("Analyzing page dimensions…", pages / total);
        f.hash ||= await fileHash(f.src);
        pages += f.src.pageCount;
        await new Promise((r) => setTimeout(r, 0));
        show("Analyzing page dimensions…", pages / total);
      }
      mergeFiles();
      go(3);
    } catch (err) {
      console.error(err);
      say("These files could not be put together. Try adding them again.");
    } finally { busy = false; bar.hidden = true; next.disabled = false; }
  });

  return function render() {
    const n = state.files.length;
    $("#merge-sub").textContent = `${n} PDF ready. Add more files to merge, or continue directly.`.replace("PDF", n === 1 ? "PDF" : "PDFs");
    $("#chip-docs").textContent = plural(n, "Document");
    $("#chip-size").textContent = `Combined Size ${formatBytes(totalSize())}`;
    const focus = document.activeElement?.dataset?.focus;
    list.replaceChildren(...state.files.map((f, i) => el("li", { class: "ne-file" },
      el("span", { class: "ne-grip", title: "Drag to reorder", trustedHtml: ICON.grip }),
      el("span", { class: "ne-pdf", trustedHtml: ICON.pdf }),
      el("span", { class: "ne-fname" }, el("b", { title: f.name }, f.name), el("small", {}, `${formatBytes(f.size)} · ${plural(f.src.pageCount, "page")}`)),
      n > 1 && button("up", `Move ${f.name} up`, () => move(i, i - 1), i === 0, `up${f.id}`),
      n > 1 && button("down", `Move ${f.name} down`, () => move(i, i + 1), i === n - 1, `down${f.id}`),
      button("trash", `Remove ${f.name}`, () => remove(f), false, `del${f.id}`))));
    // a moved file keeps the keyboard; at the end of the list its other arrow takes it
    const b = focus && list.querySelector(`[data-focus="${focus}"]`);
    if (b) (b.disabled ? b.parentElement.querySelector("button:not(:disabled)") : b).focus();
  };
}
function button(icon, label, onclick, disabled, focus) {
  const b = iconButton(icon, label, onclick);
  b.disabled = disabled;
  b.dataset.focus = focus;
  return b;
}

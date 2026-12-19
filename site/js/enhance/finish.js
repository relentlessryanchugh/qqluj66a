// Step 5: build the PDF and save it.
import { $, download, formatBytes } from "../tools/kit.js?v=770d395ae9";
import { stopDetecting } from "./detector.js?v=770d395ae9";
import { buildPdf, sheetCount } from "./draw.js?v=770d395ae9";
import { documentName, outputName, selectedPages, set, state, totalSize } from "./store.js?v=770d395ae9";
import { plural } from "./ui.js?v=770d395ae9";

export function initFinish() {
  const buttons = [$("#make"), $("#make-2")], box = $("#make-progress"), result = $("#make-result");
  let running = null;
  const note = (text, bad = false) => { result.hidden = !text; result.textContent = text; result.classList.toggle("fail", bad); };

  async function make() {
    if (running) return;
    const pages = selectedPages();
    if (!pages.length) return;
    if (state.output) { save(); return; } // nothing changed since the last one: no need to build it again
    const control = running = new AbortController(), t0 = performance.now();
    stopDetecting();
    for (const b of buttons) b.disabled = true;
    box.hidden = false;
    note("");
    const show = (text, share) => { $("#make-text").textContent = text; $("#make-bar").style.width = `${share * 100}%`; };
    show(`Processing page 1 of ${pages.length}`, 0);
    try {
      const bytes = await buildPdf(pages, state.settings, {
        signal: control.signal,
        onProgress: ({ done, total, saving }) => show(saving ? "Saving your PDF…" : `Processing page ${Math.min(total, done + 1)} of ${total}`, saving ? 1 : done / total),
      });
      set({ output: { blob: new Blob([bytes], { type: "application/pdf" }), sheets: sheetCount(pages, state.settings), seconds: (performance.now() - t0) / 1000 } });
      save();
    } catch (err) {
      if (err?.name === "AbortError") note("Cancelled. Nothing was saved.");
      else { console.error(err); note(`The PDF could not be made: ${err?.message || "unknown error"}. Try 150 DPI under Preset, Advanced, or fewer pages.`, true); }
    } finally {
      running = null;
      box.hidden = true;
      for (const b of buttons) b.disabled = false;
    }
  }
  function save() {
    const { blob, sheets } = state.output;
    download(blob, outputName());
    note(`Done: ${outputName()}, ${plural(sheets, "sheet")}, ${formatBytes(blob.size)}. Click again to save another copy.`);
  }
  for (const b of buttons) b.addEventListener("click", make);
  $("#make-cancel").addEventListener("click", () => running?.abort());

  return {
    render() {
      const n = selectedPages().length;
      $("#fin-name").textContent = documentName();
      $("#fin-meta").textContent = `${formatBytes(totalSize())} · ${plural(n, "page")} · ${plural(sheetCount(selectedPages(), state.settings), "sheet")}`;
      $("#fin-text").textContent = `Click below to process all ${n} pages with chosen filters and layout. The enhanced PDF will download directly to your computer.`;
      if (!state.output && !running) note("");
    },
    leave() { running?.abort(); },
    get busy() { return !!running; },
  };
}

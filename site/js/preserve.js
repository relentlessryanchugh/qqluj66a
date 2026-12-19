// Keep diagrams: asks the detector (lib/preserve/) which parts of each slide to keep, once per slide. The small render
// happens here, one at a time; the analysis itself runs in the filter workers.
import { readPage, renderPage } from "./engine.js?v=7920862e50";
import { ANALYSIS_WIDTH } from "./lib/preserve/config.js?v=7920862e50";
import { readStructure } from "./lib/preserve/structure.js?v=7920862e50";

const results = new WeakMap(); // source -> Map(page index -> promise of the result); gone with the file
let canvas = null;
let turn = Promise.resolve();

async function analyse({ source, index }, pool) {
  let structure = null;
  if (source.doc) try { structure = readStructure(await readPage(source, index)); } catch (err) { console.warn(`Page ${index + 1}: no PDF structure`, err); }
  canvas ??= document.createElement("canvas");
  const { ctx } = await renderPage(source, index, { width: ANALYSIS_WIDTH, canvas });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return pool.run(img, { detect: true, structure, pageIndex: index }, { transfer: true, urgent: true });
}

/**
 * What the detector found on a page ({ source, index }): { regions, isDarkBackground, reasons, … }. Worked out on the
 * first call. Never rejects: null means the page could not be checked, and the filters then look for light boxes themselves.
 */
export function findKept(page, pool) {
  if (page.source.kind === "blank") return Promise.resolve(null);
  let pages = results.get(page.source);
  if (!pages) results.set(page.source, pages = new Map());
  if (!pages.has(page.index)) {
    const job = turn.then(() => analyse(page, pool)).catch((err) => {
      pages.delete(page.index); // the next look at this page tries again
      console.warn(`Page ${page.index + 1} could not be checked for pictures`, err);
      return null;
    });
    turn = job;
    pages.set(page.index, job);
  }
  return pages.get(page.index);
}

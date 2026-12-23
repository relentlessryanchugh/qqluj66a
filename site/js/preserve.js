// Keep diagrams: asks the detector (lib/preserve/) which parts of each slide to keep, once per slide, and applies the
// choice made for that slide. The small render happens here, one at a time; the analysis runs in the filter workers.
import { readPage, renderPage } from "./engine.js?v=86e9ec159c";
import { ANALYSIS_WIDTH, DETECTOR_VERSION } from "./lib/preserve/config.js?v=86e9ec159c";
import { readStructure } from "./lib/preserve/structure.js?v=86e9ec159c";

const results = new WeakMap(); // source -> Map(page index -> { job, urgent, found }); gone with the file
const hashes = new WeakMap(); // source -> promise of its fingerprint
let canvas = null;

/** Runs jobs one at a time: the first urgent one, else the oldest. job.urgent may be raised while it waits. */
export function takeTurns() {
  const waiting = [];
  let busy = false;
  const next = async () => {
    if (busy || !waiting.length) return;
    busy = true;
    const [job] = waiting.splice(Math.max(0, waiting.findIndex((j) => j.urgent)), 1);
    await job.run();
    busy = false;
    next();
  };
  return (job) => { waiting.push(job); next(); };
}
const queue = takeTurns();

// A file opened again in the same tab is not checked twice: the boxes found (never the pages) stay in this tab's
// session storage, under the file's fingerprint.
function cacheKey({ source, index }) {
  if (!source.bytes || !globalThis.crypto?.subtle) return null;
  if (!hashes.has(source)) hashes.set(source, crypto.subtle.digest("SHA-256", source.bytes).then((d) => Array.from(new Uint8Array(d, 0, 12), (b) => b.toString(16).padStart(2, "0")).join("")));
  return hashes.get(source).then((hash) => `preserve.${DETECTOR_VERSION}.${hash}.${index}`);
}
const readCache = (key) => { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } };
const writeCache = (key, found) => { try { sessionStorage.setItem(key, JSON.stringify(found)); } catch { /* full or blocked: it is only a shortcut */ } };

async function analyse({ source, index }, pool, entry) {
  const key = await cacheKey({ source, index });
  const cached = key && readCache(key);
  if (cached) return cached;
  let structure = null;
  if (source.doc) try { structure = readStructure(await readPage(source, index)); } catch (err) { console.warn(`Page ${index + 1}: no PDF structure`, err); }
  canvas ??= document.createElement("canvas");
  const { ctx } = await renderPage(source, index, { width: ANALYSIS_WIDTH, canvas });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const found = await pool.run(img, { detect: true, structure, pageIndex: index }, { transfer: true, urgent: entry.urgent });
  if (key) writeCache(key, found);
  return found;
}

/**
 * What the detector found on a page ({ source, index }): { regions, preserved, reasons, … }. Worked out on the first
 * call; urgent: false waits behind pages that are needed now. Never rejects: null means the page could not be checked,
 * and the filters then look for light boxes themselves.
 */
export function findKept(page, pool, { urgent = true } = {}) {
  if (page.source.kind === "blank") return Promise.resolve(null);
  let pages = results.get(page.source);
  if (!pages) results.set(page.source, pages = new Map());
  let entry = pages.get(page.index);
  if (entry && !(urgent && entry.found === null)) { entry.urgent ||= urgent; return entry.job; } // a failed page is tried again when it is needed
  entry = { urgent, found: undefined };
  entry.job = new Promise((resolve) => {
    entry.run = async () => {
      entry.found = await analyse(page, pool, entry).catch((err) => { console.warn(`Page ${page.index + 1} could not be checked for pictures`, err); return null; });
      resolve(entry.found);
    };
  });
  pages.set(page.index, entry);
  queue(entry);
  return entry.job;
}

/** What is known about a page right now: the result, null when it could not be checked, undefined when not checked yet. */
export const foundOn = (page) => results.get(page.source)?.get(page.index)?.found;

// ------------------------------------------------------------------ each slide's choice
// choice: true (keep), false (convert everything) or undefined (follow the detector)
const WHOLE = { x: 0, y: 0, w: 1, h: 1, type: "photo", confidence: 1, lineArt: false };

/** Whether a slide keeps anything. */
export const isKept = (found, choice) => choice ?? !!found?.preserved;

/** The detector's result with the slide's choice applied: nothing, what was found, or the whole slide when none was. */
export function applyChoice(found, choice) {
  if (choice === false) return { ...found, regions: [] };
  if (choice === true && !found?.regions?.length) return { ...found, regions: [WHOLE] };
  return found ?? null;
}

/** What to keep on a page, its choice included: what the preview and the PDF both use. */
export const keptFor = async (page, pool, choice) => applyChoice(choice === false ? null : await findKept(page, pool), choice);

/** One line on why a slide is kept, or not. */
export function whyKept(found, choice) {
  const any = !!found?.regions?.length;
  if (choice === false) return any ? "Off: pictures on this slide are converted like the text." : "Off: this slide is converted like the text.";
  if (any) return `Kept as on the slide: ${found.reasons.filter((r) => /^\d/.test(r)).join(", ")}.`; // what and how many, not how it was found
  if (choice === true) return "The whole slide stays as it is.";
  if (found === undefined) return "Checking this slide for pictures…";
  return `${found ? "No pictures, diagrams, tables or boxes found." : "This slide could not be checked for pictures."} Turn on to keep the whole slide as it is.`;
}

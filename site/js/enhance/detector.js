// Runs the preserve detector over the pages, one small render at a time, with the analysis itself in a worker.
import { FilterPool, readPage, renderPage } from "../engine.js?v=2e24e37401";
import { ANALYSIS_WIDTH, DETECTOR_VERSION } from "../lib/preserve/config.js?v=2e24e37401";
import { readStructure } from "../lib/preserve/structure.js?v=2e24e37401";
import { set, state } from "./store.js?v=2e24e37401";

/** The enhancer's workers: detection and page processing share them. */
export const pool = new FilterPool(undefined, new URL("./worker.js?v=2e24e37401", import.meta.url));

/** A file's fingerprint, the key its results are cached under for as long as the tab is open. */
export async function fileHash(src) {
  if (!globalThis.crypto?.subtle) return `${src.name}:${src.size}`;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", src.bytes));
  return Array.from(digest.subarray(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}
const cacheKey = (p) => `preserve.${DETECTOR_VERSION}.${p.file.hash}.${p.index}`;
const readCache = (p) => { try { return JSON.parse(sessionStorage.getItem(cacheKey(p))); } catch { return null; } };
const writeCache = (p, found) => { try { sessionStorage.setItem(cacheKey(p), JSON.stringify(found)); } catch {} };

const canvas = document.createElement("canvas");
let turn = Promise.resolve();
const running = new Map();

async function analyse(p) {
  const cached = readCache(p);
  if (cached) return cached;
  const { src } = p.file;
  const { ctx } = await renderPage(src, p.index, { width: ANALYSIS_WIDTH, canvas });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let structure = null;
  try { structure = readStructure(await readPage(src, p.index)); } catch (err) { console.warn(`Page ${p.index + 1}: no PDF structure`, err); }
  const found = await pool.run(img, { detect: true, structure, pageIndex: p.index }, { transfer: true });
  writeCache(p, found);
  return found;
}

/** The detection result of one page, from the cache or worked out now. Never rejects: a broken page has no regions. */
export function ensure(p) {
  if (p.blank || p.found) return Promise.resolve(p.found);
  if (!running.has(p.key)) {
    const job = turn.then(() => analyse(p)).catch((err) => {
      if (state.files.includes(p.file)) console.error(`Page ${p.index + 1} could not be checked for pictures`, err);
      return { pageIndex: p.index, isDarkBackground: false, preserved: false, regions: [], reasons: [], failed: true };
    }).then((found) => { p.found = found; running.delete(p.key); set({ lastFound: p.key }); return found; });
    running.set(p.key, job);
    turn = job.catch(() => {});
  }
  return running.get(p.key);
}

let walk = 0;
/** Check every page in order. Pages of files removed meanwhile are skipped; a newer call replaces this one. */
export async function detectAll() {
  const mine = ++walk;
  for (const p of [...state.pages]) {
    if (mine !== walk) return;
    if (state.pages.includes(p)) await ensure(p);
  }
}
export const stopDetecting = () => { walk++; };

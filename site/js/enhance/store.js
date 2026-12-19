// The Notes Enhancer's one store: files, pages, selection, preserve data and settings, shared by all five steps.
import { DEFAULTS, cleanSettings } from "./sheets.js?v=9545a89765";

const SETTINGS_KEY = "enhancer.v1"; // only the look of the output is remembered, never anything about the files

function savedSettings() {
  try { return cleanSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY))); } catch { return cleanSettings(null); }
}
const fresh = () => ({ step: 1, reached: 1, files: [], pages: [], merged: "", sheet: 0, output: null });

export const state = { ...fresh(), settings: savedSettings() };
const listeners = new Set();
/** fn(changedKeys: Set) after every change. Returns an unsubscribe function. */
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function set(patch) {
  Object.assign(state, patch);
  const keys = new Set(Object.keys(patch));
  for (const fn of [...listeners]) fn(keys);
}
export function setSettings(patch) {
  const settings = { ...state.settings, ...patch };
  try { const { masks, maskOn, ...keep } = settings; localStorage.setItem(SETTINGS_KEY, JSON.stringify(keep)); } catch {}
  set({ settings });
}
export const restoreDefaults = () => setSettings({ ...DEFAULTS, masks: [] });
export function reset() { set({ ...fresh(), settings: { ...state.settings, masks: [], maskOn: false } }); }

// ------------------------------------------------------------------ pages
let blanks = 0;
/** A page in the output: a slide of a file, or a blank one. manual: the user's own Preserved choice, or null. */
const slide = (file, index) => ({ key: `${file.id}:${index}`, file, index, size: file.src.pageSizes[index], selected: true, manual: null, found: null });
export const blankPage = (size) => ({ key: `blank:${++blanks}`, blank: true, size, selected: true, manual: null, found: null });

export const selectedPages = () => state.pages.filter((p) => p.selected);
export const totalSize = () => state.files.reduce((n, f) => n + f.size, 0);
export const documentName = () => (state.files.length > 1 ? `${state.files[0].name.replace(/\.pdf$/i, "")} + ${state.files.length - 1} more.pdf` : state.files[0]?.name || "notes.pdf");
export const outputName = () => `${documentName().replace(/\.pdf$/i, "")} (enhanced).pdf`;

/**
 * Put the files' pages together in file order. Pages that were there before keep their selection and Preserved
 * choice, and a blank page stays after the slide it followed. Nothing changes while the file order is the same.
 */
export function mergeFiles() {
  const merged = state.files.map((f) => f.id).join(",");
  if (merged === state.merged) return;
  const old = new Map(state.pages.map((p) => [p.key, p])), after = new Map();
  let last = "start";
  for (const p of state.pages) if (p.blank) after.set(last, [...(after.get(last) || []), p]); else last = p.key;
  const pages = [...(after.get("start") || [])];
  for (const f of state.files) for (let i = 0; i < f.src.pageCount; i++) {
    const p = old.get(`${f.id}:${i}`) || slide(f, i);
    pages.push(p, ...(after.get(p.key) || []));
  }
  set({ pages, merged, sheet: 0, output: null });
}

const WHOLE = { x: 0, y: 0, w: 1, h: 1, type: "photo", confidence: 1, lineArt: false };
export const isPreserved = (p) => !p.blank && (p.manual ?? !!p.found?.preserved);
/** The regions Enhance keeps on a page: what was found, or the whole page when the user marked one without any. */
export const keptRegions = (p) => (isPreserved(p) ? (p.found?.regions.length ? p.found.regions : [WHOLE]) : []);
export function preservedReason(p) {
  const found = p.found?.regions.length ? `Kept as they are: ${p.found.reasons.join(", ")}` : "";
  if (p.manual === true) return found ? `You turned this on. ${found}` : "You turned this on. The whole page keeps its own look";
  return found;
}

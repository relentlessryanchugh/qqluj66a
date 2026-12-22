// Saved setups: the built-in ones, the student's own, and their controls.
// A setup is a named set of settings: style, layout, numbers and sharpness (not the price per page). Built-in ones
// set only what their name promises; the student's own keep everything, in localStorage["setups.v1"].
import { fromEnhancer } from "./old-settings.js?v=2901f5fc95";
import { sanitizeSettings } from "./settings.js?v=2901f5fc95";

export const SETUP_KEY = "setups.v1";
export const MAX_SETUPS = 20;
const SETUP_FIELDS = ["booklet", "bookletPrint", "filters", "invert", "preserve", "weight", "paper", "presetId", "rows", "cols", "orientation", "margin", "gap", "order", "dpi", "quality", "tune", "paperStyle", "separator", "cutLines", "pageNumbers", "pageNumberStyle", "notesFillStyle", "showNotesHeader", "slideNumbers", "slideNumStart", "slideNumPos", "slideNumStyle"];
export const BUILT_IN_SETUPS = [
  { id: "b:8up", name: "8-up revision", s: { filters: ["posterize", "grayscale"], invert: "auto", preserve: true, booklet: false, presetId: "8s-portrait-4x2", margin: 5, cutLines: false, pageNumbers: true, slideNumbers: true, slideNumStyle: "pill", slideNumPos: "br" } },
  { id: "b:3up", name: "3-up with ruled lines", s: { filters: ["posterize"], invert: "auto", preserve: true, booklet: false, presetId: "3s-wide-side-notes", notesFillStyle: "ruled", showNotesHeader: true, margin: 7.5, slideNumbers: true, slideNumStyle: "pill", slideNumPos: "tl" } },
  { id: "b:ink", name: "Max ink saving", s: { filters: ["posterize", "grayscale", "threshold"], invert: "auto", preserve: true, weight: "fine" } },
];

export const cleanSetupName = (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 40) : "");
export const sameName = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
export const pickSetup = (s) => Object.fromEntries(SETUP_FIELDS.map((k) => [k, Array.isArray(s[k]) ? [...s[k]] : s[k]]));
export const sameValue = (a, b) => (Array.isArray(a) ? Array.isArray(b) && a.join() === b.join()
  : a && typeof a === "object" ? !!b && typeof b === "object" && Object.keys({ ...a, ...b }).every((k) => a[k] === b[k]) : a === b);

export function loadSetups() {
  let raw = [];
  try { raw = JSON.parse(localStorage.getItem(SETUP_KEY) || "[]"); } catch (err) { console.warn("Saved setups could not be read.", err); }
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const x of raw.slice(0, MAX_SETUPS + 1)) {
    const name = cleanSetupName(x?.name);
    if (!name || !x.s || typeof x.s !== "object" || out.some((o) => sameName(o.name, name)) || BUILT_IN_SETUPS.some((b) => sameName(b.name, name))) continue;
    out.push({ id: `u:${out.length + 1}:${Date.now().toString(36)}`, name, s: pickSetup(sanitizeSettings(x.s)) });
  }
  return out;
}
function storeSetups(setups) {
  try { localStorage.setItem(SETUP_KEY, JSON.stringify(setups.map(({ name, s }) => ({ name, s })))); return true; } catch (err) { console.warn("Setups could not be saved.", err); return false; }
}

const ENHANCER_KEY = "enhancer.v1"; // the settings of the Notes Enhancer, which is part of this page now
const MOVED_KEY = "enhancer.moved"; // set once they are in the list, so deleting the setup is for good
/**
 * The Notes Enhancer's settings as a setup of their own, once: current settings and setups stay as they are, and it
 * is added even when the list is full. Returns the list, and the new setup's name when there is one.
 */
export function bringOverEnhancer(setups) {
  try {
    const raw = localStorage.getItem(ENHANCER_KEY);
    const old = raw === null || localStorage.getItem(MOVED_KEY) ? null : fromEnhancer(JSON.parse(raw));
    if (!old) return { setups, added: null };
    const base = "From Notes Enhancer", taken = (name) => [...BUILT_IN_SETUPS, ...setups].some((x) => sameName(x.name, name));
    let name = base;
    for (let n = 2; taken(name); n++) name = `${base} ${n}`;
    const next = [...setups, { id: "u:enhancer", name, s: pickSetup(sanitizeSettings(old)) }];
    if (storeSetups(next)) localStorage.setItem(MOVED_KEY, "1");
    return { setups: next, added: name };
  } catch (err) {
    console.warn("Notes Enhancer settings could not be read.", err);
    return { setups, added: null };
  }
}

const $ = (sel) => document.querySelector(sel);
/** app: { settings(): the current ones, update(settings): use these }. Returns { sync } for when settings change. */
export function setupControls(app) {
  const old = bringOverEnhancer(loadSetups());
  let setups = old.setups;
  const allSetups = () => [...BUILT_IN_SETUPS, ...setups];
  const setupById = (id) => allSetups().find((x) => x.id === id) || null;
  let activeSetup = null; // the setup picked last: it stays shown while the settings still match it
  let setupUndo = null;
  /** Whether the settings now are what setup x sets (custom-grid fields only count on a custom grid). */
  function setupMatches(x, s = app.settings()) {
    const custom = (x.s.presetId ?? s.presetId) === "custom";
    return Object.entries(x.s).every(([k, v]) => (!custom && ["rows", "cols", "orientation", "order"].includes(k)) || sameValue(s[k], v));
  }
  function shownSetup() {
    if (activeSetup && setupById(activeSetup) && setupMatches(setupById(activeSetup))) return setupById(activeSetup);
    // the student's own setups fix every setting, so one that matches says more than a built-in that sets only a few
    return [...setups, ...BUILT_IN_SETUPS].find((x) => setupMatches(x)) || null;
  }

  function renderSetups() {
    const sel = $("#setup-select");
    const group = (label, list) => {
      const g = document.createElement("optgroup");
      g.label = label;
      g.append(...list.map((x) => new Option(x.name, x.id)));
      return g;
    };
    sel.replaceChildren(new Option("Current settings", ""), group("Built in", BUILT_IN_SETUPS), ...(setups.length ? [group("Yours", setups)] : []));
    syncSetups();
  }
  function syncSetups() {
    const shown = shownSetup();
    $("#setup-select").value = shown?.id || "";
    const mine = shown && !shown.id.startsWith("b:");
    const name = cleanSetupName($("#setup-name").value);
    $("#setup-rename").disabled = !mine || !name || name === shown.name;
    $("#setup-delete").disabled = !mine;
    const why = shown && !mine ? "Built-in setups can't be changed" : "Pick one of your setups first";
    $("#setup-rename").title = mine ? `Rename “${shown.name}” to the name typed above` : why;
    $("#setup-delete").title = mine ? `Delete “${shown.name}”` : why;
  }
  /** A message under the setups, with Undo when there is something to take back. */
  function setupHint(text, undo = null) {
    setupUndo = undo;
    $("#setup-msg").textContent = text;
    $("#setup-undo").hidden = !undo;
    $("#setup-hint").hidden = !text;
  }

  function applySetup(id) {
    const x = setupById(id);
    if (!x) return;
    const before = { ...app.settings(), filters: [...app.settings().filters] };
    const next = sanitizeSettings({ ...app.settings(), ...x.s });
    if (next.presetId !== "custom") next.lastPresetId = next.presetId;
    activeSetup = id;
    app.update(next);
    setupHint(`Using “${x.name}”.`, () => { activeSetup = null; app.update(before); setupHint(""); });
  }

  function saveSetup() {
    const input = $("#setup-name");
    const name = cleanSetupName(input.value);
    if (!name) { setupHint("Type a name for this setup first."); input.focus(); return; }
    if (BUILT_IN_SETUPS.some((b) => sameName(b.name, name))) { setupHint(`“${name}” is a built-in setup. Pick another name.`); return; }
    const old = setups.find((x) => sameName(x.name, name));
    if (!old && setups.length >= MAX_SETUPS) { setupHint(`You can keep ${MAX_SETUPS} setups. Delete one to save another.`); return; }
    const prev = setups.map((x) => ({ ...x }));
    const s = pickSetup(app.settings());
    if (old) setups = setups.map((x) => (x === old ? { ...x, name, s } : x));
    else setups = [...setups, { id: `u:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 6)}`, name, s }];
    activeSetup = old?.id || setups[setups.length - 1].id;
    const ok = storeSetups(setups);
    input.value = "";
    renderSetups();
    setupHint(ok ? `${old ? "Updated" : "Saved"} “${name}”.` : "Saved for now, but this browser won't keep it after you leave.", ok ? () => { setups = prev; storeSetups(setups); renderSetups(); setupHint(""); } : null);
  }

  function renameSetup() {
    const x = shownSetup();
    const name = cleanSetupName($("#setup-name").value);
    if (!x || x.id.startsWith("b:") || !name) return;
    if (allSetups().some((o) => o !== x && sameName(o.name, name))) { setupHint(`There is already a setup called “${name}”.`); return; }
    const oldName = x.name;
    setups = setups.map((o) => (o === x ? { ...o, name } : o));
    activeSetup = x.id;
    storeSetups(setups);
    $("#setup-name").value = "";
    renderSetups();
    setupHint(`Renamed “${oldName}” to “${name}”.`, () => { setups = setups.map((o) => (o.id === x.id ? { ...o, name: oldName } : o)); storeSetups(setups); renderSetups(); setupHint(""); });
  }

  function deleteSetup() {
    const x = shownSetup();
    if (!x || x.id.startsWith("b:")) return;
    const at = setups.indexOf(x);
    setups = setups.filter((o) => o !== x);
    if (activeSetup === x.id) activeSetup = null;
    storeSetups(setups);
    renderSetups();
    setupHint(`Deleted “${x.name}”. Your settings stay as they are.`, () => { setups = [...setups.slice(0, at), x, ...setups.slice(at)]; activeSetup = x.id; storeSetups(setups); renderSetups(); setupHint(""); });
  }

  function bindSetups() {
    renderSetups();
    $("#setup-select").onchange = (e) => {
      if (e.target.value) applySetup(e.target.value);
      else syncSetups(); // "Current settings" is not something to switch to
    };
    $("#setup-save").onclick = saveSetup;
    $("#setup-name").oninput = syncSetups;
    $("#setup-name").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); saveSetup(); } };
    $("#setup-rename").onclick = renameSetup;
    $("#setup-delete").onclick = deleteSetup;
    $("#setup-undo").onclick = () => { const u = setupUndo; setupUndo = null; u?.(); };
    // another tab changed the setups: show the same list here
    addEventListener("storage", (e) => { if (e.key === SETUP_KEY) { setups = loadSetups(); renderSetups(); } });
  }

  /** Every setting as on a first visit, except what a sheet costs. Pages, edits and logo masks stay. */
  function restoreDefaults() {
    const before = { ...app.settings(), filters: [...app.settings().filters] }, { costPerPage, currency } = before;
    activeSetup = null;
    app.update({ ...sanitizeSettings({}), costPerPage, currency });
    setupHint("Settings are back to their defaults.", () => { app.update(before); setupHint(""); });
  }
  $("#setup-defaults").onclick = restoreDefaults;

  bindSetups();
  if (old.added) setupHint(`Your Notes Enhancer settings are here as a setup: “${old.added}”.`);
  return { sync: syncSetups };
}

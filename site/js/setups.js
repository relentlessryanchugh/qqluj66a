// Saved setups: the built-in ones, the student's own, and their controls.
// A setup is a named set of settings: style, layout, numbers and sharpness (not the price per page). Built-in ones
// set only what their name promises; the student's own keep everything, in localStorage["setups.v1"].
import { fromEnhancer } from "./old-settings.js?v=81f1a491c7";
import { setupCard } from "./setup-cards.js?v=81f1a491c7";
import { presetById } from "./layout.js?v=81f1a491c7";
import { sanitizeSettings } from "./settings.js?v=81f1a491c7";

export const SETUP_KEY = "setups.v1";
export const MAX_SETUPS = 20;
const SETUP_FIELDS = ["booklet", "bookletPrint", "filters", "invert", "preserve", "weight", "paper", "presetId", "rows", "cols", "orientation", "margin", "gap", "order", "dpi", "quality", "tune", "paperStyle", "separator", "cutLines", "pageNumbers", "pageNumberStyle", "notesFillStyle", "showNotesHeader", "slideNumbers", "slideNumStart", "slideNumPos", "slideNumStyle"];
const COLOR = { filters: ["posterize"], invert: "auto", preserve: true, weight: "standard" };
// name: what a saved setup may not be called; title and note: what its card says
export const BUILT_IN_SETUPS = [
  { id: "b:1up", name: "Full page", title: "Full page", note: "1 big slide, in colour", s: { ...COLOR, booklet: false, presetId: "1s-full-landscape" } },
  { id: "b:4up", name: "Everyday", title: "Everyday", note: "4 slides, in colour", s: { ...COLOR, booklet: false, presetId: "4s-across-grid" } },
  { id: "b:3up", name: "3-up with ruled lines", title: "Room for notes", note: "3 slides, ruled lines", s: { filters: ["posterize"], invert: "auto", preserve: true, booklet: false, presetId: "3s-wide-side-notes", notesFillStyle: "ruled", showNotesHeader: true, margin: 7.5, slideNumbers: true, slideNumStyle: "pill", slideNumPos: "tl" } },
  { id: "b:8up", name: "8-up revision", title: "Save paper", note: "8 slides, in grey", s: { filters: ["posterize", "grayscale"], invert: "auto", preserve: true, booklet: false, presetId: "8s-portrait-4x2", margin: 5, cutLines: false, pageNumbers: true, slideNumbers: true, slideNumStyle: "pill", slideNumPos: "br" } },
  { id: "b:fold", name: "Booklet", title: "Booklet", note: "Both sides, then fold", s: { ...COLOR, booklet: true, presetId: "2s-stacked-center" } },
  { id: "b:ink", name: "Max ink saving", title: "Least ink", note: "Pure black and white", s: { filters: ["posterize", "grayscale", "threshold"], invert: "auto", preserve: true, weight: "fine" } },
];
// names built-in setups have had from the start; one a student gave a setup before a newer built-in took it stays theirs
const OLD_NAMES = ["3-up with ruled lines", "8-up revision", "Max ink saving"];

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
    if (!name || !x.s || typeof x.s !== "object" || out.some((o) => sameName(o.name, name)) || OLD_NAMES.some((b) => sameName(b, name))) continue;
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
/**
 * What a ready setup makes of the settings now. Trying one after another leaves nothing of the last one behind: while
 * the settings are still what it made, a setup with a layout starts from the ones before it. trial: { base, made } or null.
 */
export function withSetup(x, now, trial) {
  const base = trial && x.s.presetId && sameSettings(now, trial.made) ? trial.base : now;
  const next = sanitizeSettings({ ...base, ...x.s, costPerPage: now.costPerPage, currency: now.currency });
  if (next.presetId !== "custom") {
    next.lastPresetId = next.presetId;
    if (x.s.presetId && next.presetFilter !== "all") next.presetFilter = String(presetById(next.presetId).slides); // Layout opens on its cards
  }
  return { base: trial && sameSettings(now, trial.made) ? trial.base : now, made: next };
}
const LOOKS = ["costPerPage", "currency", "presetFilter", "lastPresetId", "advanced"]; // these change nothing on paper
const sameSettings = (a, b) => Object.keys({ ...a, ...b }).every((k) => LOOKS.includes(k) || sameValue(a[k], b[k]));

/**
 * app: { settings(): the current ones, update(settings): use these, deck(): { aspect, pages } of what will print,
 *   picked(): one was chosen, now(): the current settings in a few words }.
 * Returns { sync } for when settings or pages change.
 */
export function setupControls(app) {
  const old = bringOverEnhancer(loadSetups());
  let setups = old.setups;
  const allSetups = () => [...BUILT_IN_SETUPS, ...setups];
  const setupById = (id) => allSetups().find((x) => x.id === id) || null;
  let activeSetup = null; // the setup picked last: it stays shown while the settings still match it
  let setupUndo = null;
  let trial = null; // the settings before the first ready setup was tried, and the ones the last one made
  let drawn = "";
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
    drawn = "";
    syncSetups();
  }
  /** Draw the cards again when what they show has changed: the pages, or a setting that a setup leaves alone. */
  function drawCards() {
    const s = app.settings(), deck = app.deck();
    const key = JSON.stringify([pickSetup(s), deck, setups.map((x) => [x.id, x.name])]);
    if (key === drawn) return;
    drawn = key;
    const focus = document.activeElement?.closest?.("[data-setup]")?.dataset.setup;
    const card = (x) => setupCard(x, withSetup(x, s, trial).made, deck);
    $("#setup-cards").replaceChildren(...BUILT_IN_SETUPS.map(card));
    $("#setup-mine").replaceChildren(...setups.map(card));
    $("#setup-yours").hidden = !setups.length;
    if (focus) document.querySelector(`[data-setup="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }
  function syncSetups() {
    drawCards();
    const shown = shownSetup();
    for (const b of document.querySelectorAll("[data-setup]")) b.setAttribute("aria-pressed", String(b.dataset.setup === shown?.id));
    $("#quick-now").textContent = shown ? "" : `Now: your own mix, ${app.now()}`;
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
    const was = trial;
    trial = withSetup(x, before, trial);
    activeSetup = id;
    app.update(trial.made);
    app.picked();
    setupHint(`Using “${x.title || x.name}”.`, () => { activeSetup = null; trial = was; app.update(before); setupHint(""); });
  }

  function saveSetup() {
    const input = $("#setup-name");
    const name = cleanSetupName(input.value);
    if (!name) { setupHint("Type a name for this setup first."); input.focus(); return; }
    if (BUILT_IN_SETUPS.some((b) => sameName(b.name, name) || sameName(b.title, name))) { setupHint(`“${name}” is a ready setup. Pick another name.`); return; }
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
    $('[data-panel="quick"]').addEventListener("click", (e) => { const id = e.target.closest("[data-setup]")?.dataset.setup; if (id) applySetup(id); });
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
    activeSetup = trial = null;
    app.update({ ...sanitizeSettings({}), costPerPage, currency });
    setupHint("Settings are back to their defaults.", () => { app.update(before); setupHint(""); });
  }
  $("#setup-defaults").onclick = restoreDefaults;

  bindSetups();
  if (old.added) setupHint(`Your Notes Enhancer settings are here as a setup: “${old.added}”.`);
  return { sync: syncSetups };
}

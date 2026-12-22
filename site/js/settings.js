// The settings of the print page: what they are to begin with, and reading, checking and saving them.
import { INK_WINDOW, TUNE_DEFAULT, TUNE_RANGE } from "./filters.js?v=f2d057716d";
import { BOOKLET_PRINT } from "./booklet.js?v=f2d057716d";
import { DEFAULT_PRESET, GAP_MM, MARGIN_MM, NOTE_FILLS, NUM_CORNERS, NUM_STYLES, PAPER, PRESETS, PRESET_FILTERS, PRINT_PRESETS, QUALITIES, presetById, snapDpi } from "./layout.js?v=f2d057716d";
import { migrateLayout, migratePreset } from "./old-settings.js?v=f2d057716d";
import { PAPER_STYLES, SEPARATORS } from "./sheet-styles.js?v=f2d057716d";

const PRESET_IDS = PRINT_PRESETS.map((p) => p.id);
// v2 adds the slide number options. A v1 save is read once, checked and copied to v2; v1 itself is left as it was.
export const STORE_KEY = "settings.v2";
const V1_KEY = "settings.v1";
export const FILTER_ORDER = ["invert", "posterize", "grayscale", "threshold"];
export const STYLE_FILTERS = FILTER_ORDER.filter((f) => f !== "invert");
const INVERT_MODES = ["auto", "off", "all"];
const DEFAULTS = {
  filters: [...PRESETS.color.filters], invert: "auto", preserve: true, weight: "standard",
  paper: "a4", presetFilter: "all", presetId: DEFAULT_PRESET, lastPresetId: DEFAULT_PRESET, rows: 2, cols: 3, orientation: "landscape", margin: 5, order: "horizontal",
  dpi: 200, quality: "high", tune: { ...TUNE_DEFAULT }, cutLines: false, pageNumbers: false,
  advanced: false, gap: null, paperStyle: "blank", separator: "none", pageNumberStyle: "of", // gap: mm, or null for the layout's own
  notesFillStyle: "ruled", showNotesHeader: true, costPerPage: 2, currency: "₹",
  slideNumbers: false, slideNumStart: 1, slideNumPos: "br", slideNumStyle: "pill",
  booklet: false, bookletPrint: "both", // both sides at once, or one side at a time
};
export const CURRENCIES = ["₹", "$", "€", "£", "Rs"];

export function loadSettings() {
  let saved = {}, migrate = false;
  try {
    const v2 = localStorage.getItem(STORE_KEY);
    if (v2 === null) {
      const v1 = localStorage.getItem(V1_KEY);
      migrate = v1 !== null;
      saved = JSON.parse(v1 || "{}");
    } else saved = JSON.parse(v2);
  } catch (err) {
    console.warn("Saved settings could not be read; using defaults.", err);
  }
  const s = sanitizeSettings(saved);
  if (migrate) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch (err) { console.warn("Settings could not be moved to v2.", err); }
  }
  return s;
}

/** Saved settings come from storage anyone can edit: keep each valid value, default the rest. */
export function sanitizeSettings(saved) {
  const raw = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  const mid = { ...raw, ...migrateLayout(raw) };
  const s = { ...mid, ...migratePreset(mid) };
  const oneOf = (v, allowed) => (allowed.includes(v) ? v : undefined);
  const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : undefined);
  const num = (v, lo, hi) => (typeof v === "number" && v >= lo && v <= hi ? v : undefined);
  const bool = (v) => (typeof v === "boolean" ? v : undefined);
  const clean = {
    filters: Array.isArray(s.filters) && s.filters.every((f) => FILTER_ORDER.includes(f)) ? STYLE_FILTERS.filter((f) => s.filters.includes(f)) : undefined,
    // older saves kept invert inside filters
    invert: oneOf(s.invert, INVERT_MODES) ?? (Array.isArray(s.filters) ? (s.filters.includes("invert") ? "auto" : "off") : undefined),
    preserve: bool(s.preserve),
    // "ink" is the name of the weight in older saves, when it only worked in Black & White
    weight: oneOf(s.weight, Object.keys(INK_WINDOW)) ?? (Array.isArray(s.filters) && s.filters.includes("threshold") ? oneOf(s.ink, Object.keys(INK_WINDOW)) : undefined),
    paper: oneOf(s.paper, Object.keys(PAPER)),
    presetFilter: oneOf(s.presetFilter, PRESET_FILTERS),
    presetId: oneOf(s.presetId, [...PRESET_IDS, "custom"]),
    lastPresetId: oneOf(s.lastPresetId, PRESET_IDS),
    rows: int(s.rows, 1, 8),
    cols: int(s.cols, 1, 8),
    orientation: oneOf(s.orientation, ["portrait", "landscape"]),
    margin: typeof s.margin === "number" && s.margin >= 0 && s.margin <= MARGIN_MM[1] ? Math.max(MARGIN_MM[0], s.margin) : undefined, // was 2.5 mm at least
    // a margin or grid of one's own was always in view before there was an Advanced tab
    advanced: bool(s.advanced) ?? ((typeof s.margin === "number" && s.margin !== DEFAULTS.margin) || s.presetId === "custom" ? true : undefined),
    gap: s.gap === null ? null : num(s.gap, ...GAP_MM),
    paperStyle: oneOf(s.paperStyle, PAPER_STYLES.map((x) => x.id)),
    separator: oneOf(s.separator, SEPARATORS.map((x) => x.id)),
    pageNumberStyle: oneOf(s.pageNumberStyle, ["of", "plain"]),
    order: oneOf(s.order, ["horizontal", "vertical"]),
    // older saves held a 100–300 slider value: it becomes the nearest of 150, 200 and 300
    dpi: typeof s.dpi === "number" && Number.isFinite(s.dpi) ? snapDpi(s.dpi) : undefined,
    quality: oneOf(s.quality, QUALITIES),
    tune: cleanTune(s.tune),
    cutLines: bool(s.cutLines),
    pageNumbers: bool(s.pageNumbers),
    notesFillStyle: oneOf(s.notesFillStyle, NOTE_FILLS),
    showNotesHeader: bool(s.showNotesHeader),
    costPerPage: num(s.costPerPage, 0, 1000),
    currency: oneOf(s.currency, CURRENCIES),
    slideNumbers: bool(s.slideNumbers),
    slideNumStart: int(s.slideNumStart, 0, 9999),
    slideNumPos: oneOf(s.slideNumPos, NUM_CORNERS),
    slideNumStyle: oneOf(s.slideNumStyle, NUM_STYLES),
    booklet: bool(s.booklet),
    bookletPrint: oneOf(s.bookletPrint, BOOKLET_PRINT),
  };
  // a custom grid is only kept whole: one bad dimension resets it
  if (clean.rows === undefined || clean.cols === undefined) { clean.rows = clean.cols = undefined; if (clean.presetId === "custom") clean.presetId = undefined; }
  const out = { ...DEFAULTS, filters: [...DEFAULTS.filters], tune: { ...DEFAULTS.tune } };
  for (const [k, v] of Object.entries(clean)) if (v !== undefined) out[k] = v;
  // the filter always shows the chosen layout: Custom goes with the Custom pill, a preset with All or its own count
  if (out.presetId === "custom") out.presetFilter = "custom";
  else {
    const p = presetById(out.presetId);
    if (out.presetFilter === "custom" || (out.presetFilter !== "all" && String(p.slides) !== out.presetFilter)) out.presetFilter = "all";
    out.orientation = p.orientation;
    out.order = p.order === "down" ? "vertical" : "horizontal";
  }
  return out;
}
/** Fine-tune values, each a whole number within its range; anything else is 0. */
function cleanTune(t) {
  if (!t || typeof t !== "object" || Array.isArray(t)) return undefined;
  const out = {};
  for (const [k, [lo, hi]] of Object.entries(TUNE_RANGE)) out[k] = Number.isInteger(t[k]) && t[k] >= lo && t[k] <= hi ? t[k] : 0;
  return out;
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(settings));
  } catch (err) {
    console.warn("Settings could not be saved (storage unavailable or full).", err);
  }
}

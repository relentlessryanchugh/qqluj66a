// Settings saved by earlier versions of the page, turned into what app.js uses now.
/** The wireframe cards of the first card picker (1–4 per sheet), as presets of the catalog. */
const OLD_CARDS = {
  "p1-center": "1s-classic-center", "p1-notes-below": "1s-top-rounded", "p1-lines-below": "1s-mid-rounded", "p1-notes-above": "1s-bottom-notes", "p1-notes-right": "1s-top-rounded",
  "l1-center": "1s-full-landscape", "l1-lines-below": "1s-top-notes", "l1-notes-right": "1s-top-notes", "l1-notes-left": "1s-top-notes",
  "p2-stacked": "2s-stacked-center", "p2-lines-below": "2s-top-rounded", "p2-lines-above": "2s-bottom-sharp", "p2-pair-notes": "2s-wide-notes", "p2-practice": "2s-top-rounded",
  "l2-notes-right": "2s-side-notes", "l2-notes-left": "2s-left-sharp-notes", "l2-side": "2s-side-by-side", "l2-side-notes-below": "2s-row-combined",
  "p3-stacked": "3s-3-slide-classic", "p3-strip-right": "3s-margin-notes", "p3-strip-left": "3s-left-margin", "p3-notes-right": "3s-margin-notes",
  "l3-notes-right": "3s-wide-side-notes", "l3-row": "3s-3-col-strip", "l3-row-notes-below": "3s-row-notes",
  "p4-2x2": "4s-portrait-2x2", "p4-2x2-lines": "4s-2x2-rounded", "p4-2x2-lines-col": "4s-down-rounded", "p4-stacked": "4s-4-stacked", "p4-notes-right": "4s-side-notes", "p4-notes-left": "4s-left-sharp",
  "l4-2x2": "4s-across-grid", "l4-2x2-col": "4s-down-grid", "l4-2x2-lines": "4s-across-notes", "l4-2x2-lines-col": "4s-down-sharp", "l4-notes-right": "4s-cornell-column",
};
/** The card each count and orientation showed first. */
const OLD_FIRST = { "1-portrait": "p1-center", "1-landscape": "l1-center", "2-portrait": "p2-stacked", "2-landscape": "l2-notes-right", "3-portrait": "p3-stacked", "3-landscape": "l3-notes-right", "4-portrait": "p4-2x2", "4-landscape": "l4-2x2" };

/** Saves from the first card picker (a count, a card per count and orientation, notesFill) become a preset. */
export function migratePreset(s) {
  if (s.presetId !== undefined || s.perPage === undefined) return {};
  const out = {};
  if (typeof s.notesFill === "string") out.notesFillStyle = s.notesFill;
  if (typeof s.notesHeader === "boolean") out.showNotesHeader = s.notesHeader;
  const orient = s.orientation === "landscape" ? "landscape" : "portrait";
  const per = String(s.perPage);
  let id = null;
  if (per === "custom") return { ...out, presetId: "custom", presetFilter: "custom" };
  if (["1", "2", "3", "4"].includes(per)) {
    const key = `${per}-${orient}`;
    const card = s.templates && typeof s.templates === "object" && typeof s.templates[key] === "string" && Object.hasOwn(OLD_CARDS, s.templates[key]) ? s.templates[key] : OLD_FIRST[key];
    id = OLD_CARDS[card];
  } else if (per === "6") id = orient === "landscape" ? "6s-landscape-2x3" : s.order === "vertical" ? "6s-down-3x2" : "6s-across-3x2";
  else if (per === "8") id = orient === "landscape" ? "8s-landscape-2x4" : s.order === "vertical" ? "8s-down-4x2" : "8s-portrait-4x2";
  if (!id) return out;
  return { ...out, presetId: id, lastPresetId: id, presetFilter: "all" };
}

/** Saves from before the layout cards: grid chips, Note-Taking and Question Practice become a count and a card. */
export function migrateLayout(s) {
  if (s.perPage !== undefined || s.presetId !== undefined) return {};
  if (s.layoutMode === "notes") {
    const n = s.notesPer === 4 ? 4 : 3;
    return { perPage: String(n), orientation: "portrait", templates: { [`${n}-portrait`]: n === 4 ? "p4-notes-right" : "p3-notes-right" }, notesFill: s.noteStyle === "dots" ? "dots" : "ruled" };
  }
  if (s.layoutMode === "practice") {
    if (s.practicePer !== 4) return { perPage: "2", orientation: "portrait", templates: { "2-portrait": "p2-practice" }, notesFill: "blank" };
    return { perPage: "4", orientation: "portrait", templates: { "4-portrait": s.order === "vertical" ? "p4-2x2-lines-col" : "p4-2x2-lines" }, notesFill: "blank" };
  }
  const OLD = { 1: "1", 2: "2", 3: "3", 4: "4", "4g": "4", 6: "6", 8: "8", custom: "custom" };
  const perPage = typeof s.layout === "string" && Object.hasOwn(OLD, s.layout) ? OLD[s.layout] : null;
  if (!perPage) return {};
  const out = { perPage };
  if (s.layout === "4" && s.orientation !== "landscape") out.templates = { "4-portrait": "p4-stacked" };
  return out;
}

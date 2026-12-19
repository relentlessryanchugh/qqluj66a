// Saved setups: the built-in ones and what a setup holds.
// A setup is a named set of settings: style, layout, numbers and sharpness (not the price per page). Built-in ones
// set only what their name promises; the student's own keep everything, in localStorage["setups.v1"].
export const SETUP_KEY = "setups.v1";
export const MAX_SETUPS = 20;
const SETUP_FIELDS = ["filters", "invert", "preserve", "weight", "paper", "presetId", "rows", "cols", "orientation", "margin", "gap", "order", "dpi", "quality", "tune", "paperStyle", "separator", "cutLines", "pageNumbers", "pageNumberStyle", "notesFillStyle", "showNotesHeader", "slideNumbers", "slideNumStart", "slideNumPos", "slideNumStyle"];
export const BUILT_IN_SETUPS = [
  { id: "b:8up", name: "8-up revision", s: { filters: ["posterize", "grayscale"], invert: "auto", preserve: true, presetId: "8s-portrait-4x2", margin: 5, cutLines: false, pageNumbers: true, slideNumbers: true, slideNumStyle: "pill", slideNumPos: "br" } },
  { id: "b:3up", name: "3-up with ruled lines", s: { filters: ["posterize"], invert: "auto", preserve: true, presetId: "3s-wide-side-notes", notesFillStyle: "ruled", showNotesHeader: true, margin: 7.5, slideNumbers: true, slideNumStyle: "pill", slideNumPos: "tl" } },
  { id: "b:ink", name: "Max ink saving", s: { filters: ["posterize", "grayscale", "threshold"], invert: "auto", preserve: true, weight: "fine" } },
];

export const cleanSetupName = (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 40) : "");
export const sameName = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
export const pickSetup = (s) => Object.fromEntries(SETUP_FIELDS.map((k) => [k, Array.isArray(s[k]) ? [...s[k]] : s[k]]));
export const sameValue = (a, b) => (Array.isArray(a) ? Array.isArray(b) && a.join() === b.join()
  : a && typeof a === "object" ? !!b && typeof b === "object" && Object.keys({ ...a, ...b }).every((k) => a[k] === b[k]) : a === b);

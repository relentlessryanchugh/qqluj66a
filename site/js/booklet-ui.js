// Booklet printing on the page: the switch, how it will be printed, the drawing of the first sheet, and the steps
// to print, fold and staple it. Which page goes where is worked out in booklet.js.
import { BOOKLET_PRINT, THICK_BOOKLET, paperSheets, printSides, printedSides } from "./booklet.js?v=2901f5fc95";
import { sheetNodes, svgEl } from "./sheet-ui.js?v=2901f5fc95";

const $ = (sel) => document.querySelector(sel);
const steps = () => document.querySelectorAll("#booklet-print [data-print]");

/** set(patch) changes settings. */
export function bindBooklet(set) {
  $("#booklet").onchange = (e) => set({ booklet: e.target.checked });
  steps().forEach((b) => { b.onclick = () => set({ bookletPrint: b.dataset.print }); });
}

const range = (a, z) => (a === z ? `page ${a}` : `pages ${a}–${z}`);

/** Show the settings in the controls, and the steps for a booklet of n pages. */
export function syncBooklet(s, n) {
  $("#booklet").checked = s.booklet;
  $("#booklet-how").hidden = !s.booklet;
  $("#orient-row").hidden = s.booklet; // a booklet page is always upright
  $("#page-numbers-text").textContent = s.booklet ? "Page numbers" : "Sheet numbers";
  if (!s.booklet) return;
  const how = BOOKLET_PRINT.includes(s.bookletPrint) ? s.bookletPrint : "both";
  steps().forEach((b) => b.setAttribute("aria-checked", String(b.dataset.print === how)));
  const sheets = paperSheets(n, true), sides = printedSides(n, true);
  $("#fold-print").textContent = how === "both" ? "Print on both sides and choose “Flip on short edge”."
    : sides < 2 ? "Print the PDF."
    : `Print ${range(1, sheets)} of the PDF. Put the printed paper back in to print on its empty side, then print ${range(sheets + 1, sides)}. Try one sheet first, because printers turn paper differently.`;
  $("#fold-fold").textContent = sheets > 1 ? "Keep the sheets in order and fold them together, with your first slide on the outside." : "Fold the sheet in half, with your first slide on the outside.";
  $("#fold-staple").hidden = sheets < 2;
  $("#fold-thick").hidden = sheets <= THICK_BOOKLET;
  $("#fold-thick").textContent = `${sheets} sheets are hard to fold together. Put more slides on a page, or print the slides as two booklets.`;
}

/** The front of the first sheet: the cover on the right and the back of the booklet on the left. slides: how many print. */
export function bookletNodes(g, aspect, slides) {
  const [W, H] = g.paper, pages = Math.max(1, Math.ceil(slides / g.per)), [front] = printSides(pages, g);
  const halves = front.halves.map(({ page, x }) => {
    const half = svgEl("g", { transform: `translate(${x} 0)` });
    half.append(...sheetNodes(g, aspect, page === null ? { empty: true } : { first: page * g.per, count: slides ? Math.min(g.per, slides - page * g.per) : g.per }));
    return half;
  });
  return [...halves, svgEl("line", { class: "sheet-foldline", x1: W / 2, y1: 0, x2: W / 2, y2: H, "stroke-width": 1.5, "stroke-dasharray": "2 5", "stroke-linecap": "round", "vector-effect": "non-scaling-stroke" })];
}

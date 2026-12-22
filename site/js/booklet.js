// Booklet printing: which booklet pages go on which side of which sheet. Pure, and free of imports.
// A booklet page is half a landscape sheet. The sheets are printed on both sides, stacked and folded together, so
// the first and the last page share a sheet, the pages in the middle of the book share another, and blank pages at
// the end fill the book up to a whole number of sheets.

/** How the back of each sheet is printed: by the printer, or by putting the sheets in again. */
export const BOOKLET_PRINT = ["both", "one"];
/** More sheets than this are hard to fold together and to staple. */
export const THICK_BOOKLET = 15;

/** Sheets of paper for n pages: four booklet pages on each, or one ordinary page. */
export const paperSheets = (n, booklet) => (booklet ? Math.ceil(n / 4) : n);
/** Printed sides of n pages. A single booklet page leaves the back of its sheet empty, so that side is not there. */
export const printedSides = (n, booklet) => (booklet && n > 1 ? 2 * paperSheets(n, true) : n);

/**
 * The printed sides for n pages, in the order they are in the PDF: { sheet, back, halves: [{ page, x }] }.
 * g: from resolveLayout. page: 0-based, or null for one of the blank pages at the end. x: where it starts on the
 * paper, in points. For a printer that prints one side at a time every front comes before the first back.
 */
export function printSides(n, g) {
  if (!g.booklet) return Array.from({ length: n }, (_, page) => ({ sheet: page, back: false, halves: [{ page, x: 0 }] }));
  const sheets = paperSheets(n, true), last = sheets * 4 - 1, page = (p) => (p < n ? p : null);
  const side = (sheet, back, left, right) => ({ sheet, back, halves: [{ page: page(left), x: 0 }, { page: page(right), x: g.paper[0] / 2 }] });
  const fronts = [], backs = [];
  for (let i = 0; i < sheets; i++) {
    fronts.push(side(i, false, last - 2 * i, 2 * i));
    backs.push(side(i, true, 2 * i + 1, last - 2 * i - 1));
  }
  const all = g.booklet === "one" ? [...fronts, ...backs] : fronts.flatMap((f, i) => [f, backs[i]]);
  return all.filter((s) => s.halves.some((h) => h.page !== null));
}

/** The side booklet page p (0-based) is printed on: its index in sides. */
export const sideWith = (sides, p) => sides.findIndex((s) => s.halves.some((h) => h.page === p));
/** The first page, in reading order, of a side. */
export const firstPage = (side) => Math.min(...side.halves.filter((h) => h.page !== null).map((h) => h.page));

/** A shape (see layout.js) moved dx points to the right. */
export const moved = (d, dx) => (!dx ? d : d.t === "line" ? { ...d, x1: d.x1 + dx, x2: d.x2 + dx } : { ...d, x: d.x + dx });

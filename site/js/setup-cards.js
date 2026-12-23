// The cards under Quick: a ready or saved setup, drawn as the sheet it makes from the pages that are open.
import { paperSheets } from "./booklet.js?v=81f1a491c7";
import { resolveLayout } from "./layout.js?v=81f1a491c7";
import { sheetNodes, svgEl } from "./sheet-ui.js?v=81f1a491c7";

const span = (cls, text) => { const n = document.createElement("span"); n.className = cls; n.textContent = text; return n; };

/** How many sheets of paper n pages take with these settings. */
export function sheetsWith(s, n) {
  const g = resolveLayout(s);
  return paperSheets(Math.ceil(n / g.per), g.booklet);
}

/** x: the setup, s: every setting it leads to, deck: { aspect: a slide's width ÷ height, pages: how many will print }. */
export function setupCard(x, s, { aspect, pages }) {
  const b = document.createElement("button"), g = resolveLayout(s), n = sheetsWith(s, pages);
  b.type = "button";
  b.className = "quick-card";
  b.dataset.setup = x.id;
  const svg = svgEl("svg", { viewBox: `-8 -8 ${g.sheet[0] + 16} ${g.sheet[1] + 16}`, "aria-hidden": "true" });
  svg.replaceChildren(...sheetNodes(g, aspect, { mini: true }));
  const note = x.note || `${g.per} slide${g.per === 1 ? "" : "s"} per ${g.booklet ? "page, folded" : "sheet"}`;
  b.append(svg, span("quick-name", x.title || x.name), span("quick-note", note), span("quick-sheets", `${n} sheet${n === 1 ? "" : "s"}`));
  return b;
}

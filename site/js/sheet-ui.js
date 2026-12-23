// The sheet on screen: the outline drawing of a printed sheet, and the controls for its paper, lines, numbers,
// margin and gap. What is drawn comes from the same shapes as the PDF (layout.js, sheet-styles.js).
import { GAP_MM, MARGIN_MM, MM, NUM_CORNERS, cornerRadius, marginPt, placeOnSheet, resolveLayout, sheetDecor, slideNumberDecor } from "./layout.js?v=f1d9b556db";
import { PAPER_STYLES, SEPARATORS, paperShapes, sheetOver } from "./sheet-styles.js?v=f1d9b556db";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);
const SVG_NS = "http://www.w3.org/2000/svg";
export function svgEl(tag, attrs) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  return n;
}
/** A sheet's paper pattern, its hairlines and dots drawn heavier so they still show at this size. */
const paperNodes = (id, W, H, k = 3) => paperShapes(id, W, H).map((d) => svgEl("line", { class: "sheet-fill", x1: d.x1, y1: H - d.y1, x2: d.x2, y2: H - d.y2, "stroke-width": d.w * k, "stroke-dasharray": d.dash?.join(" "), "stroke-linecap": d.cap }));

/**
 * A sheet as SVG nodes, drawn from the very placement and shapes the PDF writer uses, so a card, the live preview
 * and the printed page always match. SVG is y-down: y becomes H - y. g: from resolveLayout.
 * mini: the small card version (the layout alone: no margin line, paper or lines between slides, every third note line).
 * first, count: the slides on it, when it is one page of a booklet; empty: a blank page at the end of one.
 */
export function sheetNodes(g, aspect, { mini = false, first = 0, count = g.per, empty = false } = {}) {
  const [W, H] = g.sheet;
  const px = (w) => ({ "stroke-width": w, "vector-effect": "non-scaling-stroke" });
  const nodes = [svgEl("rect", { class: "sheet-paper", x: 0, y: 0, width: W, height: H, rx: mini ? 14 : 3, ...px(mini ? 1 : 1.5) })];
  const line = (d) => svgEl("line", { class: d.fill ? "sheet-fill" : d.solid ? "sheet-line" : "sheet-decor", x1: d.x1, y1: H - d.y1, x2: d.x2, y2: H - d.y2, "stroke-dasharray": d.dash ? d.dash.join(" ") : null, "stroke-linecap": d.cap || null, ...px(d.cap ? (mini ? 1.6 : 2) : d.solid ? 1.5 : 1) });
  if (!mini) {
    const m = marginPt(g.marginMm);
    nodes.push(...paperNodes(g.paperStyle, W, H), svgEl("rect", { class: "sheet-margin", x: m, y: m, width: W - 2 * m, height: H - 2 * m, "stroke-dasharray": "6 5", ...px(1) }));
  }
  if (empty) {
    const t = svgEl("text", { class: "sheet-num", x: W / 2, y: H / 2, "text-anchor": "middle", "font-size": 22, "font-family": "system-ui" });
    t.textContent = "Blank";
    return [...nodes, t];
  }
  for (const d of sheetDecor(g, { mini })) {
    if (d.t === "rect") nodes.push(svgEl("rect", { class: `sheet-zone${d.bg ? " solid" : ""}`, x: d.x, y: H - d.y - d.h, width: d.w, height: d.h, rx: d.r || 0, ...px(mini ? 1 : 1.2) }));
    else if (d.t === "line") nodes.push(line(d));
    else if (d.t === "text" && !mini) { const t = svgEl("text", { class: "sheet-num", x: d.x, y: H - d.y, "font-size": 11, "font-family": "system-ui" }); t.textContent = d.text; nodes.push(t); }
  }
  const framed = !mini && (g.separator === "sharp" || g.separator === "rounded");
  for (let k = 0; k < count; k++) {
    const pl = placeOnSheet(k, aspect * 100, 100, g);
    nodes.push(svgEl("rect", { class: `sheet-slot${framed ? " framed" : ""}`, x: pl.x, y: H - pl.y - pl.height, width: pl.width, height: pl.height, rx: mini ? 6 : framed ? cornerRadius(pl, g) : 1.5, ...px(framed ? 1.5 : 1) }));
    const size = Math.min(mini ? 120 : 28, pl.height * 0.45, pl.width * 0.45);
    const t = svgEl("text", { class: "sheet-num", x: pl.x + pl.width / 2, y: H - pl.y - pl.height / 2 + size * 0.36, "text-anchor": "middle", "font-size": size, "font-family": "system-ui", "font-weight": mini ? 600 : null });
    t.textContent = String(first + k + 1);
    nodes.push(t);
    if (!mini && g.slideNums) {
      for (const d of slideNumberDecor(pl, g.slideNums.start + first + k, g.slideNums)) {
        if (d.t === "rect") nodes.push(svgEl("rect", { class: "sheet-badge", x: d.x, y: H - d.y - d.h, width: d.w, height: d.h, rx: d.r, ...px(1) }));
        else { const n = svgEl("text", { class: g.slideNums.style === "plain" ? "sheet-badge-num plain" : "sheet-badge-num", x: d.x, y: H - d.y, "font-size": d.size, "font-family": "Helvetica, Arial, sans-serif" }); n.textContent = d.text; nodes.push(n); }
      }
    }
  }
  if (!mini) nodes.push(...sheetOver(g).map(line));
  return nodes;
}

// ------------------------------------------------------------------ controls
/** A small picture of a choice: a true-to-scale corner of the paper, or two slides with what goes between them. */
function sample(kind, id) {
  const svg = svgEl("svg", { viewBox: "0 0 80 54", "aria-hidden": "true" });
  if (kind === "paperStyle") svg.append(...paperNodes(id, 80, 54, 2));
  else {
    const at = (y) => svgEl("rect", { class: `sample-slide ${id}`, x: 14, y, width: 52, height: 18, rx: id === "rounded" ? 5 : 0 });
    svg.append(at(6), at(30));
    if (id === "lines") svg.append(svgEl("line", { class: "sample-line", x1: 6, y1: 27, x2: 74, y2: 27 }));
  }
  return svg;
}

/** Build the two pickers and connect every control. set(patch) changes settings. */
export function bindSheetStyle(set) {
  for (const [box, key, list] of [["#paper-styles", "paperStyle", PAPER_STYLES], ["#separators", "separator", SEPARATORS]]) {
    $(box).replaceChildren(...list.map(({ id, label, note }) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.value = id;
      if (note) b.title = note;
      b.append(sample(key, id), label);
      b.onclick = () => set({ [key]: id });
      return b;
    }));
  }
  $$("#layout-mode [data-mode]").forEach((b) => { b.onclick = () => set({ advanced: b.dataset.mode === "advanced" }); });
  $("#margin").min = MARGIN_MM[0]; $("#margin").max = MARGIN_MM[1];
  $("#gap").min = GAP_MM[0]; $("#gap").max = GAP_MM[1];
  $("#margin").oninput = (e) => set({ margin: Number(e.target.value) });
  $("#gap").oninput = (e) => set({ gap: Number(e.target.value) });
  $("#gap-auto").onclick = () => { set({ gap: null }); $("#gap").focus(); };
  for (const [id, key] of [["#cut-lines", "cutLines"], ["#page-numbers", "pageNumbers"], ["#slide-numbers", "slideNumbers"]]) $(id).onchange = (e) => set({ [key]: e.target.checked });
  $("#num-start").oninput = (e) => {
    const v = Number(e.target.value);
    e.target.setCustomValidity(Number.isInteger(v) && v >= 0 && v <= 9999 ? "" : "Use a whole number from 0 to 9999.");
    if (e.target.value !== "" && !e.target.validationMessage) set({ slideNumStart: v });
  };
  $("#num-start").onchange = (e) => { if (e.target.validationMessage) e.target.reportValidity(); };
  $("#num-pos").onchange = (e) => set({ slideNumPos: NUM_CORNERS.includes(e.target.value) ? e.target.value : "br" });
  $$("#num-style [data-numstyle]").forEach((b) => { b.onclick = () => set({ slideNumStyle: b.dataset.numstyle }); });
  $$("#sheet-num-style [data-sheetnum]").forEach((b) => { b.onclick = () => set({ pageNumberStyle: b.dataset.sheetnum }); });
}

/** Show the settings in the controls. */
export function syncSheetStyle(s) {
  const check = (sel, on) => $$(sel).forEach((b) => b.setAttribute("aria-checked", String(on(b.dataset))));
  check("#paper-styles button", (d) => d.value === s.paperStyle);
  check("#separators button", (d) => d.value === s.separator);
  check("#layout-mode [data-mode]", (d) => (d.mode === "advanced") === s.advanced);
  check("#num-style [data-numstyle]", (d) => d.numstyle === s.slideNumStyle);
  check("#sheet-num-style [data-sheetnum]", (d) => d.sheetnum === s.pageNumberStyle);
  $("#advanced-opts").hidden = !s.advanced;
  $('#preset-filter [data-filter="custom"]').hidden = !s.advanced && s.presetFilter !== "custom"; // rows and columns of one's own
  const mm = (v) => `${Number(v).toFixed(1).replace(/\.0$/, "")} mm`;
  $("#margin").value = s.margin;
  $("#margin-out").textContent = `${mm(s.margin)} on every side`;
  const g = resolveLayout(s), one = !g.preset.cuts.length;
  $("#gap").disabled = one;
  $("#gap").value = s.gap ?? autoGap(g);
  $("#gap-out").textContent = one ? "Needs two or more slides per sheet" : s.gap === null ? "Automatic" : mm(s.gap);
  $("#gap-auto").hidden = one || s.gap === null;
  $("#separator-hint").hidden = !(one && s.separator === "lines");
  $("#cut-lines").checked = s.cutLines;
  $("#cut-lines").disabled = s.separator === "lines"; // the solid lines are in the same place
  $("#page-numbers").checked = s.pageNumbers;
  $("#sheet-num-style").hidden = !s.pageNumbers;
  $("#slide-numbers").checked = s.slideNumbers;
  $("#num-opts").hidden = !s.slideNumbers;
  if (document.activeElement !== $("#num-start")) $("#num-start").value = s.slideNumStart;
  $("#num-pos").value = s.slideNumPos;
}

/** The gap a layout has by itself, in mm: where the slider starts. */
function autoGap(g) {
  const [a, b] = [placeBox(g, 0), placeBox(g, 1)];
  return a && b ? Math.round(Math.max(b.x - a.x - a.w, a.y - b.y - b.h, 0) / MM) : 0;
}
const placeBox = (g, k) => (k < g.per ? placeOnSheet(k, 1, 1, g).box : null);

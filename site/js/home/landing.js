// The start page's pictures and demos. Everything shown is drawn here from the sample slides; no file is opened until
// the visitor chooses one or asks for the samples.
import { placeOnSheet, presetById, resolveLayout } from "../layout.js?v=7a88f67352";
import { sheetNodes, svgEl } from "../sheet-ui.js?v=7a88f67352";
import { slidingPill } from "../pill.js?v=7a88f67352";
import { DECK, slide } from "./slides.js?v=7a88f67352";

const $ = (id) => document.getElementById(id);
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const SPRING = "cubic-bezier(.22, .9, .3, 1.08)";
const PRINT = { color: "print color", gray: "print gray", bw: "print bw" };

// ------------------------------------------------------------------ a line to drag between the slide and its print
function swipe(box, name) {
  box.innerHTML = `<div class="swipe-slide"></div><div class="swipe-print"></div><div class="swipe-line"></div><span class="swipe-tag from">Your slide</span><span class="swipe-tag to">Your print</span><input type="range" min="0" max="100" value="46" aria-label="${name}">`;
  const input = box.querySelector("input");
  let frame = 0;
  const put = (v) => { box.style.setProperty("--p", `${v}%`); input.value = v; input.setAttribute("aria-valuetext", `${100 - Math.round(v)}% of the slide is shown as printed`); };
  input.addEventListener("input", () => { cancelAnimationFrame(frame); put(Number(input.value)); });
  return (i) => {
    box.querySelector(".swipe-slide").innerHTML = slide(i);
    box.querySelector(".swipe-print").innerHTML = slide(i, PRINT.color);
    cancelAnimationFrame(frame);
    if (calm.matches) return put(46);
    const start = performance.now();
    const step = (now) => {
      const k = Math.min(1, Math.max(0, (now - start) / 1300));
      put(100 - 54 * (1 - (1 - k) ** 3));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    put(100);
    frame = requestAnimationFrame(step);
  };
}
const HERO = [1, 0, 4, 2];
const showHero = swipe($("hero-swipe"), "Drag to compare the dark slide with its print");
function pickHero(i) {
  showHero(i);
  for (const b of $("hero-picks").children) b.setAttribute("aria-pressed", String(Number(b.dataset.i) === i));
}
$("hero-picks").innerHTML = HERO.map((i) => `<button type="button" data-i="${i}" aria-label="${DECK[i].name}">${slide(i)}</button>`).join("");
$("hero-picks").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) pickHero(Number(b.dataset.i)); });

// ------------------------------------------------------------------ a sheet with slides, from the site's own layouts
const LAYOUTS = { // slides per sheet: [slides only, with space for notes]
  1: ["1s-classic-center", "1s-top-rounded"], 2: ["2s-stacked-center", "2s-top-rounded"], 3: ["3s-3-slide-classic", "3s-margin-notes"],
  4: ["4s-portrait-2x2", "4s-side-notes"], 5: ["5s-5-stacked", "5s-side-notes"], 6: ["6s-across-3x2", "6s-across-notes"],
  7: ["7s-7-stacked", "7s-side-notes"], 8: ["8s-portrait-4x2", "8s-row-notes"], 9: ["9s-portrait-3x3", "9s-3x3-notes"],
};
const layoutOf = ({ per, note }) => resolveLayout({ paper: "a4", margin: 6, gap: null, notesFillStyle: note === "none" ? "blank" : note, showNotesHeader: true }, presetById(LAYOUTS[per][note === "none" ? 0 : 1]));

/** Draw the sheet to fit maxW by maxH. A slide that was on it already travels to its new place. */
function drawSheet(box, choice, ids, maxW, maxH, move = false) {
  const g = layoutOf(choice), [W, H] = g.sheet, h = Math.min(maxH, (maxW * H) / W);
  const before = new Map([...box.querySelectorAll(".on-sheet")].map((e) => [e.dataset.id, e.getBoundingClientRect()]));
  box.style.height = `${h}px`;
  box.style.width = `${(h * W) / H}px`;
  const lines = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  lines.append(...sheetNodes(g, 16 / 9, { count: 0 }));
  const slides = ids.slice(0, g.per).map((id, k) => {
    const p = placeOnSheet(k, 16, 9, g), e = document.createElement("div");
    e.className = "on-sheet";
    e.dataset.id = id;
    e.innerHTML = slide(id, PRINT.color);
    Object.assign(e.style, { left: `${(p.x / W) * 100}%`, top: `${((H - p.y - p.height) / H) * 100}%`, width: `${(p.width / W) * 100}%`, height: `${(p.height / H) * 100}%` });
    return e;
  });
  box.replaceChildren(lines, ...slides);
  if (!move || calm.matches || !before.size) return;
  for (const e of slides) {
    const a = before.get(e.dataset.id), b = e.getBoundingClientRect();
    if (!a) e.animate([{ opacity: 0, transform: "scale(.7)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: 90, fill: "backwards", easing: "ease-out" });
    else if (b.width) e.animate([{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${a.width / b.width})` }, { transform: "none" }], { duration: 480, easing: SPRING });
  }
}

/** A little sheet with its slides as blocks, for the number buttons. */
function icon(per) {
  const g = layoutOf({ per, note: "none" }), [W, H] = g.sheet;
  const blocks = g.preset.slideBoxes.map((_, k) => { const p = placeOnSheet(k, 16, 9, g); return `M${p.x.toFixed(1)} ${(H - p.y - p.height).toFixed(1)}h${p.width.toFixed(1)}v${p.height.toFixed(1)}h${(-p.width).toFixed(1)}z`; });
  return `<svg viewBox="-20 -20 ${W + 40} ${H + 40}" aria-hidden="true"><rect width="${W}" height="${H}" rx="40"/><path d="${blocks.join("")}"/></svg>`;
}

const fit = { per: 6, note: "none" };
const NOTES = [["none", "None"], ["ruled", "Ruled"], ["dots", "Dots"], ["blank", "Blank"]];
function drawFit(move) {
  const desk = $("fit-sheet").parentElement, css = getComputedStyle(desk), pad = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight);
  drawSheet($("fit-sheet"), fit, [1, 0, 4, 2, 3, 5, 6, 7, 8], desk.clientWidth - pad, desk.clientHeight - pad, move);
  for (const [group, value] of [[$("fit-per"), String(fit.per)], [$("fit-note"), fit.note]]) {
    for (const b of group.querySelectorAll("button")) { const on = b.dataset.v === value; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; }
  }
  const sheets = Math.ceil(72 / fit.per);
  $("fit-saving").textContent = fit.per === 1 ? "A 72-slide lecture prints on 72 sheets." : `A 72-slide lecture prints on ${sheets} sheets instead of 72.`;
}
function choices(group, buttons, pick) {
  group.innerHTML = buttons.map(([v, label, before = ""]) => `<button type="button" role="radio" data-v="${v}" aria-checked="false">${before}${label}</button>`).join("");
  group.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { pick(b.dataset.v); drawFit(true); } });
  group.addEventListener("keydown", (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], list = [...group.querySelectorAll("button")];
    if (!d) return;
    e.preventDefault();
    const b = list[(list.indexOf(document.activeElement) + d + list.length) % list.length];
    b.focus();
    b.click();
  });
}
choices($("fit-per"), Object.keys(LAYOUTS).map((n) => [n, n, icon(Number(n))]), (v) => { fit.per = Number(v); });
choices($("fit-note"), NOTES, (v) => { fit.note = v; });

// ------------------------------------------------------------------ the pictures of the steps and of what changes
$("pic-files").innerHTML = [[4, "Biology, lecture 4.pdf"], [0, "Physics, lecture 9.pdf"], [5, "Chemistry notes.pdf"]].map(([i, name]) => `<div class="file-card">${slide(i)}<span>${name}</span></div>`).join("");
$("pic-styles").innerHTML = [["", "Original"], [PRINT.color, "Color"], [PRINT.gray, "Grayscale"], [PRINT.bw, "Black &amp; White"]].map(([look, name]) => `<div class="style-card">${slide(1, look)}<span>${name}</span></div>`).join("");
$("pic-sheet").innerHTML = '<div class="demo-sheet"></div>';
drawSheet($("pic-sheet").firstChild, { per: 4, note: "ruled" }, HERO, 160, 196);
for (const box of document.querySelectorAll("[data-pair]")) {
  const [i, look] = box.dataset.pair.split(" ");
  box.innerHTML = `<div>${slide(i)}</div><div>${slide(i, PRINT[look])}</div>`;
}

pickHero(HERO[0]);
drawFit(false);
$("fit-per").parentElement.parentElement.querySelectorAll(".seg").forEach(slidingPill);
new ResizeObserver(() => { if (!$("landing").hidden) drawFit(false); }).observe($("fit-sheet").parentElement);

// ------------------------------------------------------------------ sample slides, and back to the drop button
const say = (text) => { const p = $("load-error"); p.textContent = text; p.hidden = !text; };
$("sample").addEventListener("click", async () => {
  const b = $("sample");
  b.disabled = true;
  say("");
  try {
    const res = await fetch("/samples/sample-lecture.pdf");
    if (!res.ok) throw new Error(`the server answered ${res.status}`);
    const files = new DataTransfer();
    files.items.add(new File([await res.blob()], "Sample lecture.pdf", { type: "application/pdf" }));
    $("file-input").files = files.files;
    $("file-input").dispatchEvent(new Event("change")); // from here on it is a file like any other
  } catch (err) {
    console.error("The sample slides could not be loaded", err);
    say("The sample slides could not be loaded. Check your connection, or choose a PDF of your own.");
  } finally {
    b.disabled = false;
  }
});
$("to-top").addEventListener("click", () => {
  scrollTo({ top: 0, behavior: calm.matches ? "auto" : "smooth" });
  $("dropzone").focus({ preventScroll: true });
});

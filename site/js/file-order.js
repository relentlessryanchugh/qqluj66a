// The order of files and pages: the file list with its drag handles and arrows, and the arrows on the selected page.
import { el, moveItem, sortable } from "./tools/ui.js?v=2901f5fc95";

export { moveItem };
const $ = (sel) => document.querySelector(sel);

/**
 * Pages put in the order of their files. Pages of one file keep their own order, and a note page or blank slide
 * stays after the slide it follows.
 */
export function orderPages(pages, sources) {
  const at = new Map(sources.map((s, i) => [s.id, i]));
  let last = -1; // added pages before the first slide stay in front
  return pages.map((page, i) => ({ page, i, file: page.blank ? last : (last = at.get(page.source.id)) }))
    .sort((a, b) => a.file - b.file || a.i - b.i).map((x) => x.page);
}

const BIG = 200 * 1024 * 1024;
/** There is no size limit, but a warning: files are held in memory, and phones have little of it. bytes: all open files. */
export const sizeNote = (bytes) => bytes > BIG ? `${Math.round(bytes / 1048576)} MB of files is a lot to keep open. It can be slow, and a phone may run out of memory.` : "";

/** app: { sources(), about(source): its tooltip, move(from, to), remove(id) }. Returns the function that draws the list. */
export function fileList(app) {
  const list = $("#file-list");
  const move = (from, to) => { if (to >= 0 && to < app.sources().length && to !== from) app.move(from, to); };
  sortable(list, { item: ".file-chip", ignore: ".file-chip > :not(.grip)", onMove: move });
  const button = (text, label, key, onclick, disabled = false) => {
    const b = el("button", { type: "button", title: label, onclick }, text);
    b.setAttribute("aria-label", label);
    b.dataset.key = key;
    b.disabled = disabled;
    return b;
  };
  return () => {
    const focus = list.contains(document.activeElement) ? document.activeElement.dataset.key : null, files = app.sources(), n = files.length;
    list.replaceChildren(...files.map((s, i) => {
      const chip = el("div", { class: "file-chip" });
      const name = el("span", { class: "name", title: app.about(s) }, s.name), remove = button("×", `Remove ${s.name}`, `x ${s.id}`, () => app.remove(s.id));
      if (n > 1) chip.append(el("span", { class: "grip", title: "Drag to change the order of the files" }), name, button("↑", `Move ${s.name} up`, `up ${s.id}`, () => move(i, i - 1), i === 0), button("↓", `Move ${s.name} down`, `down ${s.id}`, () => move(i, i + 1), i === n - 1), remove);
      else chip.append(name, remove);
      return chip;
    }));
    // a moved file keeps the keyboard; at the end of the list its other arrow takes it
    const b = focus && [...list.querySelectorAll("button")].find((x) => x.dataset.key === focus);
    if (b) (b.disabled ? b.parentElement.querySelector("button:not(:disabled)") : b).focus();
  };
}

/** Arrows on the selected page. app: { pages(), current(), move(d): one place earlier (-1) or later (1) }. Returns the function that puts them there. */
export function pageArrows(app) {
  const box = el("div", { class: "page-arrows" });
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Move this page");
  box.onclick = (e) => e.stopPropagation(); // not a click on the page
  const buttons = [-1, 1].map((d) => el("button", { type: "button", title: d < 0 ? "Move earlier" : "Move later", onclick: (e) => {
    const b = e.currentTarget;
    app.move(d);
    (b.disabled ? buttons.find((x) => !x.disabled) : b)?.focus({ preventScroll: true });
  } }, d < 0 ? "‹" : "›"));
  box.append(...buttons);
  return () => {
    const i = app.current(), n = app.pages().length;
    buttons.forEach((b, k) => {
      b.disabled = k ? i >= n - 1 : i <= 0;
      b.setAttribute("aria-label", `Move page ${i + 1} ${k ? "later" : "earlier"}`);
    });
    const li = document.querySelector(".thumb.current");
    if (n < 2 || !li) box.remove();
    else if (box.parentElement !== li) li.append(box);
  };
}

// Step 3: the page grid. Choose, reorder, add blank slides, and see and change what is preserved.
import { renderPage } from "../engine.js?v=9545a89765";
import { $, el, formatBytes, moveItem, sortable } from "../tools/kit.js?v=9545a89765";
import { detectAll } from "./detector.js?v=9545a89765";
import { blankPage, documentName, isPreserved, preservedReason, selectedPages, set, state, totalSize } from "./store.js?v=9545a89765";
import { iconButton, ICON, LazyThumbs, plural } from "./ui.js?v=9545a89765";

export function initPreview({ go }) {
  const grid = $("#slides"), thumbs = new LazyThumbs(340), cards = new Map();
  const change = (pages = [...state.pages]) => set({ pages, output: null });
  const move = (from, to) => { if (to >= 0 && to < state.pages.length) change(moveItem([...state.pages], from, to)); };
  const insertBlank = (at) => {
    const pages = [...state.pages], near = pages[at - 1] || pages[at] || pages[0];
    pages.splice(at, 0, blankPage(near ? near.size : [960, 540]));
    change(pages);
  };
  const setPreserved = (p, on) => { p.manual = on === !!p.found?.preserved ? null : on; change(); };

  function card(p) {
    const at = () => state.pages.indexOf(p);
    const canvas = p.blank ? null : el("canvas", { "aria-hidden": "true" });
    const label = p.blank ? "Blank slide" : `Page ${p.index + 1} of ${p.file.name}`;
    const n = {
      page: p,
      box: el("input", { type: "checkbox", onchange: (e) => { p.selected = e.target.checked; change(); } }),
      num: el("span", { class: "ne-num" }),
      keep: el("button", { type: "button", class: "ne-keep", onclick: () => setPreserved(p, !isPreserved(p)) }),
      prev: iconButton("left", "Move earlier", () => { move(at(), at() - 1); (n.prev.disabled ? n.next : n.prev).focus(); }, "mini"),
      next: iconButton("right", "Move later", () => { move(at(), at() + 1); (n.next.disabled ? n.prev : n.next).focus(); }, "mini"),
      // the thumbnail itself is the button that opens the large preview
      open: el("button", { type: "button", class: `ne-thumb${p.blank ? " blank" : " skeleton"}`, "aria-label": `Preview ${label}` }, canvas || el("span", {}, "Blank slide")),
    };
    n.open.addEventListener("click", (e) => { if (!e.detail) show(p); }); // keyboard; the mouse goes through sortable's onClick
    n.node = el("li", { class: "ne-slide" }, n.open,
      el("label", { class: "ne-tick", title: "Use this slide" }, n.box),
      el("div", { class: "ne-tools" }, el("span", { class: "mini ne-drag", title: "Drag to reorder", trustedHtml: ICON.grip }), n.prev, n.next,
        iconButton("plus", "Insert a blank slide after this one", () => insertBlank(at() + 1), "mini"),
        p.blank && iconButton("trash", "Remove this blank slide", () => change(state.pages.filter((q) => q !== p)), "mini")),
      el("span", { class: "ne-off" }, "Deselected"), !p.blank && n.keep, n.num);
    if (canvas) thumbs.watch(canvas, p);
    return n;
  }

  function paint(n, i) {
    const { page: p } = n, on = isPreserved(p), waiting = !p.blank && !p.found;
    n.node.classList.toggle("off", !p.selected);
    n.box.checked = p.selected;
    n.box.setAttribute("aria-label", `Use slide ${i + 1}`);
    n.num.textContent = i + 1;
    n.prev.disabled = i === 0;
    n.next.disabled = i === state.pages.length - 1;
    const text = waiting ? "Checking…" : on ? "Preserved" : "Preserve";
    if (n.text !== text) { n.text = text; n.keep.replaceChildren(...(waiting ? [] : [el("span", { trustedHtml: on ? ICON.spark : ICON.plus })]), text); }
    n.keep.className = `ne-keep${on ? " on" : ""}${waiting ? " wait" : ""}`;
    n.keep.disabled = waiting;
    n.keep.setAttribute("aria-pressed", on);
    n.keep.title = waiting ? "Looking for pictures and diagrams" : on ? `${preservedReason(p)}. Click to turn off.` : "Nothing to keep was found, or you turned it off. Click to keep this page's pictures (or the whole page).";
  }

  sortable(grid, { item: ".ne-slide", ignore: ".ne-tick, .ne-keep, .ne-tools button", onMove: move, onClick: (node) => { const n = [...cards.values()].find((c) => c.node === node); if (n) show(n.page); } });
  $("#select-all").addEventListener("click", () => { for (const p of state.pages) p.selected = true; change(); });
  $("#select-none").addEventListener("click", () => { for (const p of state.pages) p.selected = false; change(); });
  $("#add-blank").addEventListener("click", () => { insertBlank(state.pages.length); grid.lastElementChild?.scrollIntoView({ block: "nearest" }); });

  // ---------------------------------------------------------------- large preview
  const box = $("#viewer"), big = $("#viewer-canvas"), marks = $("#viewer-marks"), keep = $("#viewer-keep");
  let current = null, turn = 0;
  async function show(p) {
    current = p;
    if (!box.open) box.showModal();
    paintViewer();
    const mine = ++turn, canvas = document.createElement("canvas");
    big.style.aspectRatio = `${p.size[0]} / ${p.size[1]}`;
    big.getContext("2d").clearRect(0, 0, big.width, big.height);
    if (p.blank) return;
    try {
      await renderPage(p.file.src, p.index, { width: Math.min(1500, Math.round(innerWidth * 0.9 * Math.min(2, devicePixelRatio))), canvas });
      if (mine !== turn) return;
      big.width = canvas.width; big.height = canvas.height;
      big.getContext("2d").drawImage(canvas, 0, 0);
    } catch (err) { console.error(err); }
  }
  function paintViewer() {
    const p = current, i = state.pages.indexOf(p), on = isPreserved(p);
    $("#viewer-title").textContent = `Slide ${i + 1} of ${state.pages.length}`;
    $("#viewer-prev").disabled = i <= 0;
    $("#viewer-next").disabled = i >= state.pages.length - 1;
    keep.hidden = !!p.blank;
    $("#viewer-keep-input").checked = on;
    $("#viewer-why").textContent = p.blank ? "A blank slide prints as empty space to write in." : on ? preservedReason(p) : p.found?.regions.length ? "Turned off: pictures on this page are converted like the text." : "No pictures, diagrams, tables or boxes found on this page.";
    marks.replaceChildren(...(on && p.found ? p.found.regions : []).map((r) => el("span", { class: "ne-mark", style: { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` } }, el("i", {}, r.type.replace("-", " ")))));
  }
  const step = (d) => { const p = state.pages[state.pages.indexOf(current) + d]; if (p) show(p); };
  $("#viewer-prev").addEventListener("click", () => step(-1));
  $("#viewer-next").addEventListener("click", () => step(1));
  $("#viewer-close").addEventListener("click", () => box.close());
  $("#viewer-keep-input").addEventListener("change", (e) => setPreserved(current, e.target.checked));
  box.addEventListener("click", (e) => { if (e.target === box) box.close(); });
  box.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") step(-1); else if (e.key === "ArrowRight") step(1); });

  $("#preview-next").addEventListener("click", () => go(4));

  function render() {
    const { pages } = state, chosen = selectedPages().length, kept = pages.filter(isPreserved).length, left = pages.filter((p) => !p.blank && !p.found).length;
    $("#doc-name").textContent = documentName();
    $("#doc-meta").textContent = `${formatBytes(totalSize())} · ${plural(pages.length, "slide")}`;
    $("#sel-count").textContent = `${chosen} of ${pages.length} slides selected`;
    $("#kept-pill").textContent = left ? `Checking for diagrams… ${pages.length - left} of ${pages.length}` : `${plural(kept, "diagram")} preserved`;
    $("#kept-pill").title = "Slides with photos, diagrams, tables or boxes that keep their own look";
    const next = $("#preview-next");
    next.disabled = !chosen;
    next.textContent = chosen ? `Continue with ${plural(chosen, "Page")} →` : "Select at least one slide";
    for (const key of cards.keys()) if (!pages.some((p) => p.key === key)) cards.delete(key);
    const nodes = pages.map((p, i) => { if (!cards.has(p.key)) cards.set(p.key, card(p)); const n = cards.get(p.key); paint(n, i); return n.node; });
    if (nodes.length !== grid.children.length || nodes.some((n, i) => grid.children[i] !== n)) grid.replaceChildren(...nodes);
    if (box.open && current) { if (pages.includes(current)) paintViewer(); else box.close(); }
  }
  return { render, enter: detectAll };
}

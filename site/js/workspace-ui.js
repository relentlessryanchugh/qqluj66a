// The print page around the stage: its settings in groups, one open at a time. On a wide screen the groups are tabs
// above a column; on a phone they are tabs at the bottom that open a tray under the page preview.
import { slidingPill } from "./pill.js?v=81f1a491c7";

const $ = (sel) => document.querySelector(sel);
const phone = matchMedia("(max-width: 900px)");
/** What the stage shows when a group is opened: the settings that change a slide, or the ones that change the sheet. */
const VIEW = { quick: "sheet", style: "slide", clean: "slide", layout: "sheet" };
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const TRAY = 0.42; // of the window's height, at most

/**
 * app: { sheet(on): show the sheet or the slide, onSheet(), full(): the stage fills the screen, opened(name): this group is on screen now,
 *   picture(canvas): draw the first printed sheet, small, open(): the saved PDF in a new tab, tip(): how to print it }
 * Returns { started(): files were opened, finished(): the PDF was saved }.
 */
export function workspaceUi(app) {
  const root = $("#workspace"), holder = $("#panels"), tabs = [...$("#ws-tabs").children], panels = [...holder.children];
  let open = ""; // the group on screen; on a phone "" is a closed tray

  /** The tray is as tall as its group, up to a share of the window; the rest scrolls. */
  function fit() {
    const panel = panels.find((p) => p.dataset.panel === open);
    holder.style.height = !phone.matches ? "" : panel ? `${Math.min(panel.offsetHeight, innerHeight * (open === "quick" ? 0.33 : TRAY))}px` : "0px";
  }

  function show(name, { view = true, back = false } = {}) {
    const was = open;
    open = name;
    root.classList.toggle("tray-open", phone.matches && !!name);
    root.classList.toggle("quick-open", phone.matches && name === "quick"); // the download button stays: pick one, then download
    for (const p of panels) p.classList.toggle("now", p.dataset.panel === (name || was)); // a closing tray keeps its group while it slides
    for (const b of tabs) b.setAttribute("aria-expanded", String(b.dataset.p === name));
    if (name) $("#tray-title").textContent = name === "quick" ? $("#quick-label").textContent : tabs.find((b) => b.dataset.p === name).textContent;
    (phone.matches ? holder : panels.find((p) => p.dataset.panel === name))?.scrollTo(0, 0);
    fit();
    if (view && VIEW[name]) app.sheet(VIEW[name] === "sheet");
    if (name === "pages") $(".thumb.current")?.scrollIntoView({ block: "nearest" });
    if (name) app.opened(name);
    else if (back) tabs.find((b) => b.dataset.p === was)?.focus();
  }

  $("#ws-tabs").addEventListener("click", (e) => {
    const name = e.target.closest("button")?.dataset.p;
    if (name) show(phone.matches && name === open ? "" : name);
  });
  $("#tray-close").onclick = () => show("", { back: true });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && phone.matches && open && !e.defaultPrevented && !app.full() && !$("dialog[open]")) show("", { back: true });
  });

  // removing a logo and editing a page happen on the slide itself: bring it up first, and make room for it on a phone
  $('[data-panel="clean"]').addEventListener("click", (e) => {
    const job = e.target.closest("#logo-btn, #edit-btn");
    if (!job || job.disabled) return;
    app.sheet(false);
    if (!phone.matches) return;
    show("");
    setTimeout(() => $(job.id === "logo-btn" ? "#logo-done" : "#edit-done").focus({ preventScroll: true }));
  }, true);

  // ---------------------------------------------------------------- a page grows from its thumbnail onto the stage
  let flying = null;
  $("#thumbs").addEventListener("click", (e) => {
    const li = e.target.closest(".thumb"), from = li?.querySelector("canvas");
    if (!from?.width || li.classList.contains("current") || e.target.closest("input, button") || calm.matches || app.onSheet()) return;
    const a = from.getBoundingClientRect(), wrap = $("#canvas-wrap"), z = wrap.getBoundingClientRect(), css = getComputedStyle(wrap);
    const side = parseFloat(css.paddingLeft), top = parseFloat(css.paddingTop), room = z.height - top - parseFloat(css.paddingBottom);
    const k = Math.min((z.width - 2 * side) / a.width, room / a.height), w = a.width * k, h = a.height * k, x = z.x + (z.width - w) / 2, y = z.y + top + (room - h) / 2;
    flying?.remove();
    const copy = flying = document.createElement("canvas");
    copy.width = from.width; copy.height = from.height;
    copy.getContext("2d").drawImage(from, 0, 0);
    copy.className = "flying";
    copy.setAttribute("aria-hidden", "true");
    Object.assign(copy.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    document.body.append(copy);
    // the dark slide lands and fades, and the page as it prints is under it
    copy.animate([{ transform: `translate(${a.x - x}px, ${a.y - y}px) scale(${1 / k})`, easing: "cubic-bezier(.22, .9, .3, 1)" }, { transform: "none", opacity: 1, offset: 0.6 }, { transform: "none", opacity: 0 }], { duration: 620 })
      .finished.catch(() => {}).then(() => copy.remove());
  }, true);

  // ---------------------------------------------------------------- the PDF is ready
  const dialog = $("#done"), report = ["#export-result", "#saved-card", "#after-export"].map($);
  function finished() {
    if (!dialog.showModal || dialog.open) return; // an old browser shows the report under the button
    const [result, card, after] = report;
    $("#done-body").append(result, card, $("#print-tip"), $("#open-btn"), after); // printing first, then the rest
    $("#print-tip").textContent = app.tip();
    app.picture($("#done-sheet")).catch((err) => console.error("The picture of the sheet could not be drawn", err));
    dialog.showModal();
    (canView ? $("#open-btn") : $("#done-close")).focus();
  }
  const canView = navigator.pdfViewerEnabled !== false; // without a viewer the tab would only download it again
  $("#open-btn").hidden = !canView;
  $("#open-btn").onclick = () => app.open();
  // Ctrl+P prints the slides, not this web page
  addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "p" || root.hidden) return;
    e.preventDefault();
    if (e.repeat) return;
    if (dialog.open) app.open();
    else if (!$("dialog[open]")) $("#export-btn").click();
  });
  dialog.addEventListener("close", () => $("#export").append(...report));
  $("#done-close").onclick = () => dialog.close();

  for (const group of root.querySelectorAll(".seg:not(.editor .seg)")) slidingPill(group);
  const size = new ResizeObserver(fit);
  for (const p of panels) size.observe(p); // a group grows when one of its lists opens
  addEventListener("resize", fit);
  const settle = () => show(phone.matches ? "" : VIEW[open] ? open : "quick", { view: false });
  phone.addEventListener("change", settle);
  settle();
  return { finished, started: () => show("quick", { view: false }) };
}

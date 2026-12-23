// Sheet view: the printed sheet itself on the stage, slides and all, with full screen. Everything on it comes from the
// same shapes and places as the PDF (layout.js, sheet-styles.js); the slides are processed like the slide preview.
import { cornerRadius, exportScale, isMobileDevice, notePageDecor, placeOnSheet, resolveLayout, slideNumberDecor, slotDecor } from "./layout.js?v=f1d9b556db";
import { firstPage, moved, printSides, sideWith } from "./booklet.js?v=f1d9b556db";
import { paperShapes, sheetNumberDecor, sheetOver, sheetUnder } from "./sheet-styles.js?v=f1d9b556db";

const phone = isMobileDevice();

/** The printed sides of these pages, in the order the sheets lie: a sheet each, or the front and back of a booklet's sheets. */
export const sidesOf = (pages, g) => printSides(Math.ceil(pages.length / g.per), { ...g, booklet: g.booklet && "both" });

/**
 * Everything on printed side n (0-based) of these pages, in the order it is drawn. pages: the ones that print.
 * Returns { W, H, sheets, under, slots: [{ page, pl, r: corner radius, px: its width in the PDF in pixels, over }], over }.
 */
export function composeSheet(pages, s, n) {
  const g = resolveLayout(s), [W, H] = g.paper, sides = sidesOf(pages, g), out = { W, H, sheets: sides.length, under: [], slots: [], over: [] };
  for (const { page, x } of sides[n]?.halves ?? []) {
    const half = page === null ? { under: paperShapes(g.paperStyle, ...g.sheet), slots: [], over: [] } : composePage(pages, s, g, page), at = (d) => moved(d, x);
    out.under.push(...half.under.map(at));
    out.slots.push(...half.slots.map((q) => ({ ...q, pl: moved(q.pl, x), over: q.over.map(at) })));
    out.over.push(...half.over.map(at));
  }
  return out;
}
/** What is on one page: a sheet, or half of one in a booklet. */
function composePage(pages, s, g, n) {
  const from = n * g.per, sheets = Math.ceil(pages.length / g.per);
  let number = (g.slideNums?.start ?? 0) + pages.slice(0, from).filter((p) => !p.blank || p.empty).length;
  const slots = pages.slice(from, from + g.per).map((page, k) => {
    const pl = placeOnSheet(k, page.size[0], page.size[1], g);
    const over = page.blank && !page.empty ? notePageDecor(pl, g) : [...slotDecor(pl, g), ...(g.slideNums ? slideNumberDecor(pl, number++, g.slideNums) : [])];
    return { page, pl, r: cornerRadius(pl, g), px: Math.floor(exportScale(page.size, g, s.dpi, pages.length, phone, k) * page.size[0]), over };
  });
  return { under: sheetUnder(g), slots, over: [...sheetOver(g), ...(s.pageNumbers ? sheetNumberDecor(g, s, n, sheets) : [])] };
}

/** Which sheet (in a booklet, which of its pages) the page at index i of all pages is on. One that does not print counts as the next one that does. */
export function sheetOf(pages, i, per) {
  const before = pages.slice(0, i).filter((p) => p.include).length, total = pages.filter((p) => p.include).length;
  return total ? Math.floor(Math.min(before, total - 1) / per) : 0;
}

/** Draw shapes on a canvas already scaled to points. H: the sheet's height (shapes count from the bottom). */
export function paintShapes(ctx, shapes, H) {
  const grey = (g) => { const v = Math.round(g * 255); return `rgb(${v} ${v} ${v})`; };
  ctx.save();
  for (const d of shapes) {
    ctx.strokeStyle = ctx.fillStyle = grey(d.g ?? 0);
    ctx.setLineDash(d.dash || []);
    ctx.lineCap = d.cap || "butt";
    ctx.beginPath();
    if (d.t === "line") {
      ctx.lineWidth = d.w;
      ctx.moveTo(d.x1, H - d.y1);
      ctx.lineTo(d.x2, H - d.y2);
      ctx.stroke();
    } else if (d.t === "rect") {
      ctx.roundRect(d.x, H - d.y - d.h, d.w, d.h, d.r || 0);
      if (d.bg != null) { ctx.fillStyle = grey(d.bg); ctx.fill(); }
      if (d.lw) { ctx.lineWidth = d.lw; ctx.stroke(); }
    } else if (d.t === "text") {
      ctx.font = `${d.size}px Helvetica, Arial, sans-serif`;
      ctx.fillText(d.text, d.x, H - d.y);
    }
  }
  ctx.restore();
}

const $ = (sel) => document.querySelector(sel);
const MAX_SLIDE = phone ? 900 : 1800; // slides are processed at their size in the PDF, up to this many pixels across, so ink looks as it prints
const MAX_SHEET = phone ? 1800 : 2800; // pixels across the drawn sheet
const KEEP_BYTES = (phone ? 20 : 48) * 1048576; // processed slides kept besides the ones on screen

/** Draw a composed sheet on a canvas. slide(page): its picture, or nothing while it is not ready. */
function paintSheet(canvas, sheet, slide) {
  const ctx = canvas.getContext("2d"), { W, H } = sheet, k = canvas.width / W;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  paintShapes(ctx, sheet.under, H);
  for (const { page, pl, r, over } of sheet.slots) {
    const img = slide(page), y = H - pl.y - pl.height;
    if (!page.blank) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(pl.x, y, pl.width, pl.height, r);
      ctx.fillStyle = img ? "#fff" : "#ececef"; // grey until the slide is ready
      ctx.fill();
      if (img) { if (r) ctx.clip(); ctx.drawImage(img, pl.x, y, pl.width, pl.height); }
      ctx.restore();
    }
    paintShapes(ctx, over, H);
  }
  paintShapes(ctx, sheet.over, H);
}

/**
 * app: {
 *   pages(), current(): all pages and the index of the selected one; settings(); select(i): select a page
 *   look(page): text that changes whenever the page would print differently
 *   print(page, width, signal, closeUp): the page as it prints, as ImageData; closeUp: also show it in the ink close-up
 *   room(): { w, h } the stage has; zoom(); fit(): size the canvas; changed(on): the view was switched
 * }
 * The sheet shown is always the one the selected page is on.
 */
export function sheetView(app) {
  const stage = $(".stage"), canvas = $("#sheet-canvas"), done = new Map(); // page key -> { look, canvas }
  let on = false, sheet = null, job = null, failed = 0;
  const printing = () => app.pages().filter((p) => p.include);
  /** Where the selected page prints: the printed sides, and which of them it is on. */
  function place() {
    const g = resolveLayout(app.settings()), sides = sidesOf(printing(), g);
    return { g, sides, n: Math.max(0, sideWith(sides, sheetOf(app.pages(), app.current(), g.per))) };
  }
  const isFull = () => document.fullscreenElement === stage || stage.classList.contains("fill");

  const paint = () => paintSheet(canvas, sheet, (page) => done.get(page.key)?.canvas);
  /** The first printed side, small, for the picture shown when the PDF is ready. */
  async function picture(c) {
    const first = composeSheet(printing(), app.settings(), 0), ready = new Map(), { signal } = new AbortController();
    const slide = (p) => (ready.get(p.key)?.width ? ready.get(p.key) : null); // the stage may let one go meanwhile
    const wide = first.W > first.H;
    c.width = wide ? 640 : 420;
    c.height = Math.round((c.width * first.H) / first.W);
    for (const { page } of first.slots) { // the ones the stage has drawn already
      const had = done.get(page.key);
      if (had?.look.endsWith(` ${app.look(page)}`)) ready.set(page.key, had.canvas);
    }
    paintSheet(c, first, slide);
    for (const { page, pl } of first.slots) {
      if (page.blank || ready.has(page.key)) continue;
      const img = await app.print(page, Math.max(120, Math.round((pl.width / first.W) * c.width)), signal, false), part = document.createElement("canvas");
      part.width = img.width; part.height = img.height;
      part.getContext("2d").putImageData(img, 0, 0);
      ready.set(page.key, part);
      paintSheet(c, first, slide);
    }
  }

  function label() {
    const { g, sides, n } = place(), sheets = sides.length;
    $("#page-label").textContent = !sheets ? "No sheets" : g.booklet ? `Sheet ${sides[n].sheet + 1} of ${sides.at(-1).sheet + 1}, ${sides[n].back ? "back" : "front"}` : `Sheet ${n + 1} of ${sheets}`;
    $("#prev-page").disabled = n <= 0;
    $("#next-page").disabled = n >= sheets - 1;
    const paper = app.settings().paper === "a4" ? "A4" : "Letter";
    $("#sheet-note").textContent = !sheets ? "Tick at least one page to see a sheet."
      : `${paper} ${g.booklet ? "landscape, as it prints. Folding puts the pages in order" : `${g.preset.orientation}, as it prints`}. ${failed ? "A slide could not be drawn. " : ""}Select a slide to open it.`;
  }

  /** Draw the sheet: at once with what is ready, then slide by slide. */
  async function draw() {
    job?.abort();
    const { signal } = job = new AbortController(), pages = printing();
    failed = 0;
    label();
    canvas.hidden = !pages.length;
    if (!pages.length) { sheet = null; $("#preview-busy").hidden = true; return; }
    sheet = composeSheet(pages, app.settings(), place().n);
    const { w, h } = app.room(), width = Math.round(Math.min(MAX_SHEET, Math.min(w, (h * sheet.W) / sheet.H) * app.zoom() * Math.min(2, window.devicePixelRatio || 1)));
    const height = Math.round((width * sheet.H) / sheet.W);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    app.fit();
    paint();
    const todo = sheet.slots.filter(({ page }) => !page.blank).map(({ page, px }) => {
      const at = Math.min(MAX_SLIDE, px);
      return { page, at, look: `${at} ${app.look(page)}` };
    }).filter(({ page, look }) => done.get(page.key)?.look !== look);
    $("#preview-busy").hidden = !todo.length;
    for (const { page, at, look } of todo) {
      try {
        const img = await app.print(page, at, signal);
        if (signal.aborted) return;
        const c = document.createElement("canvas");
        c.width = img.width; c.height = img.height;
        c.getContext("2d").putImageData(img, 0, 0);
        drop(page.key);
        done.set(page.key, { look, canvas: c });
      } catch (err) {
        if (signal.aborted || err?.name === "AbortError") return;
        console.error(err);
        failed++;
        label();
      }
      paint();
    }
    trim();
    $("#preview-busy").hidden = true;
  }

  function drop(key) {
    const c = done.get(key)?.canvas;
    if (c) c.width = c.height = 0;
    done.delete(key);
  }
  /** Let the slides go that were drawn longest ago, never one on this sheet or one that is gone. */
  function trim() {
    const here = new Set(sheet.slots.map(({ page }) => page.key)), all = new Set(app.pages().map((p) => p.key));
    let bytes = 0;
    for (const [key, { canvas: c }] of [...done].reverse()) {
      if (here.has(key)) continue;
      bytes += c.width * c.height * 4;
      if (bytes > KEEP_BYTES || !all.has(key)) drop(key);
    }
  }

  function show(next) {
    if (on === next) return;
    on = next;
    stage.classList.toggle("sheet-on", on);
    for (const b of document.querySelectorAll("#view-seg [data-view]")) b.setAttribute("aria-checked", String((b.dataset.view === "sheet") === on));
    const what = on ? "sheet" : "page";
    $("#prev-page").setAttribute("aria-label", `Previous ${what}`);
    $("#next-page").setAttribute("aria-label", `Next ${what}`);
    $("#prev-page").disabled = $("#next-page").disabled = false;
    if (!on) {
      leaveFull();
      job?.abort();
      for (const key of [...done.keys()]) drop(key);
      canvas.width = canvas.height = 0;
      sheet = null;
    }
    app.changed(on);
  }

  /** Go d sheets on: select the first page of that sheet. */
  function turn(d) {
    const { g, sides, n } = place(), to = sides[n + d];
    if (to) app.select(app.pages().indexOf(printing()[firstPage(to) * g.per]));
  }

  // ---------------------------------------------------------------- full screen
  async function enterFull() {
    try { await stage.requestFullscreen(); } catch { // iPhones have no full screen for a part of a page: fill the window
      stage.classList.add("fill");
      document.documentElement.classList.add("stage-fill");
      fullChanged();
    }
  }
  function leaveFull() {
    if (document.fullscreenElement === stage) document.exitFullscreen().catch(() => {});
    if (!stage.classList.contains("fill")) return;
    stage.classList.remove("fill");
    document.documentElement.classList.remove("stage-fill");
    fullChanged();
  }
  function fullChanged() {
    const full = isFull();
    $("#full-btn").textContent = full ? "Exit full screen" : "Full screen";
    if (on) draw();
  }
  document.addEventListener("fullscreenchange", fullChanged);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") leaveFull(); });
  $("#full-btn").onclick = () => (isFull() ? leaveFull() : enterFull());

  // ---------------------------------------------------------------- pointer: click a slide to open it
  const wrap = $("#canvas-wrap");
  let down = null;
  const slotAt = (ev) => {
    if (!on || !sheet) return null;
    const b = canvas.getBoundingClientRect(), x = ((ev.clientX - b.left) / b.width) * sheet.W, y = sheet.H - ((ev.clientY - b.top) / b.height) * sheet.H;
    return sheet.slots.find(({ pl }) => x >= pl.x && x <= pl.x + pl.width && y >= pl.y && y <= pl.y + pl.height) || null;
  };
  wrap.addEventListener("pointerdown", (ev) => { down = ev.button === 0 ? [ev.clientX, ev.clientY] : null; }, true);
  wrap.addEventListener("click", (ev) => {
    const slot = down && Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) < 6 ? slotAt(ev) : null;
    if (!slot) return;
    app.select(app.pages().indexOf(slot.page));
    show(false);
  });
  wrap.addEventListener("pointermove", (ev) => { if (on) canvas.classList.toggle("over", !!slotAt(ev)); });
  for (const b of document.querySelectorAll("#view-seg [data-view]")) b.onclick = () => show(b.dataset.view === "sheet");

  return { get on() { return on; }, get full() { return isFull(); }, show, draw, label, turn, picture };
}

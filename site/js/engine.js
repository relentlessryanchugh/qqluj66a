// Document loading (pdf.js), filter worker pool and the print-ready PDF exporter (pdf-lib).
import * as pdfjs from "../vendor/pdfjs/pdf.min.mjs";
import { PDFArray, PDFDocument, PDFName, BlendMode, StandardFonts, degrees, fill, popGraphicsState, pushGraphicsState, rectangle, rgb, setFillingRgbColor } from "../vendor/pdf-lib.esm.min.js";
import { isLightPage } from "./filters.js?v=47d7c3a86e";
import { capViewport, jpegQuality, marginPt, pickPipeline, placeSlide, renderScale, sheetSize, isMobileDevice } from "./layout.js?v=47d7c3a86e";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
const PDFJS_ASSETS = {
  cMapUrl: new URL("../vendor/pdfjs/cmaps/", import.meta.url).href,
  cMapPacked: true,
  standardFontDataUrl: new URL("../vendor/pdfjs/standard_fonts/", import.meta.url).href,
  wasmUrl: new URL("../vendor/pdfjs/wasm/", import.meta.url).href,
  iccUrl: new URL("../vendor/pdfjs/iccs/", import.meta.url).href,
};

// ------------------------------------------------------------------ documents
/** Why a file could not be opened: "password", "no-pages" or "unreadable" (cause holds the pdf.js error). */
export class PdfOpenError extends Error {
  constructor(reason, cause) {
    super(`PDF could not be opened (${reason})`, { cause });
    this.name = "PdfOpenError";
    this.reason = reason;
  }
}

export async function openPdf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data: bytes.slice(), ...PDFJS_ASSETS });
  let doc;
  try {
    doc = await task.promise;
  } catch (err) {
    await task.destroy(); // stops the pdf.js worker started for this file
    throw new PdfOpenError(err?.name === "PasswordException" ? "password" : "unreadable", err);
  }
  try {
    if (doc.numPages === 0) throw new PdfOpenError("no-pages");
    // every page's displayed size (rotation applied): decks mix widescreen, A4 and rotated pages
    const pageSizes = [];
    for (let i = 1; i <= doc.numPages; i++) {
      try {
        const { width, height } = (await doc.getPage(i)).getViewport({ scale: 1 });
        pageSizes.push([width, height]);
      } catch (err) {
        // one broken page should not reject the file: it keeps a neighbour's size and its thumbnail reports the failure
        console.warn(`Page ${i} of ${file.name} could not be read`, err);
        pageSizes.push(null);
      }
    }
    const fallback = pageSizes.find(Boolean);
    if (!fallback) throw new PdfOpenError("unreadable");
    for (let i = 0; i < pageSizes.length; i++) pageSizes[i] ??= pageSizes[i - 1] || fallback;
    return { name: file.name, size: file.size, bytes, doc, pageCount: doc.numPages, pageSizes };
  } catch (err) {
    await task.destroy();
    throw err instanceof PdfOpenError ? err : new PdfOpenError("unreadable", err);
  }
}

/** Render one page to an opaque white canvas. Returns { canvas, ctx }. */
export async function renderPage(source, pageIndex, { scale = 1, width = null, canvas = null, intent = "display" } = {}) {
  const page = await source.doc.getPage(pageIndex + 1);
  const base = page.getViewport({ scale: 1 });
  let viewport = page.getViewport({ scale: width ? width / base.width : scale });
  const cap = capViewport(viewport.width, viewport.height);
  if (cap.factor !== 1) viewport = page.getViewport({ scale: viewport.scale * cap.factor });
  canvas ??= document.createElement("canvas");
  canvas.width = cap.w;
  canvas.height = cap.h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true, alpha: false });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport, intent }).promise;
  page.cleanup();
  return { canvas, ctx, rotation: page.rotate };
}

// ------------------------------------------------------------------ filter pool
const abortError = (what = "Cancelled") => new DOMException(what, "AbortError");

export class FilterPool {
  constructor(size = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1))) {
    this.size = size;
    this.workers = new Set();
    this.idle = [];
    this.busy = new Map(); // worker -> the job it is running
    this.queue = [];
    for (let i = 0; i < size; i++) this.#spawn();
  }
  #spawn() {
    const w = new Worker(new URL("./filter-worker.js?v=47d7c3a86e", import.meta.url), { type: "module" });
    w.onmessage = (e) => {
      const job = this.busy.get(w);
      this.busy.delete(w);
      this.idle.push(w);
      this.#pump();
      if (!job) return;
      if (e.data.error) job.reject(new Error(e.data.error));
      else job.resolve(new ImageData(new Uint8ClampedArray(e.data.buffer), job.width, job.height));
    };
    w.onerror = (e) => this.#lose(w, new Error(`The image filter crashed${e.message ? `: ${e.message}` : ""}`));
    w.onmessageerror = () => this.#lose(w, new Error("The image filter returned unreadable data"));
    this.workers.add(w);
    this.idle.push(w);
  }
  /** A worker died (crash, out of memory, failed to load): fail its job and replace it. */
  #lose(w, err) {
    w.terminate();
    this.workers.delete(w);
    this.idle = this.idle.filter((x) => x !== w);
    const job = this.busy.get(w);
    this.busy.delete(w);
    // Replace a worker that died on a job. One that died idle (it failed to load) is not
    // respawned here, or a missing worker script would loop; run() spawns again on demand.
    if (job) { job.reject(err); this.#spawn(); }
    if (!this.workers.size) for (const queued of this.queue.splice(0)) queued.reject(err);
    this.#pump();
  }
  /**
   * Process ImageData; resolves to a new ImageData.
   * transfer: hand the pixel buffer to the worker instead of copying it (imageData is unusable afterwards).
   * signal: an aborted job that has not started yet is dropped and rejects with an AbortError.
   */
  run(imageData, msg, { transfer = false, signal } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(abortError()); return; }
      const buffer = transfer ? imageData.data.buffer : imageData.data.buffer.slice(0);
      const job = { buffer, width: imageData.width, height: imageData.height, msg, resolve, reject };
      signal?.addEventListener("abort", () => {
        const k = this.queue.indexOf(job);
        if (k >= 0) { this.queue.splice(k, 1); reject(abortError()); }
      }, { once: true });
      if (!this.workers.size) this.#spawn();
      this.queue.push(job);
      this.#pump();
    });
  }
  #pump() {
    while (this.idle.length && this.queue.length) {
      const job = this.queue.shift();
      const w = this.idle.pop();
      this.busy.set(w, job);
      w.postMessage({ buffer: job.buffer, width: job.width, height: job.height, msg: job.msg }, [job.buffer]);
    }
  }
}

// ------------------------------------------------------------------ export
function canvasToBytes(canvas, png, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) { reject(new Error("Could not encode a page image")); return; }
      blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
    }, png ? "image/png" : "image/jpeg", png ? undefined : quality);
  });
}

function filterMessage(settings, pageEdit) {
  return {
    filters: settings.filters,
    invertAll: !!settings.invertAll,
    preserveImages: settings.preserve,
    inkWeight: settings.ink,
    logoSelections: settings.logo ? [settings.logo] : [],
    finalTouch: pageEdit || undefined,
  };
}

function hasEdit(edit) {
  return !!edit && ((edit.invertMode && edit.invertMode !== "auto") || edit.brightnessOffset || edit.contrastOffset);
}

/**
 * pages: [{ source, index }] in output order. settings: see app.js defaults.
 * Returns { bytes, pipeline, sheets }.
 */
export async function exportPdf(pages, settings, { pool, onProgress = () => {}, signal } = {}) {
  const { rows, cols } = settings;
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1) throw new Error(`Invalid layout: ${rows} × ${cols} slides per sheet`);
  const edits = settings.pageEdits || {};
  const anyEdits = pages.some((p) => hasEdit(edits[`${p.source.id}:${p.index}`]));
  let pipeline = pickPipeline(settings.filters, settings.preserve, anyEdits);
  let libs = null;
  if (pipeline === "vector") {
    libs = await loadVectorSources(pages);
    if (!libs) pipeline = "raster"; // an encrypted source: pdf-lib cannot decrypt it, pdf.js rendering can
  }

  const out = await PDFDocument.create();
  const sheet = sheetSize(settings.paper, settings.orientation);
  const per = rows * cols;
  const geom = { sheet, rows, cols, marginMm: settings.margin, order: settings.order };
  const sheets = Math.ceil(pages.length / per);

  if (pipeline === "vector") await placeVector(out, pages, libs, settings, geom, { onProgress, signal });
  else await placeRaster(out, pages, settings, geom, { pool, onProgress, signal });

  if (settings.pageNumbers) await numberSheets(out, settings.margin);
  onProgress({ done: pages.length, total: pages.length, stage: "Saving PDF" });
  const bytes = await out.save({ useObjectStreams: false });
  return { bytes, pipeline, sheets };
}

/** pdf-lib copies of every source used, or null when one of them is encrypted. */
async function loadVectorSources(pages) {
  const libs = new Map();
  for (const { source } of pages) {
    if (libs.has(source.id)) continue;
    const lib = await PDFDocument.load(source.bytes, { ignoreEncryption: true });
    if (lib.isEncrypted) return null;
    libs.set(source.id, lib);
  }
  return libs;
}

/** Embed the original pages (text stays vector). Invert and logo removal are drawn over each page. */
async function placeVector(out, pages, libs, settings, geom, { onProgress, signal }) {
  const per = geom.rows * geom.cols;
  const invert = settings.filters.includes("invert");
  let sheetPage = null;
  for (let n = 0; n < pages.length; n++) {
    if (signal?.aborted) throw abortError("Export cancelled");
    const { source, index } = pages[n];
    const src = libs.get(source.id).getPage(index);
    const box = visibleBox(src);
    const rot = pageRotation(src);
    if (invert && (settings.invertAll || !(await isLightSourcePage(source, index)))) {
      whiteUnderlay(libs.get(source.id), src, box);
      src.drawRectangle({ x: box.x, y: box.y, width: box.width, height: box.height, color: rgb(1, 1, 1), blendMode: BlendMode.Difference });
    }
    if (settings.logo) drawLogo(src, displayBoxToUser(box, rot, settings.logo), settings.logo.shape);
    const embedded = await out.embedPage(src, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
    const sideways = rot === 90 || rot === 270;
    const k = n % per;
    if (k === 0) sheetPage = out.addPage(geom.sheet);
    const pl = placeSlide(k, sideways ? embedded.height : embedded.width, sideways ? embedded.width : embedded.height, geom);
    const fit = pl.width / (sideways ? embedded.height : embedded.width);
    // pdf-lib rotates counter-clockwise about (x, y); /Rotate turns the page clockwise
    const anchor = { 0: [pl.x, pl.y], 90: [pl.x, pl.y + pl.height], 180: [pl.x + pl.width, pl.y + pl.height], 270: [pl.x + pl.width, pl.y] }[rot];
    sheetPage.drawPage(embedded, { x: anchor[0], y: anchor[1], width: embedded.width * fit, height: embedded.height * fit, rotate: degrees(-rot) });
    if (settings.cutLines) drawCutLines(sheetPage, pl, geom);
    if (k === per - 1 || n === pages.length - 1) onProgress({ done: n + 1, total: pages.length, stage: "Placing pages" });
  }
}

/** The part of the page a viewer shows: CropBox clipped to MediaBox, as pdf.js renders it. */
function visibleBox(page) {
  const norm = (r) => ({ x0: Math.min(r.x, r.x + r.width), y0: Math.min(r.y, r.y + r.height), x1: Math.max(r.x, r.x + r.width), y1: Math.max(r.y, r.y + r.height) });
  const m = norm(page.getMediaBox()), c = norm(page.getCropBox());
  const x0 = Math.max(m.x0, c.x0), y0 = Math.max(m.y0, c.y0), x1 = Math.min(m.x1, c.x1), y1 = Math.min(m.y1, c.y1);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : { x: m.x0, y: m.y0, width: m.x1 - m.x0, height: m.y1 - m.y0 };
}

/** /Rotate normalised to 0, 90, 180 or 270 (pdf.js ignores values that are not multiples of 90). */
function pageRotation(page) {
  const a = page.getRotation().angle;
  return a % 90 === 0 ? ((a % 360) + 360) % 360 : 0;
}

/** A box given in percent of the page as displayed (rotation applied, origin top-left) in PDF user space. */
function displayBoxToUser(box, rot, L) {
  const at = (u, v) => rot === 90 ? [box.x + v * box.width, box.y + u * box.height]
    : rot === 180 ? [box.x + (1 - u) * box.width, box.y + v * box.height]
    : rot === 270 ? [box.x + (1 - v) * box.width, box.y + (1 - u) * box.height]
    : [box.x + u * box.width, box.y + (1 - v) * box.height];
  const [ax, ay] = at(L.x / 100, L.y / 100), [bx, by] = at((L.x + L.width) / 100, (L.y + L.height) / 100);
  return { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) };
}

/** Paint the page white underneath its content, so the Difference blend has a backdrop on pages that never paint one. */
function whiteUnderlay(doc, page, box) {
  const ops = [pushGraphicsState(), setFillingRgbColor(1, 1, 1), rectangle(box.x, box.y, box.width, box.height), fill(), popGraphicsState()];
  const ref = doc.context.register(doc.context.contentStream(ops));
  page.node.normalize();
  const contents = page.node.lookup(PDFName.of("Contents"));
  if (contents instanceof PDFArray) contents.insert(0, ref);
  else page.node.set(PDFName.of("Contents"), doc.context.obj([ref, page.node.get(PDFName.of("Contents"))].filter(Boolean)));
}

function drawLogo(page, r, shape) {
  if (shape === "rectangle") page.drawRectangle({ ...r, color: rgb(1, 1, 1) });
  else page.drawEllipse({ x: r.x + r.width / 2, y: r.y + r.height / 2, xScale: r.width / 2, yScale: r.height / 2, color: rgb(1, 1, 1) });
}

/** Smart Invert leaves light pages alone; the vector path decides from a small render of the page. */
async function isLightSourcePage(source, index) {
  const { ctx, canvas } = await renderPage(source, index, { width: 160 });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  canvas.width = canvas.height = 0;
  return isLightPage(img.data, img.width, img.height);
}

/**
 * Render, filter and embed each page as an image. Pages render one at a time (pdf.js) and filter
 * in parallel (workers), but at most one more than the pool has workers are in flight, so memory stays
 * at a few page images however many slides share a sheet.
 */
async function placeRaster(out, pages, settings, geom, { pool, onProgress, signal }) {
  const edits = settings.pageEdits || {};
  const per = geom.rows * geom.cols;
  const scale = renderScale(pages.length, settings.dpi, isMobileDevice());
  const png = settings.filters.includes("threshold");
  const q = jpegQuality(settings.dpi);
  const work = document.createElement("canvas");
  const encode = document.createElement("canvas");
  const inFlight = []; // filtered images, in page order
  let placed = 0;
  let sheetPage = null;
  const placeNext = async () => {
    const img = await inFlight.shift();
    if (signal?.aborted) throw abortError("Export cancelled");
    encode.width = img.width;
    encode.height = img.height;
    encode.getContext("2d").putImageData(img, 0, 0);
    const bytes = await canvasToBytes(encode, png, q);
    const im = png ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    const k = placed % per;
    if (k === 0) sheetPage = out.addPage(geom.sheet);
    const pl = placeSlide(k, im.width, im.height, geom);
    sheetPage.drawImage(im, { x: pl.x, y: pl.y, width: pl.width, height: pl.height });
    if (settings.cutLines) drawCutLines(sheetPage, pl, geom);
    placed++;
    onProgress({ done: placed, total: pages.length, stage: "Processing pages" });
    if (k === per - 1) await new Promise((r) => setTimeout(r, 0)); // let the page breathe between sheets
  };
  try {
    for (const { source, index } of pages) {
      if (signal?.aborted) throw abortError("Export cancelled");
      const { ctx, canvas } = await renderPage(source, index, { scale, canvas: work, intent: "print" });
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const edit = edits[`${source.id}:${index}`];
      const filter = settings.filters.length || settings.logo || hasEdit(edit);
      inFlight.push(filter ? pool.run(img, filterMessage(settings, hasEdit(edit) ? edit : null), { transfer: true }) : Promise.resolve(img));
      if (inFlight.length > pool.size) await placeNext(); // one page past the pool keeps rendering overlapped with filtering
    }
    while (inFlight.length) await placeNext();
  } finally {
    // after a failure or cancel, wait for jobs still in the workers so their results are released
    await Promise.allSettled(inFlight.splice(0));
    work.width = work.height = encode.width = encode.height = 0;
  }
}

function drawCutLines(page, pl, geom) {
  const { cell } = pl;
  const grey = rgb(0.75, 0.75, 0.78);
  if (pl.row < geom.rows - 1) page.drawLine({ start: { x: cell.x, y: cell.y }, end: { x: cell.x + cell.w, y: cell.y }, thickness: 0.4, color: grey, dashArray: [3, 3] });
  if (pl.col < geom.cols - 1) page.drawLine({ start: { x: cell.x + cell.w, y: cell.y }, end: { x: cell.x + cell.w, y: cell.y + cell.h }, thickness: 0.4, color: grey, dashArray: [3, 3] });
}

/** "n / total" centred in the bottom margin, sized to fit it, so it never touches a slide. */
async function numberSheets(doc, marginMm) {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const m = marginPt(marginMm);
  const size = Math.min(8, m * 0.75);
  const y = (m - font.heightAtSize(size, { descender: false })) / 2;
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const text = `${i + 1} / ${pages.length}`;
    const { width } = p.getSize();
    p.drawText(text, { x: (width - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color: rgb(0.45, 0.45, 0.5) });
  });
}

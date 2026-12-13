// Document loading (pdf.js), filter worker pool and the print-ready PDF exporter (pdf-lib).
import * as pdfjs from "../vendor/pdfjs/pdf.min.mjs";
import { PDFDocument, BlendMode, StandardFonts, rgb } from "../vendor/pdf-lib.esm.min.js";
import { capViewport, jpegQuality, pickPipeline, placeSlide, renderScale, sheetSize, isMobileDevice } from "./layout.js";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
const PDFJS_ASSETS = {
  cMapUrl: new URL("../vendor/pdfjs/cmaps/", import.meta.url).href,
  cMapPacked: true,
  standardFontDataUrl: new URL("../vendor/pdfjs/standard_fonts/", import.meta.url).href,
  wasmUrl: new URL("../vendor/pdfjs/wasm/", import.meta.url).href,
  iccUrl: new URL("../vendor/pdfjs/iccs/", import.meta.url).href,
};

// ------------------------------------------------------------------ documents
export async function openPdf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data: bytes.slice(), ...PDFJS_ASSETS }).promise;
  return { name: file.name, size: file.size, bytes, doc, pageCount: doc.numPages };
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
export class FilterPool {
  constructor(size = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1))) {
    this.workers = Array.from({ length: size }, () => new Worker(new URL("./filter-worker.js", import.meta.url), { type: "module" }));
    this.idle = [...this.workers];
    this.queue = [];
    this.pending = new Map();
    this.nextId = 1;
    for (const w of this.workers) {
      w.onmessage = (e) => {
        const job = this.pending.get(e.data.id);
        this.pending.delete(e.data.id);
        this.idle.push(w);
        this.#pump();
        if (!job) return;
        if (e.data.error) job.reject(new Error(e.data.error));
        else job.resolve(new ImageData(new Uint8ClampedArray(e.data.buffer), job.width, job.height));
      };
    }
  }
  /** Process ImageData; resolves to a new ImageData. */
  run(imageData, msg) {
    return new Promise((resolve, reject) => {
      const buffer = imageData.data.buffer.slice(0);
      this.queue.push({ id: this.nextId++, buffer, width: imageData.width, height: imageData.height, msg, resolve, reject });
      this.#pump();
    });
  }
  #pump() {
    while (this.idle.length && this.queue.length) {
      const job = this.queue.shift();
      const w = this.idle.pop();
      this.pending.set(job.id, job);
      w.postMessage({ id: job.id, buffer: job.buffer, width: job.width, height: job.height, msg: job.msg }, [job.buffer]);
    }
  }
}

// ------------------------------------------------------------------ export
const abortError = () => new DOMException("Export cancelled", "AbortError");

function canvasToBytes(canvas, png, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) return reject(new Error("Could not encode a page image"));
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, png ? "image/png" : "image/jpeg", png ? undefined : quality);
  });
}

function filterMessage(settings, pageEdit) {
  return {
    filters: settings.filters,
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
  const edits = settings.pageEdits || {};
  const anyEdits = pages.some((p) => hasEdit(edits[`${p.source.id}:${p.index}`]));
  const rotated = await anyRotated(pages);
  let pipeline = pickPipeline(settings.filters, settings.preserve, anyEdits);
  if (pipeline === "vector" && rotated) pipeline = "raster";

  const out = await PDFDocument.create();
  const sheet = sheetSize(settings.paper, settings.orientation);
  const per = settings.rows * settings.cols;
  const geom = { sheet, rows: settings.rows, cols: settings.cols, marginMm: settings.margin, order: settings.order };
  const sheets = Math.ceil(pages.length / per);

  if (pipeline === "vector") {
    const prepared = new Map();
    for (let s = 0; s < sheets; s++) {
      if (signal?.aborted) throw abortError();
      const page = out.addPage(sheet);
      const chunk = pages.slice(s * per, s * per + per);
      for (let k = 0; k < chunk.length; k++) {
        const { source, index } = chunk[k];
        let lib = prepared.get(source.id);
        if (!lib) {
          lib = await PDFDocument.load(source.bytes, { ignoreEncryption: true });
          prepared.set(source.id, lib);
          prepareVectorPages(lib, settings);
        }
        const [embedded] = await out.embedPdf(lib, [index]);
        const pl = placeSlide(k, embedded.width, embedded.height, geom);
        page.drawPage(embedded, { x: pl.x, y: pl.y, width: pl.width, height: pl.height });
        if (settings.cutLines) drawCutLines(page, pl, geom);
      }
      onProgress({ done: Math.min(pages.length, (s + 1) * per), total: pages.length, stage: "Placing pages" });
    }
  } else {
    const scale = renderScale(pages.length, settings.dpi, isMobileDevice());
    const png = settings.filters.includes("threshold");
    const q = jpegQuality(settings.dpi);
    const work = document.createElement("canvas");
    const encode = document.createElement("canvas");
    let done = 0;
    for (let s = 0; s < sheets; s++) {
      const page = out.addPage(sheet);
      const chunk = pages.slice(s * per, s * per + per);
      const images = [];
      // render sequentially (pdf.js), filter in parallel (workers)
      const filtered = [];
      for (const { source, index } of chunk) {
        if (signal?.aborted) throw abortError();
        const { ctx, canvas } = await renderPage(source, index, { scale, canvas: work, intent: "print" });
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const edit = edits[`${source.id}:${index}`];
        filtered.push(settings.filters.length || settings.logo || hasEdit(edit) ? pool.run(img, filterMessage(settings, hasEdit(edit) ? edit : null)) : Promise.resolve(img));
      }
      for (const job of filtered) {
        const img = await job;
        if (signal?.aborted) throw abortError();
        encode.width = img.width;
        encode.height = img.height;
        encode.getContext("2d").putImageData(img, 0, 0);
        const bytes = await canvasToBytes(encode, png, q);
        images.push(png ? await out.embedPng(bytes) : await out.embedJpg(bytes));
        done++;
        onProgress({ done, total: pages.length, stage: "Processing pages" });
      }
      images.forEach((im, k) => {
        const pl = placeSlide(k, im.width, im.height, geom);
        page.drawImage(im, { x: pl.x, y: pl.y, width: pl.width, height: pl.height });
        if (settings.cutLines) drawCutLines(page, pl, geom);
      });
      await new Promise((r) => setTimeout(r, 0));
    }
    work.width = work.height = encode.width = encode.height = 0;
  }
  if (settings.pageNumbers) await numberSheets(out);
  onProgress({ done: pages.length, total: pages.length, stage: "Saving PDF" });
  const bytes = await out.save({ useObjectStreams: false });
  return { bytes, pipeline, sheets };
}

async function anyRotated(pages) {
  for (const { source, index } of pages) {
    const p = await source.doc.getPage(index + 1);
    if (p.rotate % 360 !== 0) return true;
  }
  return false;
}

function prepareVectorPages(lib, settings) {
  const invert = settings.filters.includes("invert");
  if (!invert && !settings.logo) return;
  for (const page of lib.getPages()) {
    const { width, height } = page.getSize();
    const { x: ox, y: oy } = page.getMediaBox();
    if (invert) page.drawRectangle({ x: ox, y: oy, width, height, color: rgb(1, 1, 1), blendMode: BlendMode.Difference });
    if (settings.logo) {
      const L = settings.logo;
      const x = ox + (L.x / 100) * width, w = (L.width / 100) * width, h = (L.height / 100) * height;
      const y = oy + height - (L.y / 100) * height - h;
      if (L.shape === "rectangle") page.drawRectangle({ x, y, width: w, height: h, color: rgb(1, 1, 1) });
      else page.drawEllipse({ x: x + w / 2, y: y + h / 2, xScale: w / 2, yScale: h / 2, color: rgb(1, 1, 1) });
    }
  }
}

function drawCutLines(page, pl, geom) {
  const { cell } = pl;
  const grey = rgb(0.75, 0.75, 0.78);
  if (pl.row < geom.rows - 1) page.drawLine({ start: { x: cell.x, y: cell.y }, end: { x: cell.x + cell.w, y: cell.y }, thickness: 0.4, color: grey, dashArray: [3, 3] });
  if (pl.col < geom.cols - 1) page.drawLine({ start: { x: cell.x + cell.w, y: cell.y }, end: { x: cell.x + cell.w, y: cell.y + cell.h }, thickness: 0.4, color: grey, dashArray: [3, 3] });
}

async function numberSheets(doc) {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const text = `${i + 1} / ${pages.length}`;
    const size = 8;
    const { width } = p.getSize();
    p.drawText(text, { x: (width - font.widthOfTextAtSize(text, size)) / 2, y: 4, size, font, color: rgb(0.45, 0.45, 0.5) });
  });
}

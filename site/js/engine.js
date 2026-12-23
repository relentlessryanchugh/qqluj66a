// Document loading (pdf.js), filter worker pool and the print-ready PDF exporter (pdf-lib).
import * as pdfjs from "../vendor/pdfjs/pdf.min.mjs";
import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFRawStream, BlendMode, LineCapStyle, StandardFonts, appendBezierCurve, clip, closePath, concatTransformationMatrix, degrees, drawObject, endPath, fill, lineTo, moveTo, popGraphicsState, pushGraphicsState, rectangle, rgb, setFillingRgbColor } from "../vendor/pdf-lib.esm.min.js";
import { INK_WINDOW, isLightPage, tuneActive } from "./filters.js?v=f1d9b556db";
import { shiftMask, zoneRegions } from "./zones.js?v=f1d9b556db";
import { placeMasks } from "./track.js?v=f1d9b556db";
import { paperSheets, printSides } from "./booklet.js?v=f1d9b556db";
import { paperShapes, sheetNumberDecor, sheetOver, sheetUnder } from "./sheet-styles.js?v=f1d9b556db";
import { JPEG_QUALITY, capViewport, cornerRadius, exportScale, inkWindowFor, notePageDecor, pickPipeline, placeOnSheet, resolveLayout, roundedRectPath, slideNumberDecor, slotDecor, isMobileDevice } from "./layout.js?v=f1d9b556db";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
const PDFJS_ASSETS = {
  cMapUrl: new URL("../vendor/pdfjs/cmaps/", import.meta.url).href,
  cMapPacked: true,
  standardFontDataUrl: new URL("../vendor/pdfjs/standard_fonts/", import.meta.url).href,
  wasmUrl: new URL("../vendor/pdfjs/wasm/", import.meta.url).href,
  iccUrl: new URL("../vendor/pdfjs/iccs/", import.meta.url).href,
};

// ------------------------------------------------------------------ documents
/** Why a file could not be opened: "password", "no-pages", "too-heavy", "too-many", "too-large" or "unreadable" (cause holds the pdf.js error). */
export class PdfOpenError extends Error {
  constructor(reason, cause) {
    super(`PDF could not be opened (${reason})`, { cause });
    this.name = "PdfOpenError";
    this.reason = reason;
  }
}

// More than this is not a set of notes: opening it would only freeze the tab or run it out of memory.
const MAX_FILE_BYTES = 1024 ** 3, MAX_PDF_PAGES = 5000;
export const TOO_BIG = { "too-heavy": "too big to open (over 1 GB)", "too-many": "too long to open (over 5,000 pages)" };

export async function openPdf(file) {
  if (file.size > MAX_FILE_BYTES) throw new PdfOpenError("too-heavy");
  const bytes = new Uint8Array(await file.arrayBuffer());
  // maxImageSize: pdf.js skips any embedded image above this many pixels instead of decoding it, so a crafted
  // PDF cannot exhaust memory (A4 scanned at 600 dpi is 35 MP)
  const task = pdfjs.getDocument({ data: bytes.slice(), maxImageSize: MAX_DECODE_PIXELS, ...PDFJS_ASSETS });
  let doc;
  try {
    doc = await task.promise;
  } catch (err) {
    await task.destroy(); // stops the pdf.js worker started for this file
    throw new PdfOpenError(err?.name === "PasswordException" ? "password" : "unreadable", err);
  }
  try {
    if (doc.numPages === 0) throw new PdfOpenError("no-pages");
    if (doc.numPages > MAX_PDF_PAGES) throw new PdfOpenError("too-many");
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

// ------------------------------------------------------------------ photos and screenshots
export const IMAGE_TYPES = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };
const MAX_IMAGE_SIDE = 3200; // a 12 MP phone photo is decoded at most this big: enough for A4 at ~270 dpi
const MAX_IMAGE_PIXELS = 8e6;
/** Largest image (or image inside a PDF) that is decoded at all: about 400 MB of pixels. Bigger ones are refused
 * from their header before any decoding, so a small file that declares a huge size cannot freeze the tab. */
export const MAX_DECODE_PIXELS = 100e6;

/** Format and pixel size from the file header, without decoding: { format, width, height }, or null when the
 * header is not one of JPEG, PNG, WebP, GIF or BMP or is cut short. */
export function imageHeader(b) {
  if (!b || b.length < 30) return null;
  const be16 = (p) => (b[p] << 8) | b[p + 1], le16 = (p) => b[p] | (b[p + 1] << 8);
  const le24 = (p) => b[p] | (b[p + 1] << 8) | (b[p + 2] << 16);
  const be32 = (p) => ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3];
  const le32 = (p) => b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24);
  const format = sniffImage(b);
  const out = (width, height) => ({ format, width, height });
  if (format === "png") return out(be32(16), be32(20));
  if (format === "jpeg") {
    for (let p = 2; p + 9 < b.length;) {
      if (b[p] !== 0xff) return null;
      const m = b[p + 1];
      if (m === 0xff) { p++; continue; } // fill byte
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { p += 2; continue; } // markers without a length
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return out(be16(p + 7), be16(p + 5)); // SOFn
      if (m === 0xd9 || m === 0xda) return null; // image data before any frame header
      p += 2 + be16(p + 2);
    }
    return null;
  }
  if (format === "webp") {
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === "VP8X") return out(1 + le24(24), 1 + le24(27));
    if (chunk === "VP8L") return out(1 + (b[21] | ((b[22] & 0x3f) << 8)), 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)));
    if (chunk === "VP8 ") return out(le16(26) & 0x3fff, le16(28) & 0x3fff);
    return null;
  }
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { format: "gif", width: le16(6), height: le16(8) };
  if (b[0] === 0x42 && b[1] === 0x4d) return { format: "bmp", width: Math.abs(le32(18)), height: Math.abs(le32(22)) };
  return null;
}

/** Pixel size of any image the browser can open, checked before decoding: from the header when this file knows the
 * format, otherwise from an <img> that has read only its metadata. Throws PdfOpenError("too-large") above
 * MAX_DECODE_PIXELS and PdfOpenError("unreadable") when no size can be found. */
export async function checkImageSize(blob, bytes = null) {
  bytes ??= new Uint8Array(await blob.arrayBuffer());
  let size = imageHeader(bytes);
  if (!size) {
    const url = URL.createObjectURL(blob);
    try {
      size = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => resolve(null);
        img.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (!size || !size.width || !size.height) throw new PdfOpenError("unreadable");
  if (size.width * size.height > MAX_DECODE_PIXELS) throw new PdfOpenError("too-large");
  return size;
}

function sniffImage(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  return null;
}

/** EXIF orientation (1–8) of a JPEG, 1 when it has none. */
export function jpegOrientation(b) {
  let p = 2;
  while (p + 4 < b.length && b[p] === 0xff) {
    const marker = b[p + 1], len = (b[p + 2] << 8) | b[p + 3];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
      const t = p + 10, le = b[t] === 0x49;
      const u16 = (o) => (le ? b[t + o] | (b[t + o + 1] << 8) : (b[t + o] << 8) | b[t + o + 1]);
      const u32 = (o) => (le ? (b[t + o] | (b[t + o + 1] << 8) | (b[t + o + 2] << 16)) + b[t + o + 3] * 2 ** 24 : b[t + o] * 2 ** 24 + ((b[t + o + 1] << 16) | (b[t + o + 2] << 8) | b[t + o + 3]));
      const ifd = u32(4), n = u16(ifd);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (t + e + 10 > b.length) break;
        if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
      }
      return 1;
    }
    p += 2 + len;
  }
  return 1;
}

/** Decode an image with its EXIF rotation applied (createImageBitmap, or an <img> where that option is missing). */
/** Decode upright (EXIF applied). With w and h, the browser decodes straight to that size, so a big photo never
 * occupies its full resolution in memory. */
async function decodeImage(blob, w = 0, h = 0) {
  if (typeof createImageBitmap === "function") {
    const size = w && h ? { resizeWidth: w, resizeHeight: h, resizeQuality: "high" } : {};
    try { return await createImageBitmap(blob, { imageOrientation: "from-image", ...size }); } catch { /* option unsupported: try plainer ways */ }
    try { return await createImageBitmap(blob); } catch { /* fall through to <img> */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Open a JPG, PNG or WebP as a one-page source, sized so the default sharpness renders it at its own resolution. */
export async function openImage(file) {
  if (file.size > MAX_FILE_BYTES) throw new PdfOpenError("too-heavy");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = sniffImage(bytes);
  if (!format) throw new PdfOpenError("unreadable");
  const blob = new Blob([bytes], { type: `image/${format}` });
  const head = await checkImageSize(blob, bytes); // refuses decompression bombs before decoding
  const orientation = format === "jpeg" ? jpegOrientation(bytes) : 1;
  const [w0, h0] = orientation >= 5 ? [head.height, head.width] : [head.width, head.height]; // 5–8 turn the photo a quarter
  const k = Math.min(1, MAX_IMAGE_SIDE / Math.max(w0, h0), Math.sqrt(MAX_IMAGE_PIXELS / (w0 * h0)));
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  let pic;
  try {
    pic = await decodeImage(blob, w, h); // proves the file decodes, at the small size only
  } catch (err) {
    throw new PdfOpenError("unreadable", err);
  }
  const ok = pic.width > 0 && pic.height > 0;
  pic.close?.();
  if (!ok) throw new PdfOpenError("unreadable");
  return {
    kind: "image", name: file.name, size: file.size, bytes, format, orientation,
    pixelSize: [w, h], pageCount: 1, pageSizes: [[w / 2, h / 2]],
  };
}

/** Draw an image source onto a white canvas at the requested size (the same contract as a PDF page). */
async function renderImage(source, { scale = 1, width = null, canvas = null }) {
  const [pw, ph] = source.pageSizes[0];
  const s = width ? width / pw : scale;
  const cap = capViewport(pw * s, ph * s);
  canvas ??= document.createElement("canvas");
  canvas.width = Math.max(1, cap.w);
  canvas.height = Math.max(1, cap.h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true, alpha: false });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const pic = await decodeImage(new Blob([source.bytes], { type: `image/${source.format}` }), canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(pic, 0, 0, canvas.width, canvas.height);
  pic.close?.();
  return { canvas, ctx, rotation: 0, imageBoxes: [] };
}

const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

/**
 * Where the page paints raster images, in pixels of the rendered canvas, read from pdf.js's operator
 * list (CTM tracked through save/restore, form XObjects and transparency groups). Keep diagrams uses
 * them to protect pictures that have no light box of their own. Best effort: [] on any failure.
 */
async function imageBoxes(page, viewport, intent) {
  try {
    const { fnArray, argsArray } = await page.getOperatorList({ intent });
    const O = pdfjs.OPS, stack = [], boxes = [];
    let m = [1, 0, 0, 1, 0, 0];
    for (let i = 0; i < fnArray.length; i++) {
      const fn = fnArray[i], args = argsArray[i];
      if (fn === O.save) stack.push(m);
      else if (fn === O.restore) m = stack.pop() || m;
      else if (fn === O.transform) m = mul(m, args);
      else if (fn === O.paintFormXObjectBegin) { stack.push(m); if (Array.isArray(args?.[0]) && args[0].length === 6) m = mul(m, args[0]); }
      else if (fn === O.paintFormXObjectEnd) m = stack.pop() || m;
      else if (fn === O.beginGroup) { stack.push(m); const g = args?.[0]; if (Array.isArray(g?.matrix) && g.matrix.length === 6) m = mul(m, g.matrix); }
      else if (fn === O.endGroup) m = stack.pop() || m;
      else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject) {
        const t = mul(viewport.transform, m);
        const xs = [t[4], t[0] + t[4], t[2] + t[4], t[0] + t[2] + t[4]], ys = [t[5], t[1] + t[5], t[3] + t[5], t[1] + t[3] + t[5]];
        boxes.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
      }
    }
    return boxes;
  } catch (err) {
    console.warn("Could not read the page's images", err);
    return [];
  }
}

/** What a PDF page is made of, for the preserve detector: its operator list, text and size at scale 1. */
export async function readPage(source, pageIndex) {
  const page = await source.doc.getPage(pageIndex + 1);
  const [opList, text] = await Promise.all([page.getOperatorList(), page.getTextContent()]);
  return { opList, text, viewport: page.getViewport({ scale: 1 }), OPS: pdfjs.OPS };
}

/** Render one page to an opaque white canvas. Returns { canvas, ctx, rotation, imageBoxes } (imageBoxes only with images: true). */
/** A note page added in the app: white, with whatever its draw(ctx, w, h) adds (its lines or dots). */
function renderBlank(source, { scale = 1, width = null, canvas = null }) {
  const [pw, ph] = source.pageSizes[0];
  const cap = capViewport(pw * (width ? width / pw : scale), ph * (width ? width / pw : scale));
  canvas ??= document.createElement("canvas");
  canvas.width = Math.max(1, cap.w);
  canvas.height = Math.max(1, cap.h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true, alpha: false });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  source.draw?.(ctx, canvas.width, canvas.height);
  return { ctx, canvas, imageBoxes: [] };
}

export async function renderPage(source, pageIndex, { scale = 1, width = null, canvas = null, intent = "display", images = false } = {}) {
  if (source.kind === "image") return renderImage(source, { scale, width, canvas });
  if (source.kind === "blank") return renderBlank(source, { scale, width, canvas });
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
  const boxes = images ? await imageBoxes(page, viewport, intent) : null; // before cleanup: reuses the operator list just rendered
  page.cleanup();
  return { canvas, ctx, rotation: page.rotate, imageBoxes: boxes };
}

// ------------------------------------------------------------------ filter pool
const abortError = (what = "Cancelled") => new DOMException(what, "AbortError");

export class FilterPool {
  /** url: the worker script. It answers each job with { encoded }, { buffer } or, for any other output, { result }. */
  constructor(size = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1)), url = new URL("./filter-worker.js?v=f1d9b556db", import.meta.url)) {
    this.size = size;
    this.url = url;
    this.workers = new Set();
    this.idle = [];
    this.busy = new Map(); // worker -> the job it is running
    this.queue = [];
    for (let i = 0; i < size; i++) this.#spawn();
  }
  #spawn() {
    const w = new Worker(this.url, { type: "module" });
    w.onmessage = (e) => {
      const job = this.busy.get(w);
      this.busy.delete(w);
      this.idle.push(w);
      this.#pump();
      if (!job) return;
      if (e.data.error) job.reject(new Error(e.data.error));
      else if (e.data.result) job.resolve(e.data.result);
      else if (e.data.encoded) job.resolve({ encoded: new Uint8Array(e.data.encoded), gray4: e.data.gray4, width: job.width, height: job.height, filterMs: e.data.ms, maskShifts: e.data.shifts });
      else { const img = new ImageData(new Uint8ClampedArray(e.data.buffer), job.width, job.height); img.filterMs = e.data.ms; img.maskShifts = e.data.shifts; job.resolve(img); }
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
   * urgent: the job goes ahead of queued ones (the page on screen before background thumbnails).
   */
  run(imageData, msg, { transfer = false, signal, urgent = false } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(abortError()); return; }
      const buffer = transfer ? imageData.data.buffer : imageData.data.buffer.slice(0);
      const job = { buffer, width: imageData.width, height: imageData.height, msg, resolve, reject };
      signal?.addEventListener("abort", () => {
        const k = this.queue.indexOf(job);
        if (k >= 0) { this.queue.splice(k, 1); reject(abortError()); }
      }, { once: true });
      if (!this.workers.size) this.#spawn();
      if (urgent) this.queue.unshift(job); else this.queue.push(job);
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

/** The logo masks for one page, each with its known shift there (settings.maskShift) or its template to search with. */
function masksFor(settings, key) {
  return (settings.masks || []).map((m) => ({ ...m, shift: settings.maskShift?.(key, m) || null }));
}

function filterMessage(settings, pageEdit, found, imageBoxes = null, key = "") {
  return {
    tune: tuneActive(settings.tune) ? settings.tune : undefined,
    filters: settings.filters,
    regions: found?.regions || null,
    imageBoxes,
    invertAll: !!settings.invertAll,
    preserveImages: settings.preserve,
    weight: settings.weight,
    masks: masksFor(settings, key),
    finalTouch: pageEdit || undefined,
  };
}

function hasEdit(edit) {
  return !!edit && ((edit.invertMode && edit.invertMode !== "auto") || edit.brightnessOffset || edit.contrastOffset
    || edit.deepenInk || edit.skipLogoRemoval || edit.regions?.length);
}

/**
 * Per-page edit plus the zones that apply to the page. Protect zones only matter when a style changes
 * pixels; Invert and White-out zones always apply.
 */
function editFor(settings, page) {
  const key = `${page.source.id}:${page.index}`;
  const edit = (settings.pageEdits || {})[key];
  const regions = zoneRegions(settings.zones, key, settings.filters.length > 0 && edit?.invertMode !== "keep-original");
  return regions.length ? { ...(edit || {}), regions } : edit;
}

/**
 * pages: [{ source, index }] in output order. settings: see app.js defaults, plus findKept(page), a promise of what
 * the detector wants kept on a page (preserve.js).
 * Returns { bytes, pipeline, sheets }.
 */
export async function exportPdf(pages, settings, { pool, onProgress = () => {}, signal } = {}) {
  const { rows, cols } = settings;
  if (settings.presetId === "custom" && (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1)) throw new Error(`Invalid layout: ${rows} × ${cols} slides per sheet`);
  // fine-tune changes pixels, so like a page edit it needs the image pipeline
  const anyEdits = tuneActive(settings.tune) || pages.some((p) => !isNote(p) && hasEdit(editFor(settings, p)));
  let pipeline = pickPipeline(settings.filters, settings.preserve, anyEdits);
  let libs = null;
  if (pipeline === "vector") {
    libs = await loadVectorSources(pages);
    if (!libs) pipeline = "raster"; // an encrypted source: pdf-lib cannot decrypt it, pdf.js rendering can
  }

  const out = await PDFDocument.create();
  const geom = resolveLayout(settings);
  geom.font = (geom.header && geom.preset.hasHeader) || geom.slideNums || settings.pageNumbers ? await out.embedFont(StandardFonts.Helvetica) : null;
  const count = Math.ceil(pages.length / geom.per), paper = paperPages(out, count, settings, geom);

  if (pipeline === "vector") await placeVector(out, pages, libs, settings, geom, { paper, onProgress, signal });
  else await placeRaster(out, pages, settings, geom, { pool, paper, onProgress, signal });
  paper.finish();
  onProgress({ done: pages.length, total: pages.length, stage: "Saving PDF" });
  const bytes = await out.save({ useObjectStreams: false });
  return { bytes, pipeline, sheets: paperSheets(count, geom.booklet) };
}

const isNote = (page) => page.source.kind === "blank";

/** An added page's slot, as vectors: a note page's frame and lines, or a blank slide's border and number on the bare paper. */
function placeNote(sheetPage, page, k, geom, number) {
  const [w, h] = page.source.pageSizes[0], pl = placeOnSheet(k, w, h, geom);
  if (!page.empty) { drawShapes(sheetPage, notePageDecor(pl, geom), geom); return; }
  drawDecor(sheetPage, pl, geom);
  number(sheetPage, pl);
}

/** Numbers the slides of an export in print order, blank ones too; note pages get none and do not count. */
function slideCounter(geom) {
  let n = geom.slideNums ? geom.slideNums.start : 0;
  return (sheetPage, pl) => { if (geom.slideNums) drawShapes(sheetPage, slideNumberDecor(pl, n++, geom.slideNums), geom); };
}

/** pdf-lib copies of every source used, or null when one of them is encrypted. */
async function loadVectorSources(pages) {
  const libs = new Map();
  for (const { source } of pages) {
    if (libs.has(source.id) || source.kind === "image" || source.kind === "blank") continue;
    const lib = await PDFDocument.load(source.bytes, { ignoreEncryption: true });
    if (lib.isEncrypted) return null;
    libs.set(source.id, lib);
  }
  return libs;
}

/** Embed the original pages (text stays vector). Invert and logo removal are drawn over each page. */
async function placeVector(out, pages, libs, settings, geom, { paper, onProgress, signal }) {
  const per = geom.per;
  const invert = settings.filters.includes("invert");
  const number = slideCounter(geom);
  let sheetPage = null;
  for (let n = 0; n < pages.length; n++) {
    if (signal?.aborted) throw abortError("Export cancelled");
    const { source, index } = pages[n];
    const k = n % per;
    if (k === 0) sheetPage = paper.next();
    if (source.kind === "blank") {
      placeNote(sheetPage, pages[n], k, geom, number);
      if (k === per - 1 || n === pages.length - 1) onProgress({ done: n + 1, total: pages.length, stage: "Placing pages" });
      continue;
    }
    if (source.kind === "image") {
      number(sheetPage, await placeImageVector(out, sheetPage, source, k, settings, geom, invert));
      if (k === per - 1 || n === pages.length - 1) onProgress({ done: n + 1, total: pages.length, stage: "Placing pages" });
      continue;
    }
    const src = libs.get(source.id).getPage(index);
    const box = visibleBox(src);
    const rot = pageRotation(src);
    if (invert && (settings.invertAll || !(await isLightSourcePage(source, index)))) {
      whiteUnderlay(libs.get(source.id), src, box);
      src.drawRectangle({ x: box.x, y: box.y, width: box.width, height: box.height, color: rgb(1, 1, 1), blendMode: BlendMode.Difference });
    }
    if (settings.masks?.length) drawMasks(src, await vectorShifts(source, index, settings), settings, (u, v) => displayToUser(box, rot, u, v));
    const embedded = await out.embedPage(src, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
    const sideways = rot === 90 || rot === 270;
    const pl = placeOnSheet(k, sideways ? embedded.height : embedded.width, sideways ? embedded.width : embedded.height, geom);
    const fit = pl.width / (sideways ? embedded.height : embedded.width);
    // pdf-lib rotates counter-clockwise about (x, y); /Rotate turns the page clockwise
    const anchor = { 0: [pl.x, pl.y], 90: [pl.x, pl.y + pl.height], 180: [pl.x + pl.width, pl.y + pl.height], 270: [pl.x + pl.width, pl.y] }[rot];
    inSlot(sheetPage, pl, geom, () => sheetPage.drawPage(embedded, { x: anchor[0], y: anchor[1], width: embedded.width * fit, height: embedded.height * fit, rotate: degrees(-rot) }));
    drawDecor(sheetPage, pl, geom);
    number(sheetPage, pl);
    if (k === per - 1 || n === pages.length - 1) onProgress({ done: n + 1, total: pages.length, stage: "Placing pages" });
  }
}

/**
 * A photo or screenshot in the vector (Original) export: a JPEG without EXIF rotation and any PNG are
 * embedded byte for byte; a rotated JPEG or a WebP is drawn upright and stored as a high-quality JPEG.
 * Smart Invert and the logo box are drawn over its slot, as they are over a PDF page.
 */
async function placeImageVector(out, sheetPage, source, k, settings, geom, invert) {
  let im;
  if (source.format === "jpeg" && source.orientation === 1) im = await out.embedJpg(source.bytes);
  else if (source.format === "png") im = await out.embedPng(source.bytes);
  else {
    const { canvas } = await renderImage(source, { width: source.pixelSize[0] });
    im = await out.embedJpg(await canvasToBytes(canvas, false, 0.95));
    canvas.width = canvas.height = 0;
  }
  const [pw, ph] = source.pageSizes[0];
  const pl = placeOnSheet(k, pw, ph, geom);
  const flip = invert && (settings.invertAll || !(await isLightSourcePage(source, 0)));
  const shifts = settings.masks?.length ? await vectorShifts(source, 0, settings) : null;
  inSlot(sheetPage, pl, geom, () => {
    sheetPage.drawImage(im, { x: pl.x, y: pl.y, width: pl.width, height: pl.height });
    if (flip) sheetPage.drawRectangle({ x: pl.x, y: pl.y, width: pl.width, height: pl.height, color: rgb(1, 1, 1), blendMode: BlendMode.Difference });
    if (shifts) drawMasks(sheetPage, shifts, settings, (u, v) => [pl.x + u * pl.width, pl.y + (1 - v) * pl.height]);
  });
  drawDecor(sheetPage, pl, geom);
  return pl;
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

/** A point given as fractions of the page as displayed (rotation applied, origin top-left) in PDF user space. */
function displayToUser(box, rot, u, v) {
  return rot === 90 ? [box.x + v * box.width, box.y + u * box.height]
    : rot === 180 ? [box.x + (1 - u) * box.width, box.y + v * box.height]
    : rot === 270 ? [box.x + (1 - v) * box.width, box.y + (1 - u) * box.height]
    : [box.x + u * box.width, box.y + (1 - v) * box.height];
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

/**
 * Where each logo mask goes on one page of the vector export: the known shift, or a search on a small
 * render of the page (only when a mask still needs one).
 */
async function vectorShifts(source, index, settings) {
  const key = `${source.id}:${index}`;
  const masks = masksFor(settings, key);
  const t = masks.find((m) => !m.shift && m.track !== false && m.tpl)?.tpl;
  if (!t) return masks.map((m) => m.shift);
  const { ctx, canvas } = await renderPage(source, index, { width: t.W });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  canvas.width = canvas.height = 0;
  const shifts = placeMasks(img.data, img.width, img.height, masks);
  settings.onMaskShifts?.(key, shifts);
  return shifts;
}

/** Paint the logo masks white, each at its shift. toUser(u, v): a point of the page (fractions, top-left origin) in PDF space. */
function drawMasks(page, shifts, settings, toUser) {
  settings.masks.forEach((m, k) => {
    const g = shiftMask(m, shifts[k]?.found ? shifts[k] : null);
    const white = { color: rgb(1, 1, 1) };
    if (g.shape === "polygon") {
      // drawSvgPath flips y (SVG is y-down), so the points go in with y negated
      const d = g.points.map((p, i) => { const [x, y] = toUser(p.x, p.y); return `${i ? "L" : "M"} ${x} ${-y}`; }).join(" ");
      page.drawSvgPath(`${d} Z`, { x: 0, y: 0, ...white });
      return;
    }
    const [ax, ay] = toUser(g.x, g.y), [bx, by] = toUser(g.x + g.width, g.y + g.height);
    const r = { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) };
    if (g.shape === "rectangle") page.drawRectangle({ ...r, ...white });
    else page.drawEllipse({ x: r.x + r.width / 2, y: r.y + r.height / 2, xScale: r.width / 2, yScale: r.height / 2, ...white });
  });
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
async function placeRaster(out, pages, settings, geom, { pool, paper, onProgress, signal }) {
  const per = geom.per;
  const mobile = isMobileDevice();
  const bw = settings.filters.includes("threshold"); // sharp edges and few tones: stored without loss
  const encodeAs = bw ? { gray4: true, type: "image/png" } : { type: "image/jpeg", quality: JPEG_QUALITY[settings.quality] || JPEG_QUALITY.high };
  const tuned = tuneActive(settings.tune);
  const work = document.createElement("canvas");
  const encode = document.createElement("canvas");
  const inFlight = []; // filtered images (or note pages), in page order
  const number = slideCounter(geom);
  let placed = 0;
  let sheetPage = null;
  const placeNext = async () => {
    const img = await inFlight.shift();
    if (signal?.aborted) throw abortError("Export cancelled");
    const k = placed % per;
    if (k === 0) sheetPage = paper.next();
    if (img.note) {
      placeNote(sheetPage, img.note, k, geom, number);
      placed++;
      onProgress({ done: placed, total: pages.length, stage: "Processing pages" });
      return;
    }
    let bytes = img.encoded; // the worker encoded it (OffscreenCanvas); otherwise it is done here
    if (!bytes) {
      encode.width = img.width;
      encode.height = img.height;
      encode.getContext("2d").putImageData(img, 0, 0);
      bytes = await canvasToBytes(encode, bw, encodeAs.quality);
    }
    const pl = placeOnSheet(k, img.width, img.height, geom);
    if (img.gray4) inSlot(sheetPage, pl, geom, () => drawGray4(sheetPage, img, pl, k));
    else {
      const im = bw ? await out.embedPng(bytes) : await out.embedJpg(bytes);
      inSlot(sheetPage, pl, geom, () => sheetPage.drawImage(im, { x: pl.x, y: pl.y, width: pl.width, height: pl.height }));
    }
    drawDecor(sheetPage, pl, geom);
    number(sheetPage, pl);
    placed++;
    onProgress({ done: placed, total: pages.length, stage: "Processing pages" });
    if (signal?.aborted) throw abortError("Export cancelled");
    if (k === per - 1) await new Promise((r) => setTimeout(r, 0)); // let the page breathe between sheets
  };
  try {
    for (const [i, page] of pages.entries()) {
      const { source, index } = page;
      if (signal?.aborted) throw abortError("Export cancelled");
      if (isNote(page)) { inFlight.push(Promise.resolve({ note: page })); continue; } // drawn as vectors, never rendered
      const edit = editFor(settings, page);
      // what Keep diagrams found on the page; the next page is looked at while this one is being filtered
      const looks = (p) => settings.preserve && settings.filters.length && !isNote(p) && editFor(settings, p)?.invertMode !== "keep-original";
      const found = looks(page) ? await settings.findKept?.(page) : null;
      if (pages[i + 1] && looks(pages[i + 1])) settings.findKept?.(pages[i + 1]);
      const keepImages = looks(page) && !found;
      const size = source.pageSizes[index];
      // pixels for the chosen DPI at the size this page is printed; a photo is never scaled past its own pixels
      let scale = exportScale(size, geom, settings.dpi, pages.length, mobile, i);
      if (source.kind === "image") scale = Math.min(scale, 2);
      const { ctx, canvas, imageBoxes: boxes } = await renderPage(source, index, { scale, canvas: work, intent: "print", images: keepImages });
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const filter = settings.filters.length || settings.masks?.length || hasEdit(edit) || tuned;
      const key = `${source.id}:${index}`;
      const msg = filter ? { ...filterMessage(settings, hasEdit(edit) ? edit : null, found, boxes, key), windowSize: inkWindowFor(INK_WINDOW[settings.weight] || INK_WINDOW.standard, canvas.width, size[0]) } : { passthrough: true };
      msg.encode = encodeAs;
      const job = pool.run(img, msg, { transfer: true, signal }).then((out) => {
        if (out.maskShifts) settings.onMaskShifts?.(key, out.maskShifts);
        return out;
      });
      job.catch(() => {}); // a cancel rejects queued jobs at once; placeNext or the finally below takes the result
      inFlight.push(job);
      if (inFlight.length > pool.size) await placeNext(); // one page past the pool keeps rendering overlapped with filtering
    }
    while (inFlight.length) await placeNext();
  } finally {
    // after a failure or cancel, wait for jobs still in the workers so their results are released
    await Promise.allSettled(inFlight.splice(0));
    work.width = work.height = encode.width = encode.height = 0;
  }
}

/**
 * The paper of an export, for `count` pages filled one after another: each a sheet of its own or, in a booklet,
 * half of one side of a sheet. next() is the following page with its paper pattern and note zones drawn as vectors;
 * from then on drawing on it lands in its half. finish() completes the last one.
 */
function paperPages(out, count, settings, geom) {
  const at = new Map(), half = (page, x) => page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, 1, x, 0));
  for (const { halves } of printSides(count, geom)) {
    const page = out.addPage(geom.paper);
    for (const { page: n, x } of halves) {
      if (n !== null) { at.set(n, { page, x }); continue; }
      half(page, x); // a blank page at the end of a booklet: the bare paper
      drawShapes(page, paperShapes(geom.paperStyle, ...geom.sheet), geom);
      page.pushOperators(popGraphicsState());
    }
  }
  let n = -1;
  const finish = () => {
    if (n < 0) return;
    const { page, x } = at.get(n);
    drawShapes(page, sheetOver(geom), geom); // last, so a slide that touches the next one does not cover the line between them
    if (settings.pageNumbers) drawShapes(page, sheetNumberDecor(geom, settings, n, count), geom);
    if (x) page.pushOperators(popGraphicsState());
  };
  const next = () => {
    finish();
    const { page, x } = at.get(++n);
    if (x) half(page, x);
    drawShapes(page, sheetUnder(geom), geom);
    return page;
  };
  return { next, finish };
}

/** Draw a slide in its place: on white where the paper has a pattern (a PDF page may leave its background open), and cut to round corners. */
function inSlot(page, pl, geom, draw) {
  const r = cornerRadius(pl, geom), { x, y, width: w, height: h } = pl;
  const k = r * 0.5523; // a quarter circle as a Bezier curve
  page.pushOperators(pushGraphicsState(), ...(r ? [
    moveTo(x + r, y), lineTo(x + w - r, y), appendBezierCurve(x + w - r + k, y, x + w, y + r - k, x + w, y + r), lineTo(x + w, y + h - r), appendBezierCurve(x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h),
    lineTo(x + r, y + h), appendBezierCurve(x + r - k, y + h, x, y + h - r + k, x, y + h - r), lineTo(x, y + r), appendBezierCurve(x, y + r - k, x + r - k, y, x + r, y), closePath(), clip(), endPath(),
  ] : []));
  if (geom.paperStyle !== "blank") page.drawRectangle({ x, y, width: w, height: h, color: rgb(1, 1, 1) });
  draw();
  page.pushOperators(popGraphicsState());
}

/** A Black & White slide: 4-bit grey rows, already compressed by the worker, stored as they are. */
function drawGray4(page, img, pl, k) {
  const { context } = page.doc, dict = context.obj({});
  for (const [key, v] of Object.entries({ Type: "XObject", Subtype: "Image", ColorSpace: "DeviceGray", Filter: "FlateDecode" })) dict.set(PDFName.of(key), PDFName.of(v));
  for (const [key, v] of Object.entries({ Width: img.width, Height: img.height, BitsPerComponent: 4 })) dict.set(PDFName.of(key), PDFNumber.of(v));
  const name = page.node.newXObject(`Slide${k + 1}`, context.register(PDFRawStream.of(dict, img.encoded)));
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(pl.width, 0, 0, pl.height, pl.x, pl.y), drawObject(name), popGraphicsState());
}

/** The border around one placed slide. */
function drawDecor(page, pl, geom) {
  drawShapes(page, slotDecor(pl, geom), geom);
}

function drawShapes(page, shapes, geom) {
  for (const d of shapes) {
    const color = rgb(d.g, d.g, d.g);
    if (d.t === "line") {
      page.drawLine({ start: { x: d.x1, y: d.y1 }, end: { x: d.x2, y: d.y2 }, thickness: d.w, color, dashArray: d.dash || undefined, lineCap: d.cap === "round" ? LineCapStyle.Round : undefined });
    } else if (d.t === "rect" && d.r) {
      // rounded corners: an SVG path whose origin is the top-left corner (pdf-lib flips its y axis)
      page.drawSvgPath(roundedRectPath(d.w, d.h, d.r), { x: d.x, y: d.y + d.h, borderColor: color, borderWidth: d.lw, color: d.bg != null ? rgb(d.bg, d.bg, d.bg) : undefined });
    } else if (d.t === "rect") {
      page.drawRectangle({ x: d.x, y: d.y, width: d.w, height: d.h, ...(d.lw ? { borderColor: color, borderWidth: d.lw } : {}), color: d.bg != null ? rgb(d.bg, d.bg, d.bg) : undefined });
    } else if (d.t === "text" && geom.font) {
      page.drawText(d.text, { x: d.x, y: d.y, size: d.size, font: geom.font, color });
    }
  }
}

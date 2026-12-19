// Draws sheets: the live preview on a canvas and the finished A4 pages in the PDF, from the same shapes (sheets.js).
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, LineCapStyle, StandardFonts, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject, moveTo, lineTo, appendBezierCurve, closePath, clip, endPath } from "../../vendor/pdf-lib.esm.min.js";
import { renderPage } from "../engine.js?v=9545a89765";
import { INK_WINDOW } from "../filters.js?v=9545a89765";
import { inkWindowFor, roundedRectPath } from "../layout.js?v=9545a89765";
import { cornerRadius, fit, layoutById, pageNumber, paperShapes, separatorLines, slideBoxes, slideNumber } from "./sheets.js?v=9545a89765";
import { ensure, pool } from "./detector.js?v=9545a89765";
import { keptRegions } from "./store.js?v=9545a89765";

/** Everything on sheet n (0-based): { W, H, under: shapes below the slides, slides: [{ page, pl }], over: shapes above }. */
export function composeSheet(pages, s, n) {
  const per = layoutById(s.layout).per, { W, H, boxes } = slideBoxes(s);
  const slides = pages.slice(n * per, (n + 1) * per).map((page, k) => ({ page, number: n * per + k + 1, pl: fit(boxes[k], page.size[0], page.size[1]) }));
  const over = [];
  if (s.separator === "lines") over.push(...separatorLines(s));
  for (const { pl, number } of slides) {
    if (s.separator === "sharp" || s.separator === "rounded") over.push({ t: "frame", ...pl, r: s.separator === "rounded" ? cornerRadius(pl) : 0, lw: 1, g: 0.2 });
    if (s.slideNumbers) over.push(...slideNumber(pl, number));
  }
  if (s.pageNumbers) over.push(pageNumber(W, H, n + 1));
  return { W, H, under: paperShapes(s.paper, W, H), slides, over };
}
export const sheetCount = (pages, s) => Math.ceil(pages.length / layoutById(s.layout).per);

/** What the worker needs to process one page at a given pixel width. */
export function pageMessage(page, s, width) {
  return {
    mode: s.mode, weight: s.weight, preserve: s.preserve, regions: s.preserve ? keptRegions(page) : [],
    dark: !!page.found?.isDarkBackground, masks: s.maskOn ? s.masks : [], windowSize: inkWindowFor(INK_WINDOW.standard, width, page.size[0]),
  };
}

// ------------------------------------------------------------------ canvas
const grey = (g) => { const v = Math.round(g * 255); return `rgb(${v},${v},${v})`; };
export function paintShapes(ctx, shapes) {
  for (const d of shapes) {
    ctx.strokeStyle = ctx.fillStyle = grey(d.g ?? 0);
    if (d.t === "line") { ctx.lineWidth = d.w; ctx.beginPath(); ctx.moveTo(d.x1, d.y1); ctx.lineTo(d.x2, d.y2); ctx.stroke(); }
    else if (d.t === "dots") { ctx.beginPath(); for (let k = 0; k < d.n; k++) { const x = d.x + k * d.step; ctx.moveTo(x + d.d / 2, d.y); ctx.arc(x, d.y, d.d / 2, 0, 7); } ctx.fill(); }
    else if (d.t === "frame") { ctx.lineWidth = d.lw; ctx.stroke(new Path2D(movedPath(d, d.r))); }
    else if (d.t === "badge") { const p = new Path2D(movedPath(d, d.h / 2)); ctx.fillStyle = "#fff"; ctx.fill(p); ctx.strokeStyle = grey(0.55); ctx.lineWidth = 0.5; ctx.stroke(p); }
    else if (d.t === "text") { ctx.font = `${d.size}px Helvetica, Arial, sans-serif`; ctx.fillText(d.text, d.x, d.y); }
  }
}
/** roundedRectPath moved to the shape's place (its commands are absolute, from 0, 0). */
function movedPath({ x, y, w, h }, r) {
  const path = new Path2D(roundedRectPath(w, h, r)), out = new Path2D();
  out.addPath(path, new DOMMatrix([1, 0, 0, 1, x, y]));
  return out;
}

// ------------------------------------------------------------------ PDF
const K = 0.5523; // circle by Bezier curves
function roundedClip(x, y, w, h, r) {
  const k = r * K;
  return [moveTo(x + r, y), lineTo(x + w - r, y), appendBezierCurve(x + w - r + k, y, x + w, y + r - k, x + w, y + r), lineTo(x + w, y + h - r), appendBezierCurve(x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h),
    lineTo(x + r, y + h), appendBezierCurve(x + r - k, y + h, x, y + h - r + k, x, y + h - r), lineTo(x, y + r), appendBezierCurve(x, y + r - k, x + r - k, y, x + r, y), closePath(), clip(), endPath()];
}
function pdfShapes(page, shapes, H, font) {
  for (const d of shapes) {
    const color = rgb(d.g ?? 0, d.g ?? 0, d.g ?? 0);
    if (d.t === "line") page.drawLine({ start: { x: d.x1, y: H - d.y1 }, end: { x: d.x2, y: H - d.y2 }, thickness: d.w, color });
    // a zero-length dash with round caps prints as a dot: one short operator per row
    else if (d.t === "dots") page.drawLine({ start: { x: d.x, y: H - d.y }, end: { x: d.x + (d.n - 1) * d.step + 0.01, y: H - d.y }, thickness: d.d, color, dashArray: [0, d.step], lineCap: LineCapStyle.Round });
    else if (d.t === "frame") page.drawSvgPath(roundedRectPath(d.w, d.h, d.r), { x: d.x, y: H - d.y, borderColor: color, borderWidth: d.lw });
    else if (d.t === "badge") page.drawSvgPath(roundedRectPath(d.w, d.h, d.h / 2), { x: d.x, y: H - d.y, color: rgb(1, 1, 1), borderColor: rgb(0.55, 0.55, 0.55), borderWidth: 0.5 });
    else if (d.t === "text") page.drawText(d.text, { x: d.x, y: H - d.y, size: d.size, font, color });
  }
}

/** Put a processed slide into the PDF and return its reference. img: what worker.js sent back. */
async function embed(doc, img) {
  if (img.kind === "jpeg") return (await doc.embedJpg(img.bytes)).ref;
  const dict = doc.context.obj({});
  const entries = { Type: "XObject", Subtype: "Image", ColorSpace: "DeviceGray", Filter: "FlateDecode" };
  for (const [k, v] of Object.entries(entries)) dict.set(PDFName.of(k), PDFName.of(v));
  for (const [k, v] of Object.entries({ Width: img.width, Height: img.height, BitsPerComponent: 4 })) dict.set(PDFName.of(k), PDFNumber.of(v));
  return doc.context.register(PDFRawStream.of(dict, img.bytes));
}

const aborted = () => new DOMException("Cancelled", "AbortError");
const MAX_SIDE = 4000;
const QUALITY = { 150: 0.86, 200: 0.9, 300: 0.93 };

/**
 * Build the PDF: slides are rendered one at a time, processed in the workers (at most one more than there are
 * workers), and written into their sheet in order; every page image is released as soon as it is stored.
 * onProgress({ done, total, saving }). Returns the PDF's bytes.
 */
export async function buildPdf(pages, s, { onProgress = () => {}, signal } = {}) {
  const doc = await PDFDocument.create();
  doc.setProducer("HipedUp"); doc.setCreator("HipedUp Notes Enhancer");
  const font = s.slideNumbers || s.pageNumbers ? await doc.embedFont(StandardFonts.Helvetica) : null;
  const work = document.createElement("canvas"), flight = [], total = pages.length;
  let done = 0;
  const settle = async () => {
    const { img, page, name, pl, finish } = await flight.shift();
    if (signal?.aborted) throw aborted();
    if (img) {
      const ref = await embed(doc, img), key = page.node.newXObject(name, ref), y = page.getHeight() - pl.y - pl.h;
      page.pushOperators(pushGraphicsState(), ...(s.separator === "rounded" ? roundedClip(pl.x, y, pl.w, pl.h, cornerRadius(pl)) : []), concatTransformationMatrix(pl.w, 0, 0, pl.h, pl.x, y), drawObject(key), popGraphicsState());
    }
    finish?.();
    onProgress({ done: ++done, total });
    await new Promise((r) => setTimeout(r, 0)); // let the page breathe
  };
  try {
    for (let n = 0; n < sheetCount(pages, s); n++) {
      const sheet = composeSheet(pages, s, n), page = doc.addPage([sheet.W, sheet.H]);
      pdfShapes(page, sheet.under, sheet.H, font);
      for (const [k, { page: p, pl }] of sheet.slides.entries()) {
        if (signal?.aborted) throw aborted();
        const finish = k === sheet.slides.length - 1 ? () => pdfShapes(page, sheet.over, sheet.H, font) : null;
        const base = { page, pl, name: `Slide${k + 1}`, finish };
        if (p.blank) { flight.push(Promise.resolve({ ...base, img: null })); continue; } // room to write: the paper shows
        await ensure(p);
        const width = Math.min((pl.w / 72) * s.dpi, MAX_SIDE, (MAX_SIDE * pl.w) / pl.h);
        const { ctx, canvas } = await renderPage(p.file.src, p.index, { width, canvas: work, intent: "print" });
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const job = pool.run(data, { ...pageMessage(p, s, canvas.width), encode: true, quality: QUALITY[s.dpi] }, { transfer: true, signal })
          .then(async (img) => ({ ...base, img: img instanceof ImageData ? await encodeHere(img, QUALITY[s.dpi]) : img }));
        job.catch(() => {}); // a cancel rejects queued jobs at once; settle or the finally below takes the result
        flight.push(job);
        if (flight.length > pool.size) await settle();
      }
    }
    while (flight.length) await settle();
  } finally {
    await Promise.allSettled(flight.splice(0));
    work.width = work.height = 0;
  }
  onProgress({ done: total, total, saving: true });
  await new Promise((r) => setTimeout(r, 30)); // show "Saving" before the file is written
  return doc.save({ useObjectStreams: false });
}

/** Browsers whose workers cannot encode images send the pixels back. */
async function encodeHere(img, quality) {
  const canvas = document.createElement("canvas");
  canvas.width = img.width; canvas.height = img.height;
  canvas.getContext("2d").putImageData(img, 0, 0);
  const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", quality));
  if (!blob) throw new Error("Could not encode a page image");
  return { kind: "jpeg", width: img.width, height: img.height, bytes: new Uint8Array(await blob.arrayBuffer()) };
}

// Compress PDF: drop unreachable objects, pack objects into streams, and recompress images.
// Text and vector drawings are never touched except at "max", which rebuilds pages as images.
import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream } from "../../vendor/pdf-lib.esm.min.js";
import { $, el, ICON, actionPanel, baseName, checkAbort, closeSource, deliver, escapeHtml, formatBytes, isCleaned, libDoc, nextToolsHtml, openPdfs, radioValue, renderPage, setupIntake, showError, showWorkspace } from "./kit.js?v=81f1a491c7";

let files = []; // { src, out?: Uint8Array, kept?: bool }
const panel = actionPanel();
const LEVELS = {
  light: null,
  balanced: { maxSide: 2400, quality: 0.8 },
  strong: { maxSide: 1500, quality: 0.62 },
  max: { dpi: 110, quality: 0.55 },
};
const N = (s) => PDFName.of(s);

async function add(list) {
  document.body.style.cursor = "progress";
  const { sources, errors } = await openPdfs(list);
  document.body.style.cursor = "";
  showError(errors.join(" · "));
  files.push(...sources.map((src) => ({ src })));
  if (files.length) { showWorkspace(); render(); }
}

function render() {
  $("#files").replaceChildren(...files.map((f) => {
    const canvas = el("canvas");
    if (!f.thumb) f.thumb = renderPage(f.src, 0, { width: 240 }).then((r) => r.canvas).catch(() => null);
    f.thumb.then((c) => { if (c) { canvas.width = c.width; canvas.height = c.height; canvas.getContext("2d").drawImage(c, 0, 0); } });
    const out = f.out ? (f.kept
      ? el("div", { class: "size-out same" }, "Already as small as it gets: original kept")
      : el("div", { class: "size-out" }, `${formatBytes(f.out.length)} · ${Math.round((1 - f.out.length / f.src.size) * 100)}% smaller`)) : null;
    return el("li", { class: "fcard", style: { cursor: "default" } },
      el("button", { class: "mini x", type: "button", "aria-label": `Remove ${f.src.name}`, trustedHtml: ICON.x, onclick: () => { files = files.filter((x) => x !== f); closeSource(f.src); files.length ? render() : showWorkspace(false); } }),
      el("div", { class: "frame" }, canvas),
      el("div", { class: "name", title: f.src.name }, f.src.name),
      el("div", { class: "meta" }, `${f.src.pageCount} pages · ${formatBytes(f.src.size)}`), out);
  }));
  const total = files.reduce((s, f) => s + f.src.size, 0);
  $("#count").textContent = `${files.length} file${files.length === 1 ? "" : "s"} · ${formatBytes(total)}`;
  $("#run").textContent = `Compress ${files.length === 1 ? "PDF" : `${files.length} PDFs`}`;
}

// ------------------------------------------------------------------ image recompression
async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
/** Undo PNG row predictors (Predictor >= 10). */
function unpredict(data, w, h, comps) {
  const stride = w * comps, out = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const ft = data[y * (stride + 1)], row = y * (stride + 1) + 1, o = y * stride, up = o - stride;
    for (let x = 0; x < stride; x++) {
      const raw = data[row + x], a = x >= comps ? out[o + x - comps] : 0, b = y ? out[up + x] : 0, c = y && x >= comps ? out[up + x - comps] : 0;
      let v;
      switch (ft) {
        case 1: v = raw + a; break;
        case 2: v = raw + b; break;
        case 3: v = raw + ((a + b) >> 1); break;
        case 4: { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = raw + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); break; }
        default: v = raw;
      }
      out[o + x] = v;
    }
  }
  return out;
}
/** Number of colour components for colour spaces we can safely re-encode, else 0. */
function components(doc, cs) {
  if (cs === N("DeviceRGB")) return 3;
  if (cs === N("DeviceGray")) return 1;
  if (cs instanceof PDFArray && cs.get(0) === N("ICCBased")) {
    const icc = doc.context.lookup(cs.get(1));
    const n = icc instanceof PDFStream ? icc.dict.lookup(N("N"), PDFNumber)?.asNumber() : 0;
    return n === 1 || n === 3 ? n : 0;
  }
  return 0;
}
const encodeCanvas = (c, q) => new Promise((r) => c.toBlob(async (b) => r(b ? new Uint8Array(await b.arrayBuffer()) : null), "image/jpeg", q));

async function decodeImage(stream, w, h, comps, filter) {
  if (filter === N("DCTDecode")) {
    const blob = new Blob([stream.contents], { type: "image/jpeg" });
    try { return await createImageBitmap(blob, { imageOrientation: "none" }); } catch { return await createImageBitmap(blob); }
  }
  let raw = await inflate(stream.contents);
  const parms = stream.dict.lookup(N("DecodeParms"));
  const pred = parms instanceof PDFDict ? parms.lookup(N("Predictor"), PDFNumber)?.asNumber() || 1 : 1;
  if (pred >= 10) {
    const colors = parms.lookup(N("Colors"), PDFNumber)?.asNumber() ?? 1;
    const cols = parms.lookup(N("Columns"), PDFNumber)?.asNumber() ?? 1;
    if (colors !== comps || cols !== w) return null;
    raw = unpredict(raw, w, h, comps);
  } else if (pred !== 1) return null; // TIFF predictor: leave alone
  if (raw.length < w * h * comps) return null;
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, j = 0; i < w * h; i++, j += comps) {
    const r = raw[j], g = comps === 3 ? raw[j + 1] : r, b = comps === 3 ? raw[j + 2] : r;
    px[i * 4] = r; px[i * 4 + 1] = g; px[i * 4 + 2] = b; px[i * 4 + 3] = 255;
  }
  return new ImageData(px, w, h);
}

async function recompressImages(doc, { maxSide, quality }, gray, signal, tick) {
  const ctx = doc.context;
  const masks = new Set();
  const images = [];
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.get(N("Subtype")) !== N("Image")) continue;
    const sm = obj.dict.get(N("SMask"));
    if (sm instanceof PDFRef) masks.add(sm.toString());
    images.push([ref, obj]);
  }
  const canvas = document.createElement("canvas");
  let saved = 0, done = 0;
  for (const [ref, obj] of images) {
    checkAbort(signal);
    tick(++done, images.length);
    const d = obj.dict;
    if (masks.has(ref.toString()) || d.get(N("ImageMask")) === PDFBool.True || d.has(N("Decode")) || d.lookup(N("Mask")) instanceof PDFArray) continue;
    if (d.lookup(N("BitsPerComponent"), PDFNumber)?.asNumber() !== 8) continue;
    let filter = d.lookup(N("Filter"));
    if (filter instanceof PDFArray) filter = filter.size() === 1 ? filter.lookup(0) : null;
    if (filter !== N("DCTDecode") && filter !== N("FlateDecode")) continue;
    const comps = components(doc, d.lookup(N("ColorSpace")));
    const w = d.lookup(N("Width"), PDFNumber)?.asNumber(), h = d.lookup(N("Height"), PDFNumber)?.asNumber();
    if (!comps || !w || !h || w * h < 160 * 160) continue;
    let img;
    try { img = await decodeImage(obj, w, h, comps, filter); } catch (err) { console.warn("Image skipped", err); continue; }
    if (!img) continue;
    const k = Math.min(1, maxSide / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    const g = canvas.getContext("2d", { willReadFrequently: gray });
    g.imageSmoothingQuality = "high";
    if (img instanceof ImageData && k === 1) g.putImageData(img, 0, 0);
    else g.drawImage(img instanceof ImageData ? await createImageBitmap(img) : img, 0, 0, canvas.width, canvas.height);
    img.close?.();
    if (gray) {
      const id = g.getImageData(0, 0, canvas.width, canvas.height), p = id.data;
      for (let i = 0; i < p.length; i += 4) { const y = (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000; p[i] = p[i + 1] = p[i + 2] = y; }
      g.putImageData(id, 0, 0);
    }
    const jpg = await encodeCanvas(canvas, quality);
    if (!jpg || jpg.length > obj.contents.length * 0.92) continue; // not worth it
    const dict = { Type: "XObject", Subtype: "Image", Width: canvas.width, Height: canvas.height, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "DCTDecode" };
    const out = ctx.stream(jpg, dict);
    for (const key of ["SMask", "Interpolate", "Intent", "OC"]) { const v = d.get(N(key)); if (v) out.dict.set(N(key), v); }
    ctx.assign(ref, out);
    saved += obj.contents.length - jpg.length;
  }
  canvas.width = canvas.height = 0;
  return saved;
}

/** Delete objects nothing points at any more (left behind by edits and earlier saves). */
function pruneUnreachable(doc) {
  const ctx = doc.context, seen = new Set(), stack = [];
  const visit = (o) => {
    if (o instanceof PDFRef) { const k = o.toString(); if (seen.has(k)) return; seen.add(k); const t = ctx.lookup(o); if (t) stack.push(t); }
    else if (o instanceof PDFDict) for (const [, v] of o.entries()) visit(v);
    else if (o instanceof PDFArray) for (const v of o.asArray()) visit(v);
    else if (o instanceof PDFStream) visit(o.dict);
  };
  visit(ctx.trailerInfo.Root);
  visit(ctx.trailerInfo.Info);
  while (stack.length) visit(stack.pop());
  let removed = 0;
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.toString())) { ctx.delete(ref); removed++; }
  return removed;
}

function stripMetadata(doc) {
  doc.catalog.delete(N("Metadata"));
  doc.context.trailerInfo.Info = doc.context.register(doc.context.obj({}));
}

async function asImages(src, { dpi, quality }, gray, signal, tick) {
  const out = await PDFDocument.create();
  const canvas = document.createElement("canvas");
  for (let i = 0; i < src.pageCount; i++) {
    checkAbort(signal);
    tick(i + 1, src.pageCount);
    const [w, h] = src.pageSizes[i];
    await renderPage(src, i, { scale: dpi / 72, canvas, intent: "print" });
    if (gray) {
      const g = canvas.getContext("2d"), id = g.getImageData(0, 0, canvas.width, canvas.height), p = id.data;
      for (let k = 0; k < p.length; k += 4) { const y = (p[k] * 299 + p[k + 1] * 587 + p[k + 2] * 114) / 1000; p[k] = p[k + 1] = p[k + 2] = y; }
      g.putImageData(id, 0, 0);
    }
    const img = await out.embedJpg(await encodeCanvas(canvas, quality));
    out.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
  }
  canvas.width = canvas.height = 0;
  return out.save({ useObjectStreams: true });
}

async function compress(f, level, gray, strip, signal, set, label) {
  const cfg = LEVELS[level];
  if (level === "max") return asImages(f.src, cfg, gray, signal, (d, t) => set(d, t, `${label}: page ${d} of ${t}`));
  const doc = await libDoc(f.src);
  if (strip) stripMetadata(doc);
  if (cfg || gray) await recompressImages(doc, cfg || { maxSide: 1e9, quality: 0.9 }, gray, signal, (d, t) => set(d, t, `${label}: image ${d} of ${t}`));
  pruneUnreachable(doc);
  set(1, 1, `${label}: saving`);
  return doc.save({ useObjectStreams: true });
}

setupIntake({ zone: $(".dropzone"), input: [$("#file-input"), $("#add-input")], accept: "pdf", onFiles: add, onReject: showError });
document.querySelectorAll('input[name="level"]').forEach((r) => r.addEventListener("change", () => { files.forEach((f) => { f.out = null; }); render(); }));

$("#run").onclick = () => panel.run(async (signal, set) => {
  const level = radioValue("level"), gray = $("#gray").checked, strip = $("#strip").checked;
  const outs = [];
  let before = 0, after = 0;
  for (let k = 0; k < files.length; k++) {
    const f = files[k];
    const label = files.length > 1 ? `File ${k + 1} of ${files.length}` : f.src.name;
    let bytes;
    try { bytes = await compress(f, level, gray, strip, signal, set, label); }
    catch (err) { if (err?.name === "AbortError") throw err; throw new Error(`${f.src.name}: ${err.message}`); }
    f.kept = bytes.length >= f.src.size && !isCleaned(f.src); // the original again, unless something unsafe was in it
    f.out = f.kept ? f.src.bytes : bytes;
    before += f.src.size;
    after += f.out.length;
    outs.push({ name: f.kept ? f.src.name : `${baseName(f.src.name)}-compressed.pdf`, data: f.out });
    render();
  }
  const { name } = deliver(outs, "compressed-pdfs.zip");
  const pct = Math.round((1 - after / before) * 100);
  return `Downloaded <b>${escapeHtml(name)}</b>. ${formatBytes(before)} → <b>${formatBytes(after)}</b>${pct > 0 ? ` (${pct}% smaller)` : ""}.${pct <= 2 ? `<span class="again">${level === "max" ? "These pages are already compact." : "Try Strong, or Max for scanned PDFs."}</span>` : ""}${nextToolsHtml("compress-pdf")}`;
});

// Shared pieces for the HipedUp tool pages: file intake, PDF loading, thumbnails, drag-to-reorder,
// ranges, downloads, ZIP and the progress/result panel.
import { openPdf, PdfOpenError, renderPage, TOO_BIG } from "../engine.js?v=f1d9b556db";
import { PDFDocument } from "../../vendor/pdf-lib.esm.min.js";
import { safeFileName } from "../safe-name.js?v=f1d9b556db";
import { removeActiveContent } from "../safe-pdf.js?v=f1d9b556db";

export { renderPage };
export { $, $$, el, latest, sortable, moveItem } from "./ui.js?v=f1d9b556db";
import { $, $$, el } from "./ui.js?v=f1d9b556db";
export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 2 : 1)} MB`;
}
export const baseName = (name) => name.replace(/\.[^.]+$/, "") || "file";
export const nextFrame = () => new Promise((r) => setTimeout(r, 0));

// ------------------------------------------------------------------ ranges
/**
 * "1-3, 7, 10-" -> [[1,3],[7,7],[10,max]] (1-based, inclusive). Throws Error with a readable message.
 * Open ends: "-5" is 1-5 and "10-" is 10 to the end. "last" or "end" means the last page.
 */
export function parseRanges(text, max) {
  const parts = String(text).toLowerCase().replace(/\b(last|end)\b/g, String(max)).split(/[,;\s]+/).filter(Boolean);
  if (!parts.length) throw new Error("Type at least one page, such as 1-3, 5");
  return parts.map((p) => {
    const m = p.match(/^(\d*)\s*[-–]\s*(\d*)$|^(\d+)$/);
    if (!m) throw new Error(`"${p}" isn't a page or range`);
    const a = m[3] ? +m[3] : m[1] ? +m[1] : 1;
    const b = m[3] ? +m[3] : m[2] ? +m[2] : max;
    if (a < 1 || b < 1) throw new Error("Pages start at 1");
    if (a > max || b > max) throw new Error(`This PDF has ${max} page${max === 1 ? "" : "s"}`);
    if (a > b) throw new Error(`"${p}" runs backwards`);
    return [a, b];
  });
}
/** Ranges to 0-based page indices, in the order typed (duplicates kept). */
export const rangesToIndices = (ranges) => ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i));
/** Sorted 0-based indices to "1-3, 7". */
export function indicesToText(idx) {
  const s = [...new Set(idx)].sort((x, y) => x - y);
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(i === j ? `${s[i] + 1}` : `${s[i] + 1}-${s[j] + 1}`);
    i = j;
  }
  return out.join(", ");
}

// ------------------------------------------------------------------ intake
/**
 * Wire a drop zone + hidden input. The whole window accepts drops while the tool is open.
 * accept: "pdf" | "image". onFiles(files) receives only matching files; onReject(text) the rest.
 */
export function setupIntake({ zone, input, accept = "pdf", onFiles, onReject = () => {} }) {
  const ok = (f) => accept === "pdf" ? f.type === "application/pdf" || /\.pdf$/i.test(f.name)
    : /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name);
  const take = (list) => {
    const all = [...list];
    const files = all.filter(ok);
    if (!files.length) { onReject(accept === "pdf" ? "Please choose PDF files." : "Please choose image files (JPG, PNG, WebP or GIF)."); return; }
    if (files.length < all.length) onReject(`${all.length - files.length} file${all.length - files.length === 1 ? " was" : "s were"} skipped because ${accept === "pdf" ? "they aren't PDFs" : "they aren't images"}.`);
    else onReject("");
    onFiles(files);
  };
  for (const inp of [].concat(input)) inp.addEventListener("change", () => { if (inp.files.length) take(inp.files); inp.value = ""; });
  zone?.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); [].concat(input)[0].click(); } });
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  window.addEventListener("dragenter", (e) => { if (!hasFiles(e)) return; depth++; document.body.classList.add("dragging-files"); zone?.classList.add("drag"); });
  window.addEventListener("dragleave", (e) => { if (!hasFiles(e)) return; if (--depth <= 0) { depth = 0; document.body.classList.remove("dragging-files"); zone?.classList.remove("drag"); } });
  window.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    document.body.classList.remove("dragging-files");
    zone?.classList.remove("drag");
    take(e.dataTransfer.files);
  });
}

const OPEN_FAILURES = { password: "is password-protected", "no-pages": "has no pages", unreadable: "couldn't be opened", "too-large": "is too large to open (over 100 megapixels)", "too-heavy": `is ${TOO_BIG["too-heavy"]}`, "too-many": `is ${TOO_BIG["too-many"]}` };
let nextSourceId = 1;
/** Open PDFs with pdf.js. Returns { sources, errors[] }. */
export async function openPdfs(files) {
  const sources = [], errors = [];
  for (const file of files) {
    try {
      const src = await openPdf(file);
      src.id = nextSourceId++;
      src.file = file;
      sources.push(src);
    } catch (err) {
      const reason = err instanceof PdfOpenError ? err.reason : "unreadable";
      if (reason === "unreadable") console.error(`${file.name} could not be opened`, err);
      errors.push(`${file.name} ${OPEN_FAILURES[reason]}`);
    }
  }
  return { sources, errors };
}
export function closeSource(src) {
  src?.doc?.loadingTask?.destroy().catch(() => {});
}

let leftOut = new Map(); // what libDoc took out of each file during this run
/** pdf-lib copy of a source, for edits that keep pages as they are, without attachments or anything that runs by itself. Throws a readable error for encrypted files. */
export async function libDoc(src) {
  const doc = await PDFDocument.load(src.bytes, { ignoreEncryption: true, updateMetadata: false });
  if (doc.isEncrypted) throw new Error(`${src.name} is encrypted, so its pages can't be edited. Remove the password first.`);
  leftOut.set(src, removeActiveContent(doc));
  return doc;
}
/** Whether libDoc took anything out of this file. */
export const isCleaned = (src) => Object.values(leftOut.get(src) || {}).some(Boolean);
/** What the student should know is missing from the new PDF. */
function leftOutHtml() {
  let files = 0, sums = 0;
  for (const x of leftOut.values()) { files += x.files; sums += x.sums; }
  const parts = [];
  if (files) parts.push(`${files} attached file${files === 1 ? " was" : "s were"} left out for safety. Your original still has ${files === 1 ? "it" : "them"}.`);
  if (sums) parts.push(`${sums} form field${sums === 1 ? " no longer fills itself" : "s no longer fill themselves"} in, because ${sums === 1 ? "its" : "their"} script could not be checked. The values already there stay.`);
  return parts.length ? `<span class="again">${parts.join(" ")}</span>` : "";
}

// ------------------------------------------------------------------ thumbnails
/** Lazily renders page thumbnails as they scroll into view, one at a time. */
export class Thumbs {
  constructor({ width = 200 } = {}) {
    this.width = width;
    this.queue = Promise.resolve();
    this.io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { this.io.unobserve(e.target); this.#render(e.target); }
    }, { rootMargin: "300px" });
  }
  /** canvas gets drawn when visible. src: pdf source, index: 0-based page. */
  watch(canvas, src, index) {
    canvas._thumb = { src, index };
    const [w, h] = src.pageSizes[index];
    canvas.style.aspectRatio = `${w} / ${h}`;
    this.io.observe(canvas);
  }
  #render(canvas) {
    const { src, index } = canvas._thumb || {};
    if (!src) return;
    this.queue = this.queue.then(() => canvas.isConnected ? renderPage(src, index, { width: this.width, canvas }) : null).then(() => {}, (err) => {
      console.error(`Thumbnail of page ${index + 1} failed`, err);
      canvas.classList.add("failed");
    });
  }
  reset() { this.io.disconnect(); }
}

// ------------------------------------------------------------------ output
export function download(data, name, type = "application/pdf") {
  name = safeFileName(name);
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: name, style: { display: "none" } });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return blob;
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** Uncompressed ZIP (PDFs and images are already compressed). files: [{ name, data: Uint8Array }]. */
export function makeZip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const used = new Set();
  for (const f of files) {
    const plain = safeFileName(f.name); // never a path: unpacking must stay in its own folder
    let name = plain, k = 2;
    while (used.has(name.toLowerCase())) name = plain.replace(/(\.[^.]+)?$/, ` (${k++})$1`);
    used.add(name.toLowerCase());
    const nameBytes = enc.encode(name);
    const crc = crc32(f.data), size = f.data.length;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true);
    local.setUint16(26, nameBytes.length, true); local.setUint16(28, 0, true);
    parts.push(local.buffer, nameBytes, f.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true); cen.setUint16(12, dosTime, true); cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, size, true); cen.setUint32(24, size, true);
    cen.setUint16(28, nameBytes.length, true); cen.setUint32(42, offset, true);
    central.push(cen.buffer, nameBytes);
    offset += 30 + nameBytes.length + size;
  }
  const cenSize = central.reduce((s, p) => s + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: "application/zip" });
}

/** Save several outputs: one file downloads directly, more go in a ZIP. files: [{ name, data, type? }]. */
export function deliver(files, zipName) {
  if (files.length === 1) return { blob: download(files[0].data, files[0].name, files[0].type), name: safeFileName(files[0].name) };
  const zip = makeZip(files);
  download(zip, zipName);
  return { blob: zip, name: safeFileName(zipName) };
}

// ------------------------------------------------------------------ progress + result panel
/**
 * Binds the shared action panel markup (#run, #progress, #progress-bar, #progress-text, #cancel, #result).
 * run(job) disables the button, shows progress and reports success or failure.
 */
export function actionPanel() {
  const btn = $("#run"), prog = $("#progress"), bar = $("#progress-bar"), text = $("#progress-text"), cancel = $("#cancel"), result = $("#result");
  let ctrl = null;
  cancel?.addEventListener("click", () => ctrl?.abort());
  const api = {
    set(done, total, label) {
      bar.style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
      text.textContent = label ?? (total ? `${done} of ${total}` : "");
    },
    async run(job) {
      ctrl = new AbortController();
      leftOut = new Map();
      btn.disabled = true;
      prog.hidden = false;
      result.hidden = true;
      api.set(0, 0, "Starting…");
      try {
        const msg = await job(ctrl.signal, api.set);
        if (msg) api.done(msg);
      } catch (err) {
        if (err?.name === "AbortError") api.fail("Cancelled.");
        else { console.error(err); api.fail(err?.message || "Something went wrong."); }
      } finally {
        btn.disabled = false;
        prog.hidden = true;
        ctrl = null;
      }
    },
    // html is built by each tool from fixed text, numbers and escapeHtml()-escaped names, never raw file names
    done(html) { result.className = "result"; result.innerHTML = html; result.hidden = false; },
    fail(text) { result.className = "result fail"; result.textContent = text; result.hidden = false; },
    clear() { result.hidden = true; },
  };
  return api;
}
export function checkAbort(signal) { if (signal?.aborted) throw new DOMException("Cancelled", "AbortError"); }
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Switch from the drop zone to the workspace. */
export function showWorkspace(on = true) {
  $("#intake").hidden = on;
  $("#work").hidden = !on;
  document.body.classList.toggle("tool-active", on);
}
export function showError(text) {
  const e = $("#load-error");
  e.textContent = text || "";
  e.hidden = !text;
}

/** Page rotation normalised to 0/90/180/270. */
export function rotationOf(page) {
  const a = page.getRotation().angle;
  return a % 90 === 0 ? ((a % 360) + 360) % 360 : 0;
}
/** CropBox clipped to MediaBox: the part a viewer shows. */
export function visibleBox(page) {
  const norm = (r) => ({ x0: Math.min(r.x, r.x + r.width), y0: Math.min(r.y, r.y + r.height), x1: Math.max(r.x, r.x + r.width), y1: Math.max(r.y, r.y + r.height) });
  const m = norm(page.getMediaBox()), c = norm(page.getCropBox());
  const x0 = Math.max(m.x0, c.x0), y0 = Math.max(m.y0, c.y0), x1 = Math.min(m.x1, c.x1), y1 = Math.min(m.y1, c.y1);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : { x: m.x0, y: m.y0, width: m.x1 - m.x0, height: m.y1 - m.y0 };
}
/**
 * Map a point given on the page as displayed (rotation applied; origin bottom-left, in points)
 * to PDF user space. Also returns the text angle that reads upright on the displayed page.
 */
export function displayToUser(box, rot, vx, vy) {
  switch (rot) {
    case 90: return { x: box.x + box.width - vy, y: box.y + vx, angle: 90 };
    case 180: return { x: box.x + box.width - vx, y: box.y + box.height - vy, angle: 180 };
    case 270: return { x: box.x + vy, y: box.y + box.height - vx, angle: 270 };
    default: return { x: box.x + vx, y: box.y + vy, angle: 0 };
  }
}
export function displaySize(box, rot) {
  return rot === 90 || rot === 270 ? [box.height, box.width] : [box.width, box.height];
}

// ------------------------------------------------------------------ after a result
import { toolBySlug, toolHref } from "./registry.js?v=f1d9b556db";
/** Links to the tools that usually come next, shown under a finished result. */
/** The end of a result: what was left out of the file, then links to other tools. */
export function nextToolsHtml(slug) {
  const t = toolBySlug(slug);
  const links = (t?.related || []).map(toolBySlug).filter(Boolean)
    .map((r) => `<a href="${toolHref(r)}">${escapeHtml(r.name)}</a>`).join("");
  return leftOutHtml() + (links ? `<div class="next-tools"><span>Next, you could:</span>${links}</div>` : "");
}
/** A segmented control (.segs with buttons[data-v]). Returns { get value, set value }. */
export function segs(id, onChange = () => {}) {
  const root = document.getElementById(id);
  const btns = $$("button", root);
  const api = {
    get value() { return btns.find((b) => b.getAttribute("aria-checked") === "true")?.dataset.v; },
    set value(v) { btns.forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === v))); },
    disabled(on) { root.style.opacity = on ? ".45" : ""; root.style.pointerEvents = on ? "none" : ""; },
  };
  btns.forEach((b) => b.addEventListener("click", () => { api.value = b.dataset.v; onChange(b.dataset.v); }));
  return api;
}
export const radioValue = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;
/** Show elements marked data-for="<mode>" only for the chosen mode. */
export function showFor(mode) { $$("[data-for]").forEach((n) => { n.hidden = n.dataset.for !== mode; }); }
export const ICON = {
  rotL: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  rotR: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
};

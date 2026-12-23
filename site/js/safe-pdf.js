// A PDF can carry things that act by themselves in the program that opens it: scripts, commands that start another
// program, forms that send what was typed somewhere. It can also carry whole files of any kind as attachments. pdf.js runs
// none of this here, but the tools that keep a file's pages as they are would pass it on into the PDF they save. It is
// taken out first.
import { decodePDFRawStream, PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFStream, PDFString } from "../vendor/pdf-lib.esm.min.js";
import { isPlainFormScript } from "./safe-form.js?v=f1d9b556db";

const N = (s) => PDFName.of(s);
const S = N("S"), JS = N("JS"), URI = N("URI"), RENDITION = N("Rendition");
const ACTS = new Set(["JavaScript", "Launch", "SubmitForm", "ImportData", "RichMediaExecute"].map(N));
const SCRIPT = N("JavaScript"), EF = N("EF"), AF = N("AF"), FS = N("FS"), AA = N("AA"), ANNOTS = N("Annots"), SUBTYPE = N("Subtype"), ATTACHED = N("FileAttachment"), POPUP = N("Popup"), PARENT = N("Parent");
const BAD_LINK = /^[\s\u0000-\u001f]*(javascript|vbscript|data|file)\s*:/i;

/** The text of a script, which is kept as a string or as a stream. */
function scriptText(js) {
  if (js instanceof PDFString || js instanceof PDFHexString) return js.decodeText();
  if (!(js instanceof PDFRawStream) || js.contents.length > 20000) return null;
  return PDFHexString.of(Array.from(decodePDFRawStream(js).decode(), (b) => b.toString(16).padStart(2, "0")).join("")).decodeText();
}

/** Empties the action in d when it runs something. Links to web pages and to other pages of the PDF stay, and so do plain form sums. */
function disarm(d, context) {
  if (!d.has(S)) return 0;
  const kind = context.lookup(d.get(S));
  if (kind === SCRIPT) {
    let code = null;
    try { code = scriptText(context.lookup(d.get(JS))); } catch { /* not readable: not kept */ }
    if (isPlainFormScript(code)) { d.set(JS, PDFHexString.fromText(code)); return 0; } // written again, so that every program reads what was checked
  }
  if (kind === RENDITION && d.has(JS)) { d.delete(JS); return 1; }
  let bad = ACTS.has(kind);
  if (!bad && kind === URI) {
    const to = context.lookup(d.get(URI));
    if (to instanceof PDFString || to instanceof PDFHexString) { try { bad = BAD_LINK.test(to.decodeText()); } catch { bad = true; } }
  }
  if (!bad) return 0;
  for (const k of d.keys()) d.delete(k); // an action without a kind does nothing
  return 1;
}

const isFile = (o) => o instanceof PDFDict && o.has(EF);

/** Unhooks the attachments that d points to and adds them to cut. Films and sounds that play on a page are not attachments. */
function detach(d, context, cut) {
  const at = (v) => context.lookup(v), drop = (k) => { cut.push(d.get(k)); d.delete(k); };
  if (d.has(AF)) { const v = at(d.get(AF)); if (v instanceof PDFArray ? v.asArray().some((x) => isFile(at(x))) : isFile(v)) drop(AF); }
  if (d.has(FS) && at(d.get(SUBTYPE)) === ATTACHED) drop(FS);
  const annots = d.has(ANNOTS) ? at(d.get(ANNOTS)) : null;
  if (!(annots instanceof PDFArray)) return;
  const pin = (o) => o instanceof PDFDict && at(o.get(SUBTYPE)) === ATTACHED;
  for (let i = annots.size() - 1; i >= 0; i--) {
    const a = at(annots.get(i));
    if (pin(a) || (a instanceof PDFDict && at(a.get(SUBTYPE)) === POPUP && pin(at(a.get(PARENT))))) { cut.push(annots.get(i)); annots.remove(i); }
  }
}

/** Every object that can be reached from the given values; go(ref) says whether to follow a reference. */
function walk(values, context, go, see = () => {}) {
  const todo = [...values];
  while (todo.length) {
    let o = todo.pop();
    if (o instanceof PDFRef) { if (!go(o)) continue; o = context.lookup(o); }
    if (o instanceof PDFStream) o = o.dict;
    if (o instanceof PDFDict) { see(o); todo.push(...o.values()); }
    else if (o instanceof PDFArray) for (const v of o.asArray()) todo.push(v);
  }
}

/** Deletes what only the cut values still lead to. Returns how many files that were. */
function erase(cut, doc) {
  const { context } = doc, used = new Set(), gone = new Set(), files = new Set();
  walk([context.trailerInfo.Root, context.trailerInfo.Info], context, (r) => !used.has(r) && used.add(r));
  walk(cut, context, (r) => !used.has(r) && !gone.has(r) && gone.add(r), (d) => { if (d.has(EF)) files.add(d); });
  for (const r of gone) context.delete(r);
  return files.size;
}

/**
 * Takes everything that runs by itself, and every attached file, out of a pdf-lib document.
 * Returns how many: { active, files, sums }, where sums are the form fields that no longer fill themselves in.
 */
export function removeActiveContent(doc) {
  const { context } = doc;
  let n = 0;
  const cut = [], emptied = new Set(), sums = new Set();
  const todo = context.enumerateIndirectObjects().map(([, object]) => object);
  while (todo.length) {
    let o = todo.pop();
    if (o instanceof PDFStream) o = o.dict;
    if (o instanceof PDFDict) {
      const more = o.has(AA) && o.get(N("Type")) !== N("Page") ? context.lookup(o.get(AA)) : null; // on a page, C is what happens on leaving it
      if (more instanceof PDFDict && more.has(N("C"))) sums.add(context.lookup(more.get(N("C"))));
      if (disarm(o, context)) { n++; emptied.add(o); }
      detach(o, context, cut);
      for (const v of o.values()) if (v instanceof PDFDict || v instanceof PDFArray) todo.push(v);
    } else if (o instanceof PDFArray) for (const v of o.asArray()) if (v instanceof PDFDict || v instanceof PDFArray) todo.push(v);
  }
  const names = context.lookup(doc.catalog.get(N("Names"))), form = context.lookup(doc.catalog.get(N("AcroForm")));
  if (names instanceof PDFDict && names.delete(N("JavaScript"))) n++; // the scripts that run on opening
  if (form instanceof PDFDict && form.delete(N("XFA"))) n++; // a second kind of form, with scripts of its own
  if (names instanceof PDFDict && names.has(N("EmbeddedFiles"))) { cut.push(names.get(N("EmbeddedFiles"))); names.delete(N("EmbeddedFiles")); }
  doc.catalog.delete(N("Collection")); // the list view of a PDF that is a folder of files
  return { active: n, files: cut.length ? erase(cut, doc) : 0, sums: [...sums].filter((a) => emptied.has(a)).length };
}

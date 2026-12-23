// A PDF can carry things that act by themselves in the program that opens it: scripts, commands that start another
// program, forms that send what was typed somewhere. pdf.js runs none of them here, but the tools that keep a file's
// pages as they are would pass them on into the PDF they save. They are taken out first.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFStream, PDFString } from "../vendor/pdf-lib.esm.min.js";

const N = (s) => PDFName.of(s);
const S = N("S"), JS = N("JS"), URI = N("URI"), RENDITION = N("Rendition");
const ACTS = new Set(["JavaScript", "Launch", "SubmitForm", "ImportData", "RichMediaExecute"].map(N));
const BAD_LINK = /^[\s\u0000-\u001f]*(javascript|vbscript|data|file)\s*:/i;

/** Empties the action in d when it runs something. Links to web pages and to other pages of the PDF stay. */
function disarm(d, context) {
  if (!d.has(S)) return 0;
  const kind = context.lookup(d.get(S));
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

/** Takes everything that runs by itself out of a pdf-lib document. Returns how many things were taken out. */
export function removeActiveContent(doc) {
  const { context } = doc;
  let n = 0;
  const todo = context.enumerateIndirectObjects().map(([, object]) => object);
  while (todo.length) {
    let o = todo.pop();
    if (o instanceof PDFStream) o = o.dict;
    if (o instanceof PDFDict) { n += disarm(o, context); for (const v of o.values()) if (v instanceof PDFDict || v instanceof PDFArray) todo.push(v); }
    else if (o instanceof PDFArray) for (const v of o.asArray()) if (v instanceof PDFDict || v instanceof PDFArray) todo.push(v);
  }
  const names = context.lookup(doc.catalog.get(N("Names"))), form = context.lookup(doc.catalog.get(N("AcroForm")));
  if (names instanceof PDFDict && names.delete(N("JavaScript"))) n++; // the scripts that run on opening
  if (form instanceof PDFDict && form.delete(N("XFA"))) n++; // a second kind of form, with scripts of its own
  return n;
}

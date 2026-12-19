// What the PDF itself says about a page: where it paints images, how many vector paths it draws and where its text is.
// Pure: it reads a pdf.js operator list and text content that the caller has already fetched. All boxes come back as
// shares of the page (0-1, origin top left), so they can be compared with any render.

const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** A rectangle [x0, y0, x1, y1] through matrix t, as page shares. */
function toPage(t, [x0, y0, x1, y1], W, H) {
  const xs = [], ys = [];
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { xs.push(t[0] * x + t[2] * y + t[4]); ys.push(t[1] * x + t[3] * y + t[5]); }
  const ax = clamp01(Math.min(...xs) / W), ay = clamp01(Math.min(...ys) / H);
  return { x: ax, y: ay, w: clamp01(Math.max(...xs) / W) - ax, h: clamp01(Math.max(...ys) / H) - ay };
}

/** opList: page.getOperatorList(); text: page.getTextContent(); viewport: page.getViewport({ scale: 1 }); OPS: pdfjs.OPS. */
export function readStructure({ opList, text, viewport, OPS }) {
  const { width: W, height: H, transform: view } = viewport;
  const images = [], paths = [];
  const stack = [];
  let m = [1, 0, 0, 1, 0, 0];
  const { fnArray = [], argsArray = [] } = opList || {};
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], a = argsArray[i];
    if (fn === OPS.save) stack.push(m);
    else if (fn === OPS.restore) m = stack.pop() || m;
    else if (fn === OPS.transform) m = mul(m, a);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(m); if (a?.[0]?.length === 6) m = mul(m, a[0]); }
    else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() || m;
    else if (fn === OPS.beginGroup) { stack.push(m); if (a?.[0]?.matrix?.length === 6) m = mul(m, a[0].matrix); }
    else if (fn === OPS.endGroup) m = stack.pop() || m;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) images.push(toPage(mul(view, m), [0, 0, 1, 1], W, H));
    else if (fn === OPS.constructPath) {
      const box = a?.[2]; // [minX, minY, maxX, maxY] in user space
      if (box && box.length === 4 && Number.isFinite(box[0])) paths.push(toPage(mul(view, m), box, W, H));
    }
  }
  const texts = [];
  let chars = 0;
  for (const it of text?.items || []) {
    const n = (it.str || "").trim().length;
    if (!n) continue;
    chars += n;
    const t = it.transform, size = Math.hypot(t[2], t[3]) || it.height;
    const k = Math.hypot(t[0], t[1]) || 1;
    texts.push(toPage(mul(view, [t[0] / k, t[1] / k, t[2] / size, t[3] / size, t[4], t[5]]), [0, -size * 0.2, it.width, size * 0.85], W, H));
  }
  return { images, paths, texts, chars };
}

export const boxArea = (b) => Math.max(0, b.w) * Math.max(0, b.h);
export function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** One image filling the page and almost no text: the slide was exported as a picture, so only its pixels can tell. */
export function isFlattened(structure, cfg) {
  return !!structure && structure.chars <= cfg.flattenedText && structure.images.some((b) => boxArea(b) >= cfg.flattenedImage);
}

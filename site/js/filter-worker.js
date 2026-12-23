import { processPage } from "./filters.js?v=216aa49f6d";
import { packGray4 } from "./keep.js?v=216aa49f6d";
import { detectPage } from "./lib/preserve/detect.js?v=216aa49f6d";

// Encodes in the worker when it can, so export sends back a small JPEG or PNG instead of the whole page's pixels
// and the main thread stays free. Browsers without OffscreenCanvas in workers get the pixels and encode them there.
const canEncode = typeof OffscreenCanvas === "function" && typeof OffscreenCanvas.prototype.convertToBlob === "function";

/** Black & White: lossless 4-bit grey, smaller than PNG and stored as it is. null when the page has colour. */
async function gray4(px, width, height) {
  if (typeof CompressionStream !== "function") return null;
  const packed = packGray4(px, width, height);
  return packed && new Response(new Blob([packed]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer();
}

async function encode(px, width, height, as) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.putImageData(new ImageData(px, width, height), 0, 0);
  const blob = await canvas.convertToBlob(as);
  canvas.width = canvas.height = 0;
  return blob.arrayBuffer();
}

self.onmessage = async (event) => {
  const { id, buffer, width, height, msg } = event.data;
  try {
    const px = new Uint8ClampedArray(buffer);
    if (msg.detect) { self.postMessage({ id, result: detectPage({ data: px, width, height, structure: msg.structure, pageIndex: msg.pageIndex }) }); return; }
    const t0 = performance.now();
    if (!msg.passthrough) processPage(px, width, height, msg);
    const ms = performance.now() - t0;
    const shifts = msg.maskShifts || null;
    const grey = msg.encode?.gray4 ? await gray4(px, width, height) : null;
    const bytes = grey || (msg.encode && canEncode ? await encode(px, width, height, msg.encode) : null);
    if (bytes) self.postMessage({ id, encoded: bytes, gray4: !!grey, ms, shifts }, [bytes]);
    else self.postMessage({ id, buffer: px.buffer, ms, shifts }, [px.buffer]);
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};

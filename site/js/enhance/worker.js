// The Notes Enhancer's worker: finds what to preserve on a page, and turns page pixels into print-ready images.
import { detectPage } from "../lib/preserve/detect.js?v=2e24e37401";
import { enhancePage, packGray4 } from "./image.js?v=2e24e37401";

const canEncode = typeof OffscreenCanvas === "function" && typeof OffscreenCanvas.prototype.convertToBlob === "function";

async function deflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
}

async function jpeg(px, width, height, quality) {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext("2d").putImageData(new ImageData(px, width, height), 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
  canvas.width = canvas.height = 0;
  return new Uint8Array(await blob.arrayBuffer());
}

self.onmessage = async ({ data: { buffer, width, height, msg } }) => {
  try {
    const px = new Uint8ClampedArray(buffer);
    if (msg.detect) { self.postMessage({ result: detectPage({ data: px, width, height, structure: msg.structure, pageIndex: msg.pageIndex }) }); return; }
    enhancePage(px, width, height, msg);
    let out = null;
    // black & white: sharp edges and few tones, so lossless 4-bit grey is smaller and crisper than JPEG
    if (msg.encode && msg.mode === "bw" && typeof CompressionStream === "function") out = { kind: "gray4", width, height, bytes: await deflate(packGray4(px, width, height)) };
    else if (msg.encode && canEncode) out = { kind: "jpeg", width, height, bytes: await jpeg(px, width, height, msg.quality) };
    if (out) self.postMessage({ result: out }, [out.bytes.buffer]);
    else self.postMessage({ buffer: px.buffer }, [px.buffer]);
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};

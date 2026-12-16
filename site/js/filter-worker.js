import { processPage } from "./filters.js?v=c6b2e3804f";

self.onmessage = (event) => {
  const { id, buffer, width, height, msg } = event.data;
  try {
    const px = new Uint8ClampedArray(buffer);
    const t0 = performance.now();
    processPage(px, width, height, msg);
    self.postMessage({ id, buffer: px.buffer, ms: performance.now() - t0, shifts: msg.maskShifts || null }, [px.buffer]);
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};

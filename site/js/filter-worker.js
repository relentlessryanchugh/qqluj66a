import { processPage } from "./filters.js?v=8be3af7ad1";

self.onmessage = (event) => {
  const { id, buffer, width, height, msg } = event.data;
  try {
    const px = new Uint8ClampedArray(buffer);
    const t0 = performance.now();
    processPage(px, width, height, msg);
    self.postMessage({ id, buffer: px.buffer, ms: performance.now() - t0 }, [px.buffer]);
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};

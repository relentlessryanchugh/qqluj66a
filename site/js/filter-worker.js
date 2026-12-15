import { processPage } from "./filters.js?v=65ea7e5fc4";

self.onmessage = (event) => {
  const { id, buffer, width, height, msg } = event.data;
  try {
    const px = new Uint8ClampedArray(buffer);
    processPage(px, width, height, msg);
    self.postMessage({ id, buffer: px.buffer }, [px.buffer]);
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};

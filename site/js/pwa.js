// Offline support and the Android share target, page side. The worker itself is /sw.js.
import { safeFileName } from "./safe-name.js?v=f1d9b556db";

/** Install the service worker once the page has loaded, so it never competes with the first render. */
export function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  const go = () => navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => console.warn("Offline mode is not available:", err));
  if (document.readyState === "complete") go();
  else addEventListener("load", go, { once: true });
}

const SHARED = "hipedup-shared", SHARE_MS = 10 * 60e3;
/** Shared files that no page picked up (it was closed too soon) do not stay on the device: they go after ten minutes. */
async function dropOldShare() {
  try {
    if (!(await caches.has(SHARED))) return;
    const cache = await caches.open(SHARED), [first] = await cache.keys();
    if (!first) return; // a share may be arriving right now
    const at = Number((await cache.match(first))?.headers.get("x-shared-at"));
    if (!at || Date.now() - at > SHARE_MS) await caches.delete(SHARED);
  } catch (err) { console.warn("Old shared files could not be removed.", err); }
}

/**
 * Files shared to HipedUp from another app: the worker kept them in a local cache and opened /?shared=<n>.
 * Returns them as File objects (and clears the cache and the address), or null when the page was not opened
 * by a share. An empty array means a share arrived but held nothing usable.
 */
export async function takeSharedFiles() {
  const params = new URLSearchParams(location.search);
  if (!params.has("shared")) { if ("caches" in window) dropOldShare(); return null; }
  history.replaceState(null, "", location.pathname + location.hash); // a reload must not load them twice
  if (!("caches" in window)) return [];
  const files = [];
  try {
    const cache = await caches.open(SHARED);
    const keys = (await cache.keys()).sort((a, b) => Number(a.url.split("/").pop()) - Number(b.url.split("/").pop()));
    for (const req of keys) {
      const res = await cache.match(req);
      if (!res) continue;
      let name = "Shared file";
      try { name = decodeURIComponent(res.headers.get("x-file-name") || name); } catch { /* keep the plain name */ }
      files.push(new File([await res.blob()], safeFileName(name, "Shared file"), { type: res.headers.get("content-type") || "" }));
    }
    await caches.delete(SHARED);
  } catch (err) {
    console.error("Shared files could not be read", err);
  }
  return files;
}

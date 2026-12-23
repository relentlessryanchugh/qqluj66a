// HipedUp service worker: the whole tool offline, and files shared from other apps (Android share target).
// It never sends anything anywhere: it only serves this site's own files from the Cache API, and keeps shared
// files in a local cache until the page picks them up.
/* build:start (written by scripts/build-sw.mjs; do not edit by hand) */
const VERSION = "bdab2a8d38";
const CORE = [
  "/404.html",
  "/add-page-numbers/",
  "/compress-pdf/",
  "/crop-pdf/",
  "/css/app.css?v=81f1a491c7",
  "/css/home.css?v=81f1a491c7",
  "/css/tools.css?v=81f1a491c7",
  "/css/workspace.css?v=81f1a491c7",
  "/favicon.ico",
  "/favicon.svg",
  "/fonts/inter.woff2",
  "/fonts/space-grotesk.woff2",
  "/icons/apple-touch-icon.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/logo-dark.svg",
  "/",
  "/invert-pdf/",
  "/jpg-to-pdf/",
  "/js/analytics.js?v=81f1a491c7",
  "/js/app.js?v=81f1a491c7",
  "/js/blank-pages.js?v=81f1a491c7",
  "/js/booklet-ui.js?v=81f1a491c7",
  "/js/booklet.js?v=81f1a491c7",
  "/js/cutout.js?v=81f1a491c7",
  "/js/early.js?v=81f1a491c7",
  "/js/engine.js?v=81f1a491c7",
  "/js/file-order.js?v=81f1a491c7",
  "/js/filter-worker.js?v=81f1a491c7",
  "/js/filters.js?v=81f1a491c7",
  "/js/guard.js?v=81f1a491c7",
  "/js/home/landing.js?v=81f1a491c7",
  "/js/home/slides.js?v=81f1a491c7",
  "/js/ink-ui.js?v=81f1a491c7",
  "/js/keep.js?v=81f1a491c7",
  "/js/layout.js?v=81f1a491c7",
  "/js/lib/preserve/config.js?v=81f1a491c7",
  "/js/lib/preserve/detect.js?v=81f1a491c7",
  "/js/lib/preserve/structure.js?v=81f1a491c7",
  "/js/marker.js?v=81f1a491c7",
  "/js/old-settings.js?v=81f1a491c7",
  "/js/pill.js?v=81f1a491c7",
  "/js/preserve-ui.js?v=81f1a491c7",
  "/js/preserve.js?v=81f1a491c7",
  "/js/pwa.js?v=81f1a491c7",
  "/js/safe-form.js?v=81f1a491c7",
  "/js/safe-name.js?v=81f1a491c7",
  "/js/safe-pdf.js?v=81f1a491c7",
  "/js/settings.js?v=81f1a491c7",
  "/js/setup-cards.js?v=81f1a491c7",
  "/js/setups.js?v=81f1a491c7",
  "/js/sheet-styles.js?v=81f1a491c7",
  "/js/sheet-ui.js?v=81f1a491c7",
  "/js/sheet-view.js?v=81f1a491c7",
  "/js/theme.js?v=81f1a491c7",
  "/js/tools/add-page-numbers.js?v=81f1a491c7",
  "/js/tools/compress-pdf.js?v=81f1a491c7",
  "/js/tools/crop-pdf.js?v=81f1a491c7",
  "/js/tools/hub.js?v=81f1a491c7",
  "/js/tools/invert-pdf.js?v=81f1a491c7",
  "/js/tools/jpg-to-pdf.js?v=81f1a491c7",
  "/js/tools/kit.js?v=81f1a491c7",
  "/js/tools/merge-pdf.js?v=81f1a491c7",
  "/js/tools/organize-pdf.js?v=81f1a491c7",
  "/js/tools/pdf-to-jpg.js?v=81f1a491c7",
  "/js/tools/registry.js?v=81f1a491c7",
  "/js/tools/split-pdf.js?v=81f1a491c7",
  "/js/tools/ui.js?v=81f1a491c7",
  "/js/track.js?v=81f1a491c7",
  "/js/workspace-ui.js?v=81f1a491c7",
  "/js/zones.js?v=81f1a491c7",
  "/manifest.webmanifest",
  "/merge-pdf/",
  "/notes-enhancer/",
  "/organize-pdf/",
  "/pdf-to-jpg/",
  "/share-target/",
  "/split-pdf/",
  "/tools/",
  "/vendor/pdf-lib.esm.min.js",
  "/vendor/pdfjs/pdf.min.mjs",
  "/vendor/pdfjs/pdf.worker.min.mjs"
];
const EXTRA = [
  "/icons/og-image.png",
  "/samples/sample-lecture.pdf",
  "/vendor/pdfjs/cmaps/78-EUC-H.bcmap",
  "/vendor/pdfjs/cmaps/78-EUC-V.bcmap",
  "/vendor/pdfjs/cmaps/78-H.bcmap",
  "/vendor/pdfjs/cmaps/78-RKSJ-H.bcmap",
  "/vendor/pdfjs/cmaps/78-RKSJ-V.bcmap",
  "/vendor/pdfjs/cmaps/78-V.bcmap",
  "/vendor/pdfjs/cmaps/78ms-RKSJ-H.bcmap",
  "/vendor/pdfjs/cmaps/78ms-RKSJ-V.bcmap",
  "/vendor/pdfjs/cmaps/83pv-RKSJ-H.bcmap",
  "/vendor/pdfjs/cmaps/90ms-RKSJ-H.bcmap",
  "/vendor/pdfjs/cmaps/90ms-RKSJ-V.bcmap",
  "/vendor/pdfjs/cmaps/90msp-RKSJ-H.bcmap",
  "/vendor/pdfjs/cmaps/90msp-RKSJ-V.bcmap",
  "/vendor/pdfjs/cmaps/90pv-RKSJ-H.bcmap",
  "/vendor/pdfjs/cmaps/90pv-RKSJ-V.bcmap",
  "/vendor/pdfjs/cmaps/Add-H.bcmap",
  "/vendor/pdfjs/cmaps/Add-RKSJ-H.bcmap",
  "/vendor/pdfjs/cmaps/Add-RKSJ-V.bcmap",
  "/vendor/pdfjs/cmaps/Add-V.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-CNS1-0.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-CNS1-1.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-CNS1-2.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-CNS1-3.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-CNS1-4.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-CNS1-5.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-CNS1-6.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-CNS1-UCS2.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-GB1-0.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-GB1-1.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-GB1-2.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-GB1-3.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-GB1-4.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-GB1-5.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-GB1-UCS2.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Japan1-0.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Japan1-1.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Japan1-2.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Japan1-3.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Japan1-4.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Japan1-5.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Japan1-6.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Japan1-UCS2.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Korea1-0.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Korea1-1.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Korea1-2.bcmap",
  "/vendor/pdfjs/cmaps/Adobe-Korea1-UCS2.bcmap",
  "/vendor/pdfjs/cmaps/B5-H.bcmap",
  "/vendor/pdfjs/cmaps/B5-V.bcmap",
  "/vendor/pdfjs/cmaps/B5pc-H.bcmap",
  "/vendor/pdfjs/cmaps/B5pc-V.bcmap",
  "/vendor/pdfjs/cmaps/CNS-EUC-H.bcmap",
  "/vendor/pdfjs/cmaps/CNS-EUC-V.bcmap",
  "/vendor/pdfjs/cmaps/CNS1-H.bcmap",
  "/vendor/pdfjs/cmaps/CNS1-V.bcmap",
  "/vendor/pdfjs/cmaps/CNS2-H.bcmap",
  "/vendor/pdfjs/cmaps/CNS2-V.bcmap",
  "/vendor/pdfjs/cmaps/ETHK-B5-H.bcmap",
  "/vendor/pdfjs/cmaps/ETHK-B5-V.bcmap",
  "/vendor/pdfjs/cmaps/ETen-B5-H.bcmap",
  "/vendor/pdfjs/cmaps/ETen-B5-V.bcmap",
  "/vendor/pdfjs/cmaps/ETenms-B5-H.bcmap",
  "/vendor/pdfjs/cmaps/ETenms-B5-V.bcmap",
  "/vendor/pdfjs/cmaps/EUC-H.bcmap",
  "/vendor/pdfjs/cmaps/EUC-V.bcmap",
  "/vendor/pdfjs/cmaps/Ext-H.bcmap",
  "/vendor/pdfjs/cmaps/Ext-RKSJ-H.bcmap",
  "/vendor/pdfjs/cmaps/Ext-RKSJ-V.bcmap",
  "/vendor/pdfjs/cmaps/Ext-V.bcmap",
  "/vendor/pdfjs/cmaps/GB-EUC-H.bcmap",
  "/vendor/pdfjs/cmaps/GB-EUC-V.bcmap",
  "/vendor/pdfjs/cmaps/GB-H.bcmap",
  "/vendor/pdfjs/cmaps/GB-V.bcmap",
  "/vendor/pdfjs/cmaps/GBK-EUC-H.bcmap",
  "/vendor/pdfjs/cmaps/GBK-EUC-V.bcmap",
  "/vendor/pdfjs/cmaps/GBK2K-H.bcmap",
  "/vendor/pdfjs/cmaps/GBK2K-V.bcmap",
  "/vendor/pdfjs/cmaps/GBKp-EUC-H.bcmap",
  "/vendor/pdfjs/cmaps/GBKp-EUC-V.bcmap",
  "/vendor/pdfjs/cmaps/GBT-EUC-H.bcmap",
  "/vendor/pdfjs/cmaps/GBT-EUC-V.bcmap",
  "/vendor/pdfjs/cmaps/GBT-H.bcmap",
  "/vendor/pdfjs/cmaps/GBT-V.bcmap",
  "/vendor/pdfjs/cmaps/GBTpc-EUC-H.bcmap",
  "/vendor/pdfjs/cmaps/GBTpc-EUC-V.bcmap",
  "/vendor/pdfjs/cmaps/GBpc-EUC-H.bcmap",
  "/vendor/pdfjs/cmaps/GBpc-EUC-V.bcmap",
  "/vendor/pdfjs/cmaps/H.bcmap",
  "/vendor/pdfjs/cmaps/HKdla-B5-H.bcmap",
  "/vendor/pdfjs/cmaps/HKdla-B5-V.bcmap",
  "/vendor/pdfjs/cmaps/HKdlb-B5-H.bcmap",
  "/vendor/pdfjs/cmaps/HKdlb-B5-V.bcmap",
  "/vendor/pdfjs/cmaps/HKgccs-B5-H.bcmap",
  "/vendor/pdfjs/cmaps/HKgccs-B5-V.bcmap",
  "/vendor/pdfjs/cmaps/HKm314-B5-H.bcmap",
  "/vendor/pdfjs/cmaps/HKm314-B5-V.bcmap",
  "/vendor/pdfjs/cmaps/HKm471-B5-H.bcmap",
  "/vendor/pdfjs/cmaps/HKm471-B5-V.bcmap",
  "/vendor/pdfjs/cmaps/HKscs-B5-H.bcmap",
  "/vendor/pdfjs/cmaps/HKscs-B5-V.bcmap",
  "/vendor/pdfjs/cmaps/Hankaku.bcmap",
  "/vendor/pdfjs/cmaps/Hiragana.bcmap",
  "/vendor/pdfjs/cmaps/KSC-EUC-H.bcmap",
  "/vendor/pdfjs/cmaps/KSC-EUC-V.bcmap",
  "/vendor/pdfjs/cmaps/KSC-H.bcmap",
  "/vendor/pdfjs/cmaps/KSC-Johab-H.bcmap",
  "/vendor/pdfjs/cmaps/KSC-Johab-V.bcmap",
  "/vendor/pdfjs/cmaps/KSC-V.bcmap",
  "/vendor/pdfjs/cmaps/KSCms-UHC-H.bcmap",
  "/vendor/pdfjs/cmaps/KSCms-UHC-HW-H.bcmap",
  "/vendor/pdfjs/cmaps/KSCms-UHC-HW-V.bcmap",
  "/vendor/pdfjs/cmaps/KSCms-UHC-V.bcmap",
  "/vendor/pdfjs/cmaps/KSCpc-EUC-H.bcmap",
  "/vendor/pdfjs/cmaps/KSCpc-EUC-V.bcmap",
  "/vendor/pdfjs/cmaps/Katakana.bcmap",
  "/vendor/pdfjs/cmaps/NWP-H.bcmap",
  "/vendor/pdfjs/cmaps/NWP-V.bcmap",
  "/vendor/pdfjs/cmaps/RKSJ-H.bcmap",
  "/vendor/pdfjs/cmaps/RKSJ-V.bcmap",
  "/vendor/pdfjs/cmaps/Roman.bcmap",
  "/vendor/pdfjs/cmaps/UniCNS-UCS2-H.bcmap",
  "/vendor/pdfjs/cmaps/UniCNS-UCS2-V.bcmap",
  "/vendor/pdfjs/cmaps/UniCNS-UTF16-H.bcmap",
  "/vendor/pdfjs/cmaps/UniCNS-UTF16-V.bcmap",
  "/vendor/pdfjs/cmaps/UniCNS-UTF32-H.bcmap",
  "/vendor/pdfjs/cmaps/UniCNS-UTF32-V.bcmap",
  "/vendor/pdfjs/cmaps/UniCNS-UTF8-H.bcmap",
  "/vendor/pdfjs/cmaps/UniCNS-UTF8-V.bcmap",
  "/vendor/pdfjs/cmaps/UniGB-UCS2-H.bcmap",
  "/vendor/pdfjs/cmaps/UniGB-UCS2-V.bcmap",
  "/vendor/pdfjs/cmaps/UniGB-UTF16-H.bcmap",
  "/vendor/pdfjs/cmaps/UniGB-UTF16-V.bcmap",
  "/vendor/pdfjs/cmaps/UniGB-UTF32-H.bcmap",
  "/vendor/pdfjs/cmaps/UniGB-UTF32-V.bcmap",
  "/vendor/pdfjs/cmaps/UniGB-UTF8-H.bcmap",
  "/vendor/pdfjs/cmaps/UniGB-UTF8-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS-UCS2-H.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS-UCS2-HW-H.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS-UCS2-HW-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS-UCS2-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS-UTF16-H.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS-UTF16-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS-UTF32-H.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS-UTF32-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS-UTF8-H.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS-UTF8-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS2004-UTF16-H.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS2004-UTF16-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS2004-UTF32-H.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS2004-UTF32-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS2004-UTF8-H.bcmap",
  "/vendor/pdfjs/cmaps/UniJIS2004-UTF8-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJISPro-UCS2-HW-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJISPro-UCS2-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJISPro-UTF8-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJISX0213-UTF32-H.bcmap",
  "/vendor/pdfjs/cmaps/UniJISX0213-UTF32-V.bcmap",
  "/vendor/pdfjs/cmaps/UniJISX02132004-UTF32-H.bcmap",
  "/vendor/pdfjs/cmaps/UniJISX02132004-UTF32-V.bcmap",
  "/vendor/pdfjs/cmaps/UniKS-UCS2-H.bcmap",
  "/vendor/pdfjs/cmaps/UniKS-UCS2-V.bcmap",
  "/vendor/pdfjs/cmaps/UniKS-UTF16-H.bcmap",
  "/vendor/pdfjs/cmaps/UniKS-UTF16-V.bcmap",
  "/vendor/pdfjs/cmaps/UniKS-UTF32-H.bcmap",
  "/vendor/pdfjs/cmaps/UniKS-UTF32-V.bcmap",
  "/vendor/pdfjs/cmaps/UniKS-UTF8-H.bcmap",
  "/vendor/pdfjs/cmaps/UniKS-UTF8-V.bcmap",
  "/vendor/pdfjs/cmaps/V.bcmap",
  "/vendor/pdfjs/cmaps/WP-Symbol.bcmap",
  "/vendor/pdfjs/iccs/CGATS001Compat-v2-micro.icc",
  "/vendor/pdfjs/standard_fonts/FoxitDingbats.pfb",
  "/vendor/pdfjs/standard_fonts/FoxitFixed.pfb",
  "/vendor/pdfjs/standard_fonts/FoxitFixedBold.pfb",
  "/vendor/pdfjs/standard_fonts/FoxitFixedBoldItalic.pfb",
  "/vendor/pdfjs/standard_fonts/FoxitFixedItalic.pfb",
  "/vendor/pdfjs/standard_fonts/FoxitSerif.pfb",
  "/vendor/pdfjs/standard_fonts/FoxitSerifBold.pfb",
  "/vendor/pdfjs/standard_fonts/FoxitSerifBoldItalic.pfb",
  "/vendor/pdfjs/standard_fonts/FoxitSerifItalic.pfb",
  "/vendor/pdfjs/standard_fonts/FoxitSymbol.pfb",
  "/vendor/pdfjs/standard_fonts/LICENSE_FOXIT",
  "/vendor/pdfjs/standard_fonts/LICENSE_LIBERATION",
  "/vendor/pdfjs/standard_fonts/LiberationSans-Bold.ttf",
  "/vendor/pdfjs/standard_fonts/LiberationSans-BoldItalic.ttf",
  "/vendor/pdfjs/standard_fonts/LiberationSans-Italic.ttf",
  "/vendor/pdfjs/standard_fonts/LiberationSans-Regular.ttf",
  "/vendor/pdfjs/wasm/LICENSE_JBIG2",
  "/vendor/pdfjs/wasm/LICENSE_OPENJPEG",
  "/vendor/pdfjs/wasm/LICENSE_PDFJS_JBIG2",
  "/vendor/pdfjs/wasm/LICENSE_PDFJS_OPENJPEG",
  "/vendor/pdfjs/wasm/LICENSE_PDFJS_QCMS",
  "/vendor/pdfjs/wasm/LICENSE_PDFJS_QUICKJS",
  "/vendor/pdfjs/wasm/LICENSE_QCMS",
  "/vendor/pdfjs/wasm/LICENSE_QUICKJS",
  "/vendor/pdfjs/wasm/jbig2.wasm",
  "/vendor/pdfjs/wasm/jbig2_nowasm_fallback.js",
  "/vendor/pdfjs/wasm/openjpeg.wasm",
  "/vendor/pdfjs/wasm/openjpeg_nowasm_fallback.js",
  "/vendor/pdfjs/wasm/qcms_bg.wasm",
  "/vendor/pdfjs/wasm/quickjs-eval.js",
  "/vendor/pdfjs/wasm/quickjs-eval.wasm"
];
/* build:end */

const CACHE = `hipedup-${VERSION}`;
const SHARE_CACHE = "hipedup-shared";
const SHARE_PATH = "/share-target/";
const MAX_SHARED = 20, MAX_SHARED_BYTES = 500 * 1024 ** 2; // files, and all of them together

// The two workers read files that came from anywhere, and a page's policy does not cover a worker: it goes by its own
// answer's headers, which GitHub Pages does not set. So this adds them: no code made from text, nothing from or to other sites.
const WORKERS = /^\/(js\/filter-worker\.js|vendor\/pdfjs\/pdf\.worker\.min\.mjs)$/;
const WORKER_POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'";
function guarded(url, res) {
  if (!res.ok || !WORKERS.test(new URL(url, self.location.origin).pathname)) return res;
  const headers = new Headers(res.headers);
  headers.set("content-security-policy", WORKER_POLICY);
  headers.set("x-content-type-options", "nosniff");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

// Install: the app shell, every page, script, stylesheet, font and icon, and the PDF engines (all or nothing),
// then the rest of /vendor (cmaps, fonts and decoders pdf.js loads only for some PDFs), a few at a time; a file
// that fails there is left to the network. Pages already open keep using the old worker until this one is ready.
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const fresh = await Promise.all(CORE.map(async (u) => {
      const res = await fetch(new Request(u, { cache: "reload" }));
      if (!res.ok) throw new Error(`${u}: ${res.status}`);
      return [u, guarded(u, res)];
    }));
    await Promise.all(fresh.map(([u, res]) => cache.put(u, res)));
    const queue = [...EXTRA];
    const one = async () => {
      for (let u = queue.shift(); u; u = queue.shift()) {
        try { const r = await fetch(u, { cache: "reload" }); if (r.ok) await cache.put(u, r); } catch { /* offline: fetched on first use */ }
      }
    };
    await Promise.all(Array.from({ length: 6 }, one));
    await self.skipWaiting();
  })());
});

// Activate: drop older versions and take over open pages.
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("hipedup-") && key !== CACHE && key !== SHARE_CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // nothing on the pages asks another site; if something does, it is not kept
  if (req.method === "POST" && url.pathname === SHARE_PATH) { event.respondWith(receiveShare(req)); return; }
  if (req.method !== "GET") return;
  if (req.mode === "navigate") { event.respondWith(page(req)); return; }
  event.respondWith(asset(req));
});

/** Pages: the network first, so a new version shows at once; the cached copy when offline or slow. */
async function page(req) {
  const cache = await caches.open(CACHE), url = new URL(req.url);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 4000))]);
    if (res.ok) cache.put(url.pathname, res.clone()).catch(() => {}); // one copy a page, whatever follows the "?" in a link
    return res;
  } catch {
    return (await cache.match(url.pathname, { ignoreSearch: true })) || (await cache.match("/")) || Response.error();
  }
}

/** Everything else: the cached copy of that exact URL (scripts carry ?v=<hash>), else the network, kept for next time. */
async function asset(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = guarded(req.url, await fetch(req));
  if (res.ok && (res.type === "basic" || res.type === "default") && !req.headers.has("range")) cache.put(req, res.clone()).catch(() => {});
  return res;
}

/** Whether a shared file is a PDF, JPG, PNG or WebP by its first bytes, whatever it is called. */
async function isWanted(file) {
  const b = new Uint8Array(await file.slice(0, 1024).arrayBuffer()), text = String.fromCharCode(...b);
  return text.includes("%PDF-") || text.startsWith("\xff\xd8\xff") || text.startsWith("\x89PNG\r\n\x1a\n") || (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP");
}

/** Another website can post a form here too, to put its own files in front of a student. A share comes from an app, not a page. */
function fromAnotherSite(req) {
  return /^https?:/.test(req.referrer) && new URL(req.referrer).origin !== self.location.origin;
}

/**
 * A file shared to HipedUp from another app arrives as a form POST. Its files are kept in a local cache (never
 * sent anywhere) and the app opens with ?shared=<count>; app.js then loads them as if they had been dropped.
 */
async function receiveShare(req) {
  let n = 0, bytes = 0;
  if (fromAnotherSite(req)) return Response.redirect("/", 303);
  try {
    const form = await req.formData();
    const cache = await caches.open(SHARE_CACHE);
    for (const k of await cache.keys()) await cache.delete(k);
    for (const f of form.getAll("files")) {
      if (!(f instanceof File) || !f.size || n >= MAX_SHARED || bytes + f.size > MAX_SHARED_BYTES || !(await isWanted(f))) continue;
      bytes += f.size;
      await cache.put(`/__shared/${n}`, new Response(f, { headers: { "content-type": f.type || "application/octet-stream", "x-shared-at": String(Date.now()), "x-file-name": encodeURIComponent(f.name || `Shared file ${n + 1}`) } }));
      n++;
    }
  } catch { /* nothing usable was shared: the app says so */ }
  return Response.redirect(`/?shared=${n}`, 303);
}

// HipedUp service worker: the whole tool offline, and files shared from other apps (Android share target).
// It never sends anything anywhere: it only serves this site's own files from the Cache API, and keeps shared
// files in a local cache until the page picks them up.
/* build:start (written by scripts/build-sw.mjs; do not edit by hand) */
const VERSION = "d4e2dff327";
const CORE = [
  "/404.html",
  "/add-page-numbers/",
  "/compress-pdf/",
  "/crop-pdf/",
  "/css/app.css?v=a7ed2608d6",
  "/css/enhance.css?v=a7ed2608d6",
  "/css/tools.css?v=a7ed2608d6",
  "/css/workspace.css?v=a7ed2608d6",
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
  "/js/analytics.js?v=a7ed2608d6",
  "/js/app.js?v=a7ed2608d6",
  "/js/blank-pages.js?v=a7ed2608d6",
  "/js/engine.js?v=a7ed2608d6",
  "/js/enhance/detector.js?v=a7ed2608d6",
  "/js/enhance/draw.js?v=a7ed2608d6",
  "/js/enhance/enhance.js?v=a7ed2608d6",
  "/js/enhance/files.js?v=a7ed2608d6",
  "/js/enhance/finish.js?v=a7ed2608d6",
  "/js/enhance/image.js?v=a7ed2608d6",
  "/js/enhance/preview.js?v=a7ed2608d6",
  "/js/enhance/sheets.js?v=a7ed2608d6",
  "/js/enhance/store.js?v=a7ed2608d6",
  "/js/enhance/ui.js?v=a7ed2608d6",
  "/js/enhance/worker.js?v=a7ed2608d6",
  "/js/file-order.js?v=a7ed2608d6",
  "/js/filter-worker.js?v=a7ed2608d6",
  "/js/filters.js?v=a7ed2608d6",
  "/js/ink-ui.js?v=a7ed2608d6",
  "/js/keep.js?v=a7ed2608d6",
  "/js/layout.js?v=a7ed2608d6",
  "/js/lib/preserve/config.js?v=a7ed2608d6",
  "/js/lib/preserve/detect.js?v=a7ed2608d6",
  "/js/lib/preserve/structure.js?v=a7ed2608d6",
  "/js/old-settings.js?v=a7ed2608d6",
  "/js/preserve-ui.js?v=a7ed2608d6",
  "/js/preserve.js?v=a7ed2608d6",
  "/js/pwa.js?v=a7ed2608d6",
  "/js/settings.js?v=a7ed2608d6",
  "/js/setups.js?v=a7ed2608d6",
  "/js/sheet-styles.js?v=a7ed2608d6",
  "/js/sheet-ui.js?v=a7ed2608d6",
  "/js/sheet-view.js?v=a7ed2608d6",
  "/js/theme.js?v=a7ed2608d6",
  "/js/tools/add-page-numbers.js?v=a7ed2608d6",
  "/js/tools/compress-pdf.js?v=a7ed2608d6",
  "/js/tools/crop-pdf.js?v=a7ed2608d6",
  "/js/tools/hub.js?v=a7ed2608d6",
  "/js/tools/invert-pdf.js?v=a7ed2608d6",
  "/js/tools/jpg-to-pdf.js?v=a7ed2608d6",
  "/js/tools/kit.js?v=a7ed2608d6",
  "/js/tools/merge-pdf.js?v=a7ed2608d6",
  "/js/tools/notes-enhancer.js?v=a7ed2608d6",
  "/js/tools/organize-pdf.js?v=a7ed2608d6",
  "/js/tools/pdf-to-jpg.js?v=a7ed2608d6",
  "/js/tools/registry.js?v=a7ed2608d6",
  "/js/tools/split-pdf.js?v=a7ed2608d6",
  "/js/tools/ui.js?v=a7ed2608d6",
  "/js/track.js?v=a7ed2608d6",
  "/js/zones.js?v=a7ed2608d6",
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
const MAX_SHARED = 20;

// Install: the app shell, every page, script, stylesheet, font and icon, and the PDF engines (all or nothing),
// then the rest of /vendor (cmaps, fonts and decoders pdf.js loads only for some PDFs), a few at a time; a file
// that fails there is left to the network. Pages already open keep using the old worker until this one is ready.
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE.map((u) => new Request(u, { cache: "reload" })));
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
  if (url.origin !== self.location.origin) return; // the analytics beacon and anything else goes straight out
  if (req.method === "POST" && url.pathname === SHARE_PATH) { event.respondWith(receiveShare(req)); return; }
  if (req.method !== "GET") return;
  if (req.mode === "navigate") { event.respondWith(page(req)); return; }
  event.respondWith(asset(req));
});

/** Pages: the network first, so a new version shows at once; the cached copy when offline or slow. */
async function page(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 4000))]);
    if (res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch {
    const url = new URL(req.url);
    return (await cache.match(url.pathname, { ignoreSearch: true })) || (await cache.match("/")) || Response.error();
  }
}

/** Everything else: the cached copy of that exact URL (scripts carry ?v=<hash>), else the network, kept for next time. */
async function asset(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === "basic" && !req.headers.has("range")) cache.put(req, res.clone()).catch(() => {});
  return res;
}

/**
 * A file shared to HipedUp from another app arrives as a form POST. Its files are kept in a local cache (never
 * sent anywhere) and the app opens with ?shared=<count>; app.js then loads them as if they had been dropped.
 */
async function receiveShare(req) {
  let n = 0;
  try {
    const form = await req.formData();
    const cache = await caches.open(SHARE_CACHE);
    for (const k of await cache.keys()) await cache.delete(k);
    for (const f of form.getAll("files")) {
      if (!(f instanceof File) || !f.size || n >= MAX_SHARED) continue;
      await cache.put(`/__shared/${n}`, new Response(f, { headers: { "content-type": f.type || "application/octet-stream", "x-file-name": encodeURIComponent(f.name || `Shared file ${n + 1}`) } }));
      n++;
    }
  } catch { /* nothing usable was shared: the app says so */ }
  return Response.redirect(`/?shared=${n}`, 303);
}

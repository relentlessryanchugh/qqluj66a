// Writes the file lists and version into site/sw.js (between its build markers).
// CORE: precached on install (pages, scripts and stylesheets at their ?v= URLs, fonts, icons, the PDF engines).
// EXTRA: the rest of /vendor, fetched during install but allowed to fail (cmaps, standard fonts, decoders pdf.js loads only for some PDFs).
// VERSION: a hash of every served file, so any change ships a new worker and a fresh cache.
// stamp-assets.mjs runs this; run it alone with: node scripts/build-sw.mjs
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = fileURLToPath(new URL("../site/", import.meta.url));
const SKIP = new Set(["_local-test", "node_modules"]);
const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
};
const rel = (f) => relative(SITE, f).replace(/\\/g, "/");
const files = walk(SITE).map(rel).filter((f) => f !== "sw.js").sort();

const home = readFileSync(join(SITE, "index.html"), "utf8");
const stamp = (home.match(/\?v=([0-9a-f]{10})/) || [])[1];
if (!stamp) throw new Error("no ?v= stamp in index.html: run stamp-assets.mjs first");

const NOT_SERVED = /(^|\/)(README|LICENSE)(\.md)?$|\.LICENSE\.md$|\.txt$|\.xml$|^google[0-9a-f]+\.html$|^[0-9a-f]{32}\.txt$/i;
const core = [], extra = [];
for (const f of files) {
  if (NOT_SERVED.test(f)) continue;
  if (f.endsWith("index.html")) core.push(`/${f.slice(0, -"index.html".length)}`);
  else if (f.endsWith(".html")) core.push(`/${f}`);
  else if (/^(js|css)\/.*\.(js|css)$/.test(f)) core.push(`/${f}?v=${stamp}`);
  else if (f.startsWith("vendor/")) (/^vendor\/(pdfjs\/pdf(\.worker)?\.min\.mjs|pdf-lib\.esm\.min\.js)$/.test(f) ? core : extra).push(`/${f}`);
  else if (f === "icons/og-image.png" || f.startsWith("samples/")) extra.push(`/${f}`);
  else core.push(`/${f}`);
}

const hash = createHash("sha256");
for (const f of files) hash.update(f).update(readFileSync(join(SITE, f)));
const swPath = join(SITE, "sw.js");
const sw = readFileSync(swPath, "utf8");
hash.update(sw.replace(/\/\* build:start[\s\S]*?\/\* build:end \*\//, "")); // the worker's own code
const version = hash.digest("hex").slice(0, 10);
const block = `/* build:start (written by scripts/build-sw.mjs; do not edit by hand) */
const VERSION = "${version}";
const CORE = ${JSON.stringify(core, null, 2)};
const EXTRA = ${JSON.stringify(extra, null, 2)};
/* build:end */`;
const next = sw.replace(/\/\* build:start[\s\S]*?\/\* build:end \*\//, block);
if (next === sw && !sw.includes(`VERSION = "${version}"`)) throw new Error("build markers missing in sw.js");
writeFileSync(swPath, next);
console.log(`service worker ${version}: ${core.length} files on install, ${extra.length} after`);

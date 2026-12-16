// Adds ?v=<content hash> to every local script, module import, worker and stylesheet URL,
// so a browser never runs a cached old script with a newer page after a deploy.
// Run after editing anything in site/js or site/css: node scripts/stamp-assets.mjs
// (build-tools.mjs runs it for you.)
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = fileURLToPath(new URL("../site/", import.meta.url));
const SKIP = new Set(["vendor", "_local-test", "node_modules"]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(SITE);
const rel = (f) => relative(SITE, f).replace(/\\/g, "/");
const code = files.filter((f) => /^(js|css)\/.*\.(js|css)$/.test(rel(f)));
const pages = files.filter((f) => f.endsWith(".html"));
const strip = (s) => s.replace(/\?v=[0-9a-f]{10}/g, "");

const hash = createHash("sha256");
for (const f of code.sort()) hash.update(rel(f)).update(strip(readFileSync(f, "utf8")));
const v = hash.digest("hex").slice(0, 10);

// relative .js specifiers in import/export ... from "..." and new URL("...", import.meta.url); vendor files keep their URLs
const JS_REF = /((?:from|import)\s*\(?\s*["']|new URL\(\s*["'])(\.{1,2}\/(?!(?:\.\.\/)*vendor\/)[^"'?]+\.js)(?:\?v=[0-9a-f]{10})?(["'])/g;
const HTML_REF = /((?:src|href)=["'])((?:\/|\.\/)?(?:js|css)\/[^"'?]+\.(?:js|css))(?:\?v=[0-9a-f]{10})?(["'])/g;

let changed = 0;
const rewrite = (f, re) => {
  const before = readFileSync(f, "utf8");
  const after = before.replace(re, (_, a, path, q) => `${a}${path}?v=${v}${q}`);
  if (after !== before) { writeFileSync(f, after); changed++; }
};
for (const f of code.filter((f) => f.endsWith(".js"))) rewrite(f, JS_REF);
for (const f of pages) rewrite(f, HTML_REF);
console.log(`asset version ${v}: updated ${changed} files`);

// the service worker lists these exact URLs, and its version follows every file
await import("./build-sw.mjs");

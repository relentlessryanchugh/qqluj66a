// What keeps the site safe: the page policies, the bundled libraries, saved settings, file names, and what a PDF may carry.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PDFDocument, PDFName, PDFString } from "../site/vendor/pdf-lib.esm.min.js";
import { safeFileName } from "../site/js/safe-name.js";
import { removeActiveContent } from "../site/js/safe-pdf.js";
import { sanitizeSettings } from "../site/js/settings.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url)), SITE = `${ROOT}site/`;
const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const list = (dir, end) => readdirSync(dir, { recursive: true }).map((f) => f.replaceAll("\\", "/")).filter((f) => f.endsWith(end));
const pages = list(SITE, ".html").filter((f) => !f.startsWith("_local-test"));
const N = (s) => PDFName.of(s);

test("every page has the policy: no inline scripts, no other sites but the visit counter, no frames in other sites", () => {
  assert.ok(pages.length > 12);
  for (const f of pages) {
    const html = read(SITE + f), csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
    assert.ok(csp, `${f} has a policy`);
    assert.ok(!/<script|<link/.test(html.slice(0, html.indexOf("Content-Security-Policy"))), `${f}: the policy comes first`);
    assert.doesNotMatch(csp, /unsafe-inline|'unsafe-eval'|\*|https?:\/\/(?!static\.cloudflareinsights\.com\/beacon\.min\.js|cloudflareinsights\.com\/cdn-cgi\/rum)/, f);
    for (const need of ["object-src 'none'", "base-uri 'self'", "form-action 'none'", "frame-src 'none'"]) assert.ok(csp.includes(need), `${f}: ${need}`);
    for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) if (!attrs.includes("application/ld+json")) assert.equal(body.trim(), "", `${f}: inline script`);
    assert.doesNotMatch(html.replace(/<script[\s\S]*?<\/script>/g, ""), /<[^>]+\son[a-z]+\s*=|javascript:|\sstyle="/i, f);
    if (/<script src="[^"]*theme\.js/.test(html)) assert.match(html, /js\/guard\.js[^>]*><\/script>\s*<script src="[^"]*theme\.js/, `${f}: the frame guard is first`);
    else assert.match(html, /http-equiv="refresh"/, `${f} only sends on`);
  }
});

test("markup is written in the known places only, and nothing turns text into code", () => {
  const found = [];
  for (const f of list(`${SITE}js`, ".js")) {
    const s = read(`${SITE}js/${f}`);
    assert.doesNotMatch(s, /\beval\(|new Function|document\.write|srcdoc|set(Timeout|Interval)\(\s*["'`]/, f);
    if (/innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|setHTMLUnsafe/.test(s)) found.push(f);
  }
  // a new file here: check that nothing from a file, its name or the student reaches it, then add it
  assert.deepEqual(found.sort(), ["home/landing.js", "home/slides.js", "tools/kit.js", "tools/ui.js"]);
  for (const f of list(`${SITE}js/tools`, ".js")) for (const [line] of read(`${SITE}js/tools/${f}`).matchAll(/return `Downloaded.*/g)) {
    for (const [, x] of line.matchAll(/<b>\$\{([^}]*)\}/g)) assert.match(x, /^(escapeHtml|formatBytes)\(/, `${f}: the file name is escaped`);
  }
});

test("the bundled PDF libraries are the published ones", (t) => {
  if (!existsSync(`${ROOT}node_modules/pdfjs-dist`)) return t.skip("run npm ci first");
  for (const [ours, theirs] of [["pdf-lib.esm.min.js", "pdf-lib/dist/pdf-lib.esm.min.js"], ["pdfjs/pdf.min.mjs", "pdfjs-dist/build/pdf.min.mjs"], ["pdfjs/pdf.worker.min.mjs", "pdfjs-dist/build/pdf.worker.min.mjs"]]) {
    assert.ok(read(`${SITE}vendor/${ours}`) === read(`${ROOT}node_modules/${theirs}`), ours);
  }
  for (const f of list(`${SITE}vendor/pdfjs/wasm`, ".wasm")) assert.ok(readFileSync(`${SITE}vendor/pdfjs/wasm/${f}`).equals(readFileSync(`${ROOT}node_modules/pdfjs-dist/wasm/${f}`)), f);
});

test("publishing uses exact versions and only the rights it needs", () => {
  for (const f of list(`${ROOT}.github/workflows`, ".yml")) {
    const s = read(`${ROOT}.github/workflows/${f}`);
    for (const [, use] of s.matchAll(/uses:\s*(\S+)/g)) assert.match(use, /@[0-9a-f]{40}$/, `${f}: ${use}`);
    assert.match(s, /^permissions:\n  contents: read\n/m, f);
    assert.doesNotMatch(s, /pull_request_target|contents: write|write-all/, f);
  }
});

test("no keys or passwords in the site", () => {
  for (const f of list(SITE, "").filter((x) => /\.(js|html|json|txt|webmanifest|css)$/.test(x) && !x.startsWith("vendor/"))) {
    assert.doesNotMatch(read(SITE + f), /AKIA[0-9A-Z]{16}|AIza[\w-]{35}|gh[pousr]_\w{36}|github_pat_\w{40}|\bsk-[\w-]{20}|-----BEGIN [A-Z ]*PRIVATE KEY/, f);
  }
});

test("saved settings cannot bring in anything but known values", () => {
  const plain = sanitizeSettings({}), keys = Object.keys(plain).sort();
  const bad = JSON.parse('{"__proto__":{"admin":true},"constructor":{"prototype":{"admin":true}},"paper":"constructor","weight":"__proto__","currency":"<img src=x onerror=alert(1)>","rows":1e9,"cols":-1,"dpi":1e12,"costPerPage":-5,"filters":["threshold","<b>"],"tune":{"__proto__":{"x":1},"constructor":9},"extra":1}');
  const s = sanitizeSettings(bad);
  assert.equal({}.admin, undefined);
  assert.equal(s.admin, undefined);
  assert.deepEqual(Object.keys(s).sort(), keys);
  assert.deepEqual([s.paper, s.weight, s.currency, s.rows, s.cols, s.costPerPage], [plain.paper, plain.weight, plain.currency, plain.rows, plain.cols, plain.costPerPage]);
  assert.ok(s.dpi <= 300);
  for (const x of [null, 5, "x", [], [[]]]) assert.deepEqual(sanitizeSettings(x), plain);
});

test("file names stay names", () => {
  for (const ok of ["Biology, lecture 4.pdf", "जीव विज्ञान नोट्स.pdf", "notes (2) – ch.3.pdf", "a.b.c.pdf", "नमूना‍.pdf"]) assert.equal(safeFileName(ok), ok);
  assert.equal(safeFileName("../../etc/x.pdf"), "-..-etc-x.pdf");
  assert.equal(safeFileName("C:\\Windows\\x.pdf"), "C-Windows-x.pdf");
  assert.equal(safeFileName("notes\u202efdp.exe\u0000.pdf"), "notesfdp.exe.pdf");
  assert.equal(safeFileName("CON.pdf"), "_CON.pdf");
  assert.equal(safeFileName("Contents.pdf"), "Contents.pdf");
  for (const none of ["", "..", " . ", null, undefined]) assert.equal(safeFileName(none), "file");
  const long = safeFileName(`${"a".repeat(5000)}.pdf`);
  assert.ok(long.length === 150 && long.endsWith("a.pdf"));
});

test("what runs by itself is taken out of a PDF; its links and pages stay", async () => {
  const doc = await PDFDocument.create(), c = doc.context, page = doc.addPage([200, 200]);
  doc.addPage([300, 100]);
  const js = (code) => c.obj({ S: "JavaScript", JS: PDFString.of(code) });
  const annot = (A) => c.register(c.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 9, 9], A }));
  const web = c.obj({ S: "URI", URI: PDFString.of("https://example.com/a"), Next: js("next") });
  page.node.set(N("Annots"), c.obj([annot(web), annot(c.obj({ S: "Launch", F: PDFString.of("cmd.exe") })), annot(c.register(js("indirect"))),
    annot(c.obj({ S: "URI", URI: PDFString.of(" JavaScript:alert(1)") })), annot(c.obj({ S: "GoTo", D: [page.ref, "Fit"] }))]));
  page.node.set(N("AA"), c.obj({ O: js("page open") }));
  page.node.Resources()?.set(N("Font"), c.obj({ AA: { Type: "Font" } }));
  doc.catalog.set(N("OpenAction"), js("open"));
  doc.catalog.set(N("Names"), c.obj({ JavaScript: { Names: [PDFString.of("a"), c.register(js("named"))] }, Dests: { Names: [] } }));
  doc.catalog.set(N("AcroForm"), c.obj({ Fields: [], XFA: PDFString.of("<xdp/>") }));
  const saved = await PDFDocument.load(await doc.save()); // as it comes in: packed in object streams
  assert.ok(removeActiveContent(saved) >= 8);
  assert.equal(removeActiveContent(saved), 0, "nothing left the second time");
  const text = Buffer.from(await saved.save({ useObjectStreams: false })).toString("latin1");
  assert.doesNotMatch(text, /JavaScript|Launch|cmd\.exe|XFA|alert|\(open\)|named|indirect/i);
  assert.match(text, /https:\/\/example\.com\/a/);
  assert.match(text, /\/GoTo/);
  assert.match(text, /\/Dests/);
  assert.equal(saved.getPageCount(), 2);
});

/** The service worker with a stand-in for the browser around it. */
function worker(fetchIt) {
  const stores = new Map(), on = {};
  const key = (r) => new URL(typeof r === "string" ? r : r.url, "https://hipedup.com").href;
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return { put: async (r, res) => void m.set(key(r), res), match: async (r) => m.get(key(r))?.clone(), keys: async () => [...m.keys()].map((url) => ({ url })), delete: async (r) => m.delete(key(r)) };
  };
  const self = { addEventListener: (t, f) => { on[t] = f; }, location: new URL("https://hipedup.com/sw.js"), skipWaiting() {}, clients: { claim() {} } };
  class Req { constructor(u) { this.url = key(u); } }
  class Res extends Response { static redirect(to, status) { return { status, to }; } }
  vm.runInNewContext(read(`${SITE}sw.js`), { self, caches: { open, keys: async () => [...stores.keys()], delete: async (k) => stores.delete(k) }, fetch: async (r) => fetchIt(key(r)), Request: Req, Response: Res, Headers, URL, File, Uint8Array, setTimeout, Promise, console, encodeURIComponent, Date });
  const ask = async (type, event = {}) => { let p; on[type]({ ...event, waitUntil: (x) => { p = x; }, respondWith: (x) => { p = x; } }); return p; };
  return { stores, ask };
}

test("files sent by another website are turned away, and a share only brings in PDFs and pictures", async () => {
  const pdf = new File(["%PDF-1.7 x"], "../../notes.pdf", { type: "application/pdf" }), html = new File(["<script>"], "x.pdf", { type: "application/pdf" });
  const share = (w, files, referrer) => w.ask("fetch", { request: { url: "https://hipedup.com/share-target/", method: "POST", referrer, formData: async () => ({ getAll: () => files }) } });
  let w = worker(() => null);
  assert.equal((await share(w, [pdf], "https://evil.example/")).to, "/");
  assert.equal(w.stores.size, 0);
  assert.equal((await share(w, [html, pdf, "text"], "")).to, "/?shared=1");
  assert.equal((await share(w, [pdf], "android-app://com.whatsapp/")).to, "/?shared=1");
  w = worker(() => null);
  assert.equal((await share(w, Array(50).fill(pdf), "")).to, "/?shared=20");
  const big = Object.assign(new File(["%PDF-"], "b.pdf"), {}); Object.defineProperty(big, "size", { value: 400 * 1024 ** 2 });
  assert.equal((await share(w, [big, big, pdf], "")).to, "/?shared=2", "500 MB in all");
});

test("the workers that read files get a policy of their own, and odd links do not fill the storage", async () => {
  const w = worker((u) => new Response("ok", { headers: { "content-type": u.endsWith("js") ? "text/javascript" : "text/html" } }));
  await w.ask("install");
  const cache = [...w.stores.values()][0], before = cache.size;
  const parts = [...cache].filter(([u]) => /worker/.test(u) && !/openjpeg|wasm/.test(u));
  assert.equal(parts.length, 2);
  for (const [u, res] of parts) assert.match(res.headers.get("content-security-policy"), /default-src 'none'/, u);
  assert.equal([...cache].filter(([, r]) => r.headers.has("content-security-policy")).length, 2);
  for (let i = 0; i < 5; i++) await w.ask("fetch", { request: { url: `https://hipedup.com/?x=${i}`, method: "GET", mode: "navigate" } });
  assert.equal(cache.size, before);
});

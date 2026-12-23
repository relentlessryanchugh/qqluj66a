// What keeps the site safe: the page policies, the bundled libraries, saved settings, file names, and what a PDF may carry.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PDFDocument, PDFName, PDFString } from "../site/vendor/pdf-lib.esm.min.js";
import { safeFileName } from "../site/js/safe-name.js";
import { removeActiveContent } from "../site/js/safe-pdf.js";
import { isPlainFormScript } from "../site/js/safe-form.js";
import { sanitizeSettings } from "../site/js/settings.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url)), SITE = `${ROOT}site/`;
const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const list = (dir, end) => readdirSync(dir, { recursive: true }).map((f) => f.replaceAll("\\", "/")).filter((f) => f.endsWith(end));
const pages = list(SITE, ".html").filter((f) => !f.startsWith("_local-test"));
const N = (s) => PDFName.of(s);

test("every page has the policy: no inline scripts, no other sites, no frames in other sites", () => {
  assert.ok(pages.length > 12);
  for (const f of pages) {
    const html = read(SITE + f), csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
    assert.ok(csp, `${f} has a policy`);
    assert.ok(!/<script|<link/.test(html.slice(0, html.indexOf("Content-Security-Policy"))), `${f}: the policy comes first`);
    assert.doesNotMatch(csp, /unsafe-inline|'unsafe-eval'|\*|https?:/, f);
    assert.doesNotMatch(html, /<(script|img|iframe|source|video|audio)\b[^>]*\bsrc=.(https?:)?\/\//i, `${f}: nothing comes from another site`);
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
  assert.ok(removeActiveContent(saved).active >= 8);
  assert.deepEqual(removeActiveContent(saved), { active: 0, files: 0, sums: 0 }, "nothing left the second time");
  const text = Buffer.from(await saved.save({ useObjectStreams: false })).toString("latin1");
  assert.doesNotMatch(text, /JavaScript|Launch|cmd\.exe|XFA|alert|\(open\)|named|indirect/i);
  assert.match(text, /https:\/\/example\.com\/a/);
  assert.match(text, /\/GoTo/);
  assert.match(text, /\/Dests/);
  assert.equal(saved.getPageCount(), 2);
});

test("attached files are taken out with their contents; what a page itself uses stays", async () => {
  const doc = await PDFDocument.create(), c = doc.context, page = doc.addPage([200, 200]);
  for (const n of ["listed", "panel"]) await doc.attach(Buffer.from(`SECRET-${n}`), `${n}.exe`, { mimeType: "application/octet-stream" });
  await doc.flush();
  const file = (text, name) => c.register(c.obj({ Type: "Filespec", F: PDFString.of(name), EF: { F: c.register(c.stream(text, { Type: "EmbeddedFile" })) } }));
  const pin = c.register(c.obj({ Type: "Annot", Subtype: "FileAttachment", Rect: [0, 0, 9, 9], P: page.ref, FS: file("SECRET-pinned", "pin.exe") }));
  const popup = c.register(c.obj({ Type: "Annot", Subtype: "Popup", Rect: [0, 0, 9, 9], Parent: pin }));
  const film = c.register(c.obj({ Type: "Annot", Subtype: "Screen", Rect: [0, 0, 9, 9], A: { S: "Rendition", R: { S: "MR", C: { S: "MCD", D: file("FILM-data", "film.mp4") } } } }));
  const link = c.register(c.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 9, 9], A: { S: "URI", URI: PDFString.of("https://example.com/a") } }));
  page.node.set(N("Annots"), c.obj([pin, popup, film, link]));
  page.node.set(N("AF"), c.obj([file("SECRET-data", "data.xml")]));
  doc.catalog.set(N("StructTreeRoot"), c.obj({ Type: "StructTreeRoot", K: { Type: "OBJR", Obj: pin } })); // still points at the pin
  doc.catalog.set(N("Collection"), c.obj({ View: "D" }));
  const saved = await PDFDocument.load(await doc.save());
  assert.deepEqual(removeActiveContent(saved), { active: 0, files: 4, sums: 0 });
  const raw = await saved.save({ useObjectStreams: false }), text = Buffer.from(raw).toString("latin1");
  assert.doesNotMatch(text, /\.exe|data\.xml|EmbeddedFiles|Collection|SECRET/);
  assert.equal(text.match(/\/EmbeddedFile\b/g).length, 1, "the film on the page");
  assert.match(text, /film\.mp4/);
  const again = await PDFDocument.load(raw);
  assert.equal(again.getPage(0).node.Annots().size(), 2);
  assert.equal(again.getPageCount(), 1);
});

test("form sums that Acrobat writes itself stay; any other script goes", async () => {
  const good = ['AFSimple_Calculate("SUM", new Array ("Text1", "Total \u00e9"));', "AFNumber_Format(2, 0, 0, 0, \"\", true);", "AFNumber_Keystroke(2,-1,0,0,'\\u20b9',true)", 'AFDate_FormatEx("mm/dd/yyyy");', "AFRange_Validate(true, 0, true, 100.5);",
    'AFSimple_Calculate("PRD", ["a", "b"]);\r\n', '/** BVCALC a*(b+2)/100 EVCALC **/ event.value=(AFMakeNumber(getField("a").value)) * ((AFMakeNumber(getField("b").value)) + (2)) / (100)', 'event.value = -this.getField("a.b").value - .5;'];
  for (const s of good) assert.ok(isPlainFormScript(s), s);
  const bad = ["", "app.alert(1)", 'AFSimple_Calculate("SUM", app.launchURL("x"));', 'AFNumber_Format(2,0,0,0,"",true); app.alert(1)', 'event.value=getField("a").value; this.submitForm("https://x")', 'event.value=getField("a")["value"]', "event.value=1;x=2",
    '/* a */ app.alert(1) /* " */', 'event.value=1 // "\napp.alert(1)', 'AFNumber_Format(2,0,0,0,"\\",true);app.alert("",1)', "event.value=`${app.alert(1)}`", "AFMakeNumber=app.alert", "AFNumber_Format=1", 'AFExecuteThisScript("x")', "eval('1')", 'event.value=getField("a").value.constructor("x")()', 'getField("a").value=1', "event.value=/\"/.source", `event.value=${"(".repeat(500)}1${")".repeat(500)}`, "x".repeat(30000), null];
  for (const s of bad) assert.ok(!isPlainFormScript(s), String(s).slice(0, 80));
  const slow = Date.now(); isPlainFormScript(`event.value=${"1+(".repeat(6000)}`); isPlainFormScript(`event.value=${"-".repeat(19000)}1`); isPlainFormScript(`AFNumber_Format(${"1,".repeat(9000)}`); assert.ok(Date.now() - slow < 3000, "no script makes the check slow");

  const doc = await PDFDocument.create(), c = doc.context, page = doc.addPage([200, 200]), form = doc.getForm();
  const act = (code, stream) => c.obj({ S: "JavaScript", JS: stream ? c.register(c.flateStream(code)) : PDFString.of(code.replace(/([\\()])/g, "\\$1")) });
  [[good[0].replace("\u00e9", "e")], [good[6], true], ["app.alert('evil')"], ["app.alert('evil')", true]].forEach(([code, stream], i) => {
    const f = form.createTextField(`f${i}`); f.setText(String(i)); f.addToPage(page, { x: 9, y: 40 * i, width: 50, height: 20 });
    f.acroField.dict.set(N("AA"), c.obj({ C: act(code, stream), K: act("AFNumber_Keystroke(2,0,0,0,\"\",true);") }));
  });
  page.node.set(N("AA"), c.obj({ C: act("app.alert('evil page')") }));
  const saved = await PDFDocument.load(await doc.save());
  assert.deepEqual(removeActiveContent(saved), { active: 3, files: 0, sums: 2 });
  const back = (await PDFDocument.load(await saved.save())).getForm(), script = (i) => back.getTextField(`f${i}`).acroField.dict.lookup(N("AA")).lookup(N("C")).lookup(N("JS"))?.decodeText();
  assert.equal(script(0), good[0].replace("\u00e9", "e"));
  assert.equal(script(1), good[6]);
  assert.equal(script(2), undefined);
  assert.equal(script(3), undefined);
  assert.deepEqual([0, 1, 2, 3].map((i) => back.getTextField(`f${i}`).getText()), ["0", "1", "2", "3"], "the values stay");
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

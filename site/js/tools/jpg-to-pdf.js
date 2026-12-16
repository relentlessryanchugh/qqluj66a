// JPG to PDF: images in order, upright (EXIF), rotated, on fit/A4/Letter pages. JPGs are embedded unchanged.
import { PDFDocument, degrees } from "../../vendor/pdf-lib.esm.min.js";
import { checkImageSize } from "../engine.js?v=5c0d8bd4d3";
import { $, el, ICON, actionPanel, checkAbort, deliver, escapeHtml, formatBytes, moveItem, nextToolsHtml, segs, setupIntake, showError, showWorkspace, sortable } from "./kit.js?v=5c0d8bd4d3";

let items = []; // { id, file, rot, exif, w, h (as displayed before user rotation), canvas }
let nextId = 1;
const panel = actionPanel();
const orient = segs("orient");
const margin = segs("margin");
const PAPER = { a4: [595.28, 841.89], letter: [612, 792] };
const MM = 2.83464567;
const PX = 0.75; // points per pixel (96 dpi) for "fit to image" pages
const isJpeg = (f) => f.type === "image/jpeg" || /\.jpe?g$/i.test(f.name);
const isPng = (f) => f.type === "image/png" || /\.png$/i.test(f.name);

/** EXIF orientation (1-8) of a JPEG, 1 when absent. */
async function exifOrientation(file) {
  const v = new DataView(await file.slice(0, 128 * 1024).arrayBuffer());
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return 1;
  let o = 2;
  while (o + 4 < v.byteLength) {
    const marker = v.getUint16(o), len = v.getUint16(o + 2);
    if (marker === 0xffe1 && v.getUint32(o + 4) === 0x45786966) { // "Exif"
      const t = o + 10, le = v.getUint16(t) === 0x4949;
      const ifd = t + v.getUint32(t + 4, le);
      const n = v.getUint16(ifd, le);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (e + 10 > v.byteLength) break;
        if (v.getUint16(e, le) === 0x0112) return v.getUint16(e + 8, le) || 1;
      }
      return 1;
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
    o += 2 + len;
  }
  return 1;
}
const EXIF_ROT = { 1: 0, 3: 180, 6: 90, 8: 270 }; // orientations without a mirror flip

async function add(files) {
  document.body.style.cursor = "progress";
  const bad = [], tooBig = [];
  for (const file of files) {
    try {
      await checkImageSize(file); // refuses images over 100 MP from their header, before decoding
      const bmp = await createImageBitmap(file); // decoded upright (EXIF applied)
      const k = Math.min(1, 240 / Math.max(bmp.width, bmp.height));
      const canvas = el("canvas", { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
      canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
      items.push({ id: nextId++, file, rot: 0, exif: isJpeg(file) ? await exifOrientation(file) : 1, w: bmp.width, h: bmp.height, canvas });
      bmp.close();
    } catch (err) {
      if (err?.reason === "too-large") { tooBig.push(file.name); continue; }
      console.error(err);
      bad.push(file.name);
    }
  }
  document.body.style.cursor = "";
  showError([
    bad.length ? `${bad.join(", ")} couldn't be read as ${bad.length === 1 ? "an image" : "images"}.` : "",
    tooBig.length ? `${tooBig.join(", ")} ${tooBig.length === 1 ? "is" : "are"} too large to open (over 100 megapixels).` : "",
  ].filter(Boolean).join(" "));
  if (items.length) { showWorkspace(); render(); }
}

function render() {
  $("#pages").replaceChildren(...items.map((it, i) => {
    const s = it.rot % 180 ? Math.min(it.w / it.h, it.h / it.w) : 1;
    it.canvas.style.transform = it.rot ? `rotate(${it.rot}deg) scale(${s})` : "";
    const mini = (icon, label, fn) => el("button", { class: "mini", type: "button", "aria-label": label, title: label, trustedHtml: icon, onclick: fn });
    return el("li", { class: "pg", dataset: { sort: "" }, title: it.file.name },
      el("div", { class: "tools" },
        mini(ICON.rotL, "Rotate left", () => { it.rot = (it.rot + 270) % 360; render(); }),
        mini(ICON.rotR, "Rotate right", () => { it.rot = (it.rot + 90) % 360; render(); }),
        mini(ICON.x, "Remove", () => { items = items.filter((x) => x !== it); if (!items.length) showWorkspace(false); else render(); })),
      el("div", { class: "frame" }, it.canvas), el("span", { class: "cap" }, `${i + 1} · ${it.file.name}`));
  }));
  const total = items.reduce((s, x) => s + x.file.size, 0);
  $("#count").textContent = `${items.length} image${items.length === 1 ? "" : "s"} · ${formatBytes(total)}`;
  $("#run").textContent = `Convert ${items.length} image${items.length === 1 ? "" : "s"} to PDF`;
  orient.disabled($("#size").value === "fit");
}

/** Bytes to embed + how to place them: { bytes, png, rot (clockwise, applied when drawing) }. */
async function prepare(it, shrink) {
  const exifRot = EXIF_ROT[it.exif];
  const big = Math.max(it.w, it.h) > 2400;
  if (isJpeg(it.file) && exifRot !== undefined && !(shrink && big)) return { bytes: await it.file.arrayBuffer(), png: false, rot: (exifRot + it.rot) % 360 };
  if (isPng(it.file) && !(shrink && big)) return { bytes: await it.file.arrayBuffer(), png: true, rot: it.rot };
  // everything else goes through a canvas, already upright
  const bmp = await createImageBitmap(it.file);
  const k = shrink && big ? 2400 / Math.max(bmp.width, bmp.height) : 1;
  const c = el("canvas", { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  const ctx = c.getContext("2d");
  const lossless = /\.(png|gif|bmp)$/i.test(it.file.name) && !shrink;
  if (!lossless) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise((r) => c.toBlob(r, lossless ? "image/png" : "image/jpeg", shrink ? 0.85 : 0.92));
  c.width = c.height = 0;
  return { bytes: await blob.arrayBuffer(), png: lossless, rot: it.rot };
}

sortable($("#pages"), { item: ".pg", onMove: (a, b) => { moveItem(items, a, b); render(); } });
$("#sort").onclick = () => { items.sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true })); render(); };
$("#size").onchange = render;
setupIntake({ zone: $(".dropzone"), input: [$("#file-input"), $("#add-input")], accept: "image", onFiles: add, onReject: showError });

$("#run").onclick = () => panel.run(async (signal, set) => {
  const doc = await PDFDocument.create();
  const size = $("#size").value, m = (+margin.value) * MM, shrink = $("#shrink").checked;
  for (let k = 0; k < items.length; k++) {
    checkAbort(signal);
    const it = items[k];
    set(k, items.length, `Adding ${it.file.name}`);
    const p = await prepare(it, shrink);
    let img;
    try { img = p.png ? await doc.embedPng(p.bytes) : await doc.embedJpg(p.bytes); }
    catch (err) { console.error(err); throw new Error(`${it.file.name} couldn't be added to the PDF.`); }
    const side = p.rot % 180 !== 0;
    const dw = side ? img.height : img.width, dh = side ? img.width : img.height; // as it will appear
    let W, H;
    if (size === "fit") {
      const cap = Math.min(1, (14400 - 2 * m) / (Math.max(dw, dh) * PX));
      W = dw * PX * cap + 2 * m; H = dh * PX * cap + 2 * m;
    } else {
      const [a, b] = PAPER[size];
      const land = orient.value === "landscape" || (orient.value === "auto" && dw > dh);
      [W, H] = land ? [b, a] : [a, b];
    }
    const fit = Math.min((W - 2 * m) / dw, (H - 2 * m) / dh);
    const w = dw * fit, h = dh * fit, x = (W - w) / 2, y = (H - h) / 2;
    const anchor = { 0: [x, y], 90: [x, y + h], 180: [x + w, y + h], 270: [x + w, y] }[p.rot];
    doc.addPage([W, H]).drawImage(img, { x: anchor[0], y: anchor[1], width: img.width * fit, height: img.height * fit, rotate: degrees(-p.rot) });
    await new Promise((r) => setTimeout(r, 0));
  }
  set(items.length, items.length, "Saving");
  const bytes = await doc.save();
  let name = ($("#outname").value.trim() || "images.pdf").replace(/[\\/:*?"<>|]+/g, "-");
  if (!/\.pdf$/i.test(name)) name += ".pdf";
  deliver([{ name, data: bytes }]);
  return `Downloaded <b>${escapeHtml(name)}</b>: ${items.length} pages, ${formatBytes(bytes.length)}.${nextToolsHtml("jpg-to-pdf")}`;
});

// Generates the tool pages, the /tools/ hub, the homepage tool grid, the sitemap and llms.txt
// from site/js/tools/registry.js. Run: node scripts/build-tools.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const { TOOLS, ICONS, CATEGORIES, toolBySlug, toolHref } = await import(pathToFileURL(path.join(SITE, "js/tools/registry.js")).href);
const ORIGIN = "https://hipedup.com";
const TODAY = new Date().toISOString().slice(0, 10);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const home = readFileSync(path.join(SITE, "index.html"), "utf8");
const BRAND = home.match(/<a class="brand"[\s\S]*?<\/a>/)[0];
const PILL = home.match(/<span class="privacy-pill"[\s\S]*?<\/span>/)[0];
const ANALYTICS = home.match(/<!-- Cloudflare Web Analytics -->[\s\S]*?<!-- End Cloudflare Web Analytics -->/)[0];

const nav = (current) => `<nav class="topnav" aria-label="Main">
      <a href="/"${current === "home" ? ' aria-current="page"' : ""}>Print slides</a>
      <a href="/tools/"${current === "tools" ? ' aria-current="page"' : ""}>All tools</a>
    </nav>`;
const header = (current) => `<header class="topbar">
    ${BRAND.replace('href="./"', 'href="/"')}
    ${nav(current)}
    ${PILL}
  </header>`;
const footer = () => `<footer class="site-footer">
    <div class="inner">
      <nav aria-label="All tools">${TOOLS.map((t) => `<a href="${toolHref(t)}">${esc(t.name)}</a>`).join("")}</nav>
      <span>Free, no sign-up. Files stay on your device.</span>
    </div>
  </footer>`;

const tile = (t) => `<span class="tile${t.category === "image" ? " image" : ""}">${ICONS[t.icon]}</span>`;
const card = (t, { heading = "h3" } = {}) => `<li><a class="tool-card" href="${toolHref(t)}" data-cat="${t.category}" data-name="${esc(`${t.name} ${t.short}`.toLowerCase())}">
        ${t.badge ? `<span class="badge">${esc(t.badge)}</span>` : ""}${tile(t)}
        <${heading}>${esc(t.name)}</${heading}>
        <p>${esc(t.short)}</p>
        <span class="go">Open tool →</span>
      </a></li>`;
const grid = (tools, id = "") => `<ul class="tool-grid"${id ? ` id="${id}"` : ""}>
      ${tools.map((t) => card(t)).join("\n      ")}
    </ul>`;

function head({ title, description, url, schema, extraCss = true }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://cloudflareinsights.com; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'">
  <meta name="referrer" content="strict-origin-when-cross-origin">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="theme-color" content="#0E0E12">
  <meta property="og:site_name" content="HipedUp">
  <meta property="og:title" content="${esc(title.replace(/ \| HipedUp$/, ""))}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${ORIGIN}/icons/og-image.png">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="canonical" href="${url}">
  <link rel="icon" href="/favicon.ico" sizes="32x32">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="preload" href="/fonts/space-grotesk.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/css/app.css">
  ${extraCss ? '<link rel="stylesheet" href="/css/tools.css">' : ""}
  <script type="application/ld+json">${JSON.stringify(schema)}</script>`;
}

// ------------------------------------------------------------------ shared workspace parts
const sideFoot = (label, id = "run") => `<div class="side-foot">
          <button class="btn btn-primary" id="${id}" type="button">${label}</button>
          <div id="progress" class="progress" hidden><div class="bar"><span id="progress-bar"></span></div><div class="progress-row"><span id="progress-text"></span><button class="link" id="cancel" type="button">Cancel</button></div></div>
          <div id="result" class="result" role="status" hidden></div>
        </div>`;
const UP = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 31V11m0 0l-8 8m8-8l8 8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 29v6a4 4 0 004 4h22a4 4 0 004-4v-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
const acceptAttr = (t) => t.accept === "image" ? "image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif" : "application/pdf,.pdf";
const intake = (t) => `<div id="intake">
        <label class="dropzone" tabindex="0">
          <input id="file-input" type="file" accept="${acceptAttr(t)}"${t.multiple ? " multiple" : ""} hidden>
          ${UP}
          <strong>${esc(t.drop)}</strong>
          <span>or click to choose ${t.accept === "image" ? "images" : t.multiple ? "files" : "a file"}. Nothing is uploaded.</span>
        </label>
        <p id="load-error" class="error" role="alert" hidden></p>
      </div>`;
const addBtn = (t, label) => `<label class="btn btn-ghost small" title="${label}"><input id="add-input" type="file" accept="${acceptAttr(t)}" multiple hidden>+ ${label}</label>`;
const seg = (id, label, opts, val) => `<div class="opt"><span>${label}</span><div class="segs" id="${id}" role="radiogroup" aria-label="${label}">${opts.map(([v, l]) => `<button type="button" role="radio" data-v="${v}" aria-checked="${v === val}">${l}</button>`).join("")}</div></div>`;
const choice = (name, opts, val) => `<div class="cards-choice">${opts.map(([v, b, s]) => `<label class="choice"><input type="radio" name="${name}" value="${v}"${v === val ? " checked" : ""}><b>${b}</b><small>${s}</small></label>`).join("")}</div>`;
const pager = `<div class="pager2"><button class="icon-btn" id="prev" type="button" aria-label="Previous page">‹</button><span id="page-label">Page 1</span><button class="icon-btn" id="next" type="button" aria-label="Next page">›</button></div>`;

const WORK = {
  "merge-pdf": (t) => `<div class="work-main">
          <div class="work-bar"><span id="count" class="muted"></span><span class="spacer"></span>
            <button class="btn btn-ghost small" id="sort" type="button">Sort A–Z</button>
            <button class="btn btn-ghost small" id="reverse" type="button">Reverse</button>
            ${addBtn(t, "Add PDFs")}</div>
          <ol id="files" class="files-list"></ol>
          <p class="hint hint-below">Drag cards to change the order. Leave Pages empty to keep the whole file.</p>
        </div>
        <aside class="work-side">
          <h2>Options</h2>
          <label class="opt"><span>File name</span><input id="outname" type="text" value="merged.pdf" spellcheck="false"></label>
          <label class="checkline"><input type="checkbox" id="pad"> Start each file on an odd page</label>
          <p class="muted small m-0">Adds a blank page where needed so every file starts on a fresh sheet when printed double-sided.</p>
          ${sideFoot("Merge PDF")}
        </aside>`,
  "split-pdf": () => `<div class="work-main">
          <div class="work-bar"><span id="count" class="muted"></span><span class="spacer"></span>
            <button class="btn btn-ghost small" id="sel-all" type="button">Select all</button>
            <button class="btn btn-ghost small" id="sel-none" type="button">Clear</button>
            <button class="btn btn-ghost small" id="change" type="button">Change file</button></div>
          <ol id="pages" class="pages"></ol>
        </div>
        <aside class="work-side">
          <h2>Split mode</h2>
          ${choice("mode", [["extract", "Extract pages", "Click the pages you want, or type them. Saved as one PDF."], ["ranges", "Custom ranges", "One file per range, such as chapters."], ["every", "Every N pages", "Cut into equal parts."], ["single", "One file per page", "Every page becomes its own PDF."]], "extract")}
          <label class="opt" data-for="extract"><span>Pages to extract</span><input id="pick" type="text" placeholder="e.g. 1-3, 7" spellcheck="false"><small class="err" id="pick-err" hidden></small></label>
          <label class="checkline" data-for="extract"><input type="checkbox" id="separate"> Save each chosen page as its own file</label>
          <label class="opt" data-for="ranges" hidden><span>Ranges, one file each</span><input id="ranges" type="text" placeholder="e.g. 1-12, 13-30, 31-" spellcheck="false"><small class="err" id="ranges-err" hidden></small></label>
          <label class="opt" data-for="every" hidden><span>Pages per file</span><input id="every" type="number" min="1" value="2"></label>
          <div id="plan" class="split-preview" aria-live="polite"></div>
          ${sideFoot("Split PDF")}
        </aside>`,
  "compress-pdf": (t) => `<div class="work-main">
          <div class="work-bar"><span id="count" class="muted"></span><span class="spacer"></span>${addBtn(t, "Add PDFs")}</div>
          <ol id="files" class="files-list"></ol>
        </div>
        <aside class="work-side">
          <h2>Compression</h2>
          ${choice("level", [["light", "Light", "Lossless clean-up. Images untouched."], ["balanced", "Balanced", "Recompress images at high quality. Best for most files."], ["strong", "Strong", "Smaller images, still clear on screen."], ["max", "Max (pages as images)", "Smallest file. Text is no longer selectable."]], "balanced")}
          <label class="checkline"><input type="checkbox" id="gray"> Make images grayscale</label>
          <label class="checkline"><input type="checkbox" id="strip" checked> Remove hidden metadata</label>
          ${sideFoot("Compress PDF")}
        </aside>`,
  "pdf-to-jpg": () => `<div class="work-main">
          <div class="work-bar"><span id="count" class="muted"></span><span class="spacer"></span>
            <button class="btn btn-ghost small" id="sel-all" type="button">Select all</button>
            <button class="btn btn-ghost small" id="sel-none" type="button">Clear</button>
            <button class="btn btn-ghost small" id="change" type="button">Change file</button></div>
          <ol id="pages" class="pages"></ol>
        </div>
        <aside class="work-side">
          <h2>Image settings</h2>
          ${seg("format", "Format", [["jpg", "JPG"], ["png", "PNG"], ["webp", "WebP"]], "jpg")}
          ${seg("dpi", "Resolution", [["72", "72"], ["150", "150"], ["220", "220"], ["300", "300 DPI"]], "150")}
          <label class="opt" id="quality-row"><span>Quality <output id="quality-out">90</output></span><input id="quality" type="range" min="50" max="100" step="1" value="90"></label>
          <p class="muted small mt-4" id="estimate"></p>
          ${sideFoot("Convert to JPG")}
        </aside>`,
  "jpg-to-pdf": (t) => `<div class="work-main">
          <div class="work-bar"><span id="count" class="muted"></span><span class="spacer"></span>
            <button class="btn btn-ghost small" id="sort" type="button">Sort A–Z</button>
            ${addBtn(t, "Add images")}</div>
          <ol id="pages" class="pages"></ol>
          <p class="hint hint-below">Drag to reorder. Use the buttons on an image to rotate or remove it.</p>
        </div>
        <aside class="work-side">
          <h2>Page setup</h2>
          <label class="opt"><span>Page size</span><select id="size"><option value="fit">Fit to image</option><option value="a4" selected>A4</option><option value="letter">Letter</option></select></label>
          ${seg("orient", "Orientation", [["auto", "Auto"], ["portrait", "Portrait"], ["landscape", "Landscape"]], "auto")}
          ${seg("margin", "Margin", [["0", "None"], ["8", "Small"], ["20", "Large"]], "8")}
          <label class="checkline"><input type="checkbox" id="shrink"> Shrink large photos (smaller file)</label>
          <label class="opt"><span>File name</span><input id="outname" type="text" value="images.pdf" spellcheck="false"></label>
          ${sideFoot("Convert to PDF")}
        </aside>`,
  "add-page-numbers": () => `<div class="work-main">
          <div class="work-bar">${pager}<span class="spacer"></span><span id="fname" class="muted"></span><button class="btn btn-ghost small" id="change" type="button">Change file</button></div>
          <div class="stage2"><div class="pview" id="pview"><canvas id="canvas"></canvas><span class="pnum-ghost" id="ghost"></span></div></div>
        </div>
        <aside class="work-side">
          <h2>Number style</h2>
          <div class="opt"><span>Position</span><div class="pos-grid" id="pos" role="radiogroup" aria-label="Position">
            <button type="button" role="radio" data-v="tl" aria-label="Top left"></button><button type="button" role="radio" data-v="tc" aria-label="Top centre"></button><button type="button" role="radio" data-v="tr" aria-label="Top right"></button>
            <button type="button" class="mid" tabindex="-1" aria-hidden="true"></button><button type="button" class="mid" tabindex="-1" aria-hidden="true"></button><button type="button" class="mid" tabindex="-1" aria-hidden="true"></button>
            <button type="button" role="radio" data-v="bl" aria-label="Bottom left"></button><button type="button" role="radio" data-v="bc" aria-label="Bottom centre"></button><button type="button" role="radio" data-v="br" aria-label="Bottom right"></button>
          </div></div>
          <label class="opt"><span>Format</span><select id="fmt"><option value="n">1</option><option value="page">Page 1</option><option value="of" selected>1 / 10</option><option value="pageof">Page 1 of 10</option><option value="dash">– 1 –</option></select></label>
          <div class="opt-row">
            <label class="opt"><span>Start at</span><input id="start" type="number" value="1" min="0"></label>
            <label class="opt"><span>Skip first</span><input id="skip" type="number" value="0" min="0"></label>
          </div>
          <label class="opt"><span>Only these pages <small>(optional)</small></span><input id="only" type="text" placeholder="e.g. 3-20" spellcheck="false"><small class="err" id="only-err" hidden></small></label>
          <div class="opt-row">
            <label class="opt"><span>Font</span><select id="font"><option value="Helvetica">Sans</option><option value="HelveticaBold">Sans bold</option><option value="TimesRoman">Serif</option><option value="Courier">Mono</option></select></label>
            <label class="opt"><span>Colour</span><input id="color" type="color" value="#3a3b44" class="color-input"></label>
          </div>
          <label class="opt"><span>Size <output id="size-out">11</output> pt</span><input id="size" type="range" min="7" max="28" value="11"></label>
          <label class="opt"><span>Distance from edge <output id="edge-out">12</output> mm</span><input id="edge" type="range" min="4" max="30" value="12"></label>
          <label class="checkline"><input type="checkbox" id="mirror"> Mirror left/right on even pages (books)</label>
          ${sideFoot("Add page numbers")}
        </aside>`,
  "organize-pdf": (t) => `<div class="work-main">
          <div class="work-bar">
            <button class="btn btn-ghost small" id="undo" type="button" title="Undo (Ctrl+Z)">↶ Undo</button>
            <button class="btn btn-ghost small" id="redo" type="button" title="Redo (Ctrl+Shift+Z)">↷ Redo</button>
            <span class="spacer"></span>
            <button class="btn btn-ghost small" id="rot-l" type="button" title="Rotate left">⟲ Rotate</button>
            <button class="btn btn-ghost small" id="rot-r" type="button" title="Rotate right">⟳ Rotate</button>
            <button class="btn btn-ghost small" id="dup" type="button">Duplicate</button>
            <button class="btn btn-ghost small" id="blank" type="button">+ Blank</button>
            <button class="btn btn-ghost small" id="del" type="button">Delete</button>
            ${addBtn(t, "Add PDF")}</div>
          <div class="work-bar work-bar-tight"><span id="count" class="muted"></span><span class="spacer"></span>
            <button class="link" id="sel-all" type="button">Select all</button><button class="link" id="sel-none" type="button">Clear selection</button><button class="link" id="reverse" type="button">Reverse order</button></div>
          <ol id="pages" class="pages"></ol>
          <p class="hint hint-below">Drag to reorder. Click to select, Shift-click for a run, Ctrl or Cmd-click to add. Delete removes, R rotates.</p>
        </div>
        <aside class="work-side">
          <h2>Save</h2>
          <label class="opt"><span>File name</span><input id="outname" type="text" value="organized.pdf" spellcheck="false"></label>
          <p class="muted small mt-6" id="summary"></p>
          ${sideFoot("Save PDF")}
        </aside>`,
  "crop-pdf": () => `<div class="work-main">
          <div class="work-bar">${pager}<span class="spacer"></span><span id="fname" class="muted"></span><button class="btn btn-ghost small" id="change" type="button">Change file</button></div>
          <div class="stage2"><div class="pview" id="pview"><canvas id="canvas"></canvas><div class="cropbox" id="cropbox"><span class="h" data-h="nw"></span><span class="h" data-h="n"></span><span class="h" data-h="ne"></span><span class="h" data-h="e"></span><span class="h" data-h="se"></span><span class="h" data-h="s"></span><span class="h" data-h="sw"></span><span class="h" data-h="w"></span><span class="dims" id="dims"></span></div></div></div>
        </div>
        <aside class="work-side">
          <h2>Crop</h2>
          ${choice("mode", [["manual", "Draw a crop box", "Drag the box or its handles, or type the margins."], ["auto", "Auto-trim margins", "Finds the content on each page and trims the empty border."]], "manual")}
          <div data-for="manual">
            <div class="opt-row">
              <label class="opt"><span>Top (mm)</span><input id="m-t" type="number" min="0" step="0.5" value="0"></label>
              <label class="opt"><span>Bottom (mm)</span><input id="m-b" type="number" min="0" step="0.5" value="0"></label>
              <label class="opt"><span>Left (mm)</span><input id="m-l" type="number" min="0" step="0.5" value="0"></label>
              <label class="opt"><span>Right (mm)</span><input id="m-r" type="number" min="0" step="0.5" value="0"></label>
            </div>
            <button class="link" id="reset-crop" type="button">Reset crop</button>
          </div>
          <label class="opt" data-for="auto" hidden><span>Keep a margin of <output id="pad-out">4</output> mm</span><input id="pad" type="range" min="0" max="20" step="1" value="4"></label>
          <label class="opt"><span>Apply to</span><select id="apply"><option value="all">All pages</option><option value="odd">Odd pages</option><option value="even">Even pages</option><option value="this">This page only</option></select></label>
          ${sideFoot("Crop PDF")}
        </aside>`,
  "invert-pdf": () => `<div class="work-main">
          <div class="work-bar">${pager}<span class="spacer"></span><span id="fname" class="muted"></span><button class="btn btn-ghost small" id="change" type="button">Change file</button></div>
          <div class="stage2 stage-pair"><figure class="cmp"><canvas id="before" class="cmp-canvas"></canvas><figcaption class="muted small">Original</figcaption></figure><figure class="cmp"><canvas id="after" class="cmp-canvas"></canvas><figcaption class="muted small" id="after-cap">Result</figcaption></figure></div>
        </div>
        <aside class="work-side">
          <h2>Direction</h2>
          ${choice("mode", [["dark", "Dark mode", "White pages turn black, for reading at night. Dark pages stay as they are."], ["light", "White background", "Dark pages turn white, to print without wasting ink."], ["all", "Invert every page", "Flip the colours of all pages."]], "dark")}
          <label class="opt"><span>Only these pages <small>(optional)</small></span><input id="only" type="text" placeholder="e.g. 2-15" spellcheck="false"><small class="err" id="only-err" hidden></small></label>
          <p class="muted small mt-4">Printing dark lecture slides? <a href="/">Print Dark Slides</a> keeps diagrams and highlighter colours and fits up to 8 slides per sheet.</p>
          ${sideFoot("Invert PDF")}
        </aside>`,
};

// ------------------------------------------------------------------ the Notes Enhancer: five steps on one page
const line = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const toggle = (id, title, text) => `<label class="ne-toggle"><span><b>${title}</b><small>${text}</small></span><input id="${id}" type="checkbox" role="switch"><i aria-hidden="true"></i></label>`;
const enhancerApp = (t) => `<section class="ne" aria-label="Notes Enhancer">
      <div class="ne-head">
        <button class="icon-btn" id="back" type="button" aria-label="Back to all tools">${line("M19 12H5m0 0 6-6m-6 6 6 6")}</button>
        <h1 id="step-title" tabindex="-1">${esc(t.h1)}</h1>
        <button class="icon-btn" id="theme" type="button" aria-label="Switch theme">${line("M20 14.5A8.500 8.500 0 1 1 9.500 4 7 7 0 0 0 20 14.5z")}</button>
      </div>
      <ol class="ne-steps" id="stepper" aria-label="Steps"></ol>

      <div data-step="1" class="ne-panel">
        <p class="ne-lede">${esc(t.lede)}</p>
        <div class="dropzone ne-drop" id="up-zone">
          ${UP}
          <strong>${esc(t.drop)}</strong>
          <span>PDF files, up to 200 MB each. Nothing is uploaded.</span>
          <button class="btn ne-cta" id="browse" type="button">Browse</button>
          <input id="up-input" type="file" accept="${acceptAttr(t)}" multiple hidden>
        </div>
        <p id="up-status" class="ne-status" role="status" hidden></p>
        <p id="up-error" class="error ne-center" role="alert" hidden></p>
      </div>

      <div data-step="2" class="ne-panel" hidden>
        <div class="ne-row top"><div class="ne-grow"><h2>Re-order and Merge</h2><p class="muted" id="merge-sub"></p></div>
          <button class="btn btn-ghost" id="add-more" type="button">Add More PDFs</button><button class="btn btn-ghost" id="clear-all" type="button">Clear All</button>
          <input id="more-input" type="file" accept="${acceptAttr(t)}" multiple hidden></div>
        <p class="ne-chips"><span id="chip-docs"></span><span id="chip-size"></span></p>
        <ol id="file-list" class="ne-files"></ol>
        <p id="merge-error" class="error" role="alert" hidden></p>
        <div id="merge-progress" class="progress" role="status" hidden><div class="bar"><span id="merge-bar"></span></div><div class="progress-row"><span id="merge-text"></span></div></div>
        <div class="ne-foot"><button class="btn btn-ghost" type="button" data-go="1">← Back to Upload</button><button class="btn ne-cta" id="merge-next" type="button">Continue</button></div>
      </div>

      <div data-step="3" class="ne-panel" hidden>
        <div class="ne-doc"><span class="ne-pdf">${ICONS.jpgToPdf}</span><span class="ne-fname"><b id="doc-name"></b><small id="doc-meta"></small></span><button class="btn btn-ghost" id="add-blank" type="button">Add Blank Slide</button></div>
        <div class="ne-bar"><b id="sel-count" aria-live="polite"></b><span class="ne-pill" id="kept-pill"></span><span class="muted small ne-grow">Drag slides or use arrows to reorder</span>
          <button class="btn btn-ghost small" id="select-all" type="button">Select All</button><button class="btn btn-ghost small" id="select-none" type="button">Deselect All</button></div>
        <ol id="slides" class="ne-slides"></ol>
        <div class="ne-foot stick"><button class="btn btn-ghost" type="button" data-go="2">← Back</button><button class="btn ne-cta" id="preview-next" type="button">Continue</button></div>
        <dialog id="viewer" class="ne-dialog ne-viewer" aria-labelledby="viewer-title">
          <div class="ne-row"><h2 id="viewer-title" class="ne-grow"></h2><button class="icon-btn" id="viewer-prev" type="button" aria-label="Previous slide">‹</button><button class="icon-btn" id="viewer-next" type="button" aria-label="Next slide">›</button><button class="icon-btn" id="viewer-close" type="button" aria-label="Close preview">×</button></div>
          <div class="ne-big"><canvas id="viewer-canvas" width="16" height="9"></canvas><div id="viewer-marks"></div></div>
          <div class="ne-row"><p id="viewer-why" class="ne-grow muted small" aria-live="polite"></p><label class="checkline" id="viewer-keep"><input type="checkbox" id="viewer-keep-input"> Preserved</label></div>
        </dialog>
      </div>

      <div data-step="4" class="ne-panel" hidden>
        <div class="ne-row top"><p class="muted ne-grow">Every change shows on the preview.</p><button class="btn btn-ghost small" id="restore" type="button">Restore Default</button><button class="btn btn-ghost small" type="button" data-start-over>Start Over</button></div>
        <div class="ne-enhance">
          <section class="ne-live" id="live" aria-label="Live preview">
            <div class="ne-row"><h2 class="ne-label ne-grow">Live preview</h2><button class="icon-btn" id="sheet-prev" type="button" aria-label="Previous sheet">‹</button><span id="sheet-label" aria-live="polite">Sheet 1 of 1</span><button class="icon-btn" id="sheet-next" type="button" aria-label="Next sheet">›</button><button class="btn btn-ghost small" id="full" type="button">Full Screen</button></div>
            <div class="ne-stage"><div id="sheet-wrap" class="ne-sheet"><canvas id="sheet" role="img" aria-label="The current A4 sheet"></canvas><div id="mask-layer" hidden></div><span id="sheet-busy" class="ne-busy" role="status" hidden>Updating…</span></div></div>
            <div class="ne-row ne-cap"><span id="sheet-cap" class="ne-grow"></span><span id="sheet-per"></span></div>
          </section>
          <div class="ne-settings">
            <section>
              <div class="ne-row"><h2 class="ne-label">Preset</h2><button class="ne-help" id="preset-help" type="button" aria-label="What the presets do" aria-expanded="false" aria-controls="preset-tip">?</button><span class="ne-grow"></span>
                <details class="ne-adv"><summary>Advanced</summary><label class="opt"><span>Print quality</span><select id="dpi"><option value="150">150 DPI, smaller file</option><option value="200">200 DPI, recommended</option><option value="300">300 DPI, finest, slower</option></select></label></details></div>
              <p id="preset-tip" class="ne-tip" hidden>All three turn dark slides into white paper with dark ink. Color keeps the colour of every pen, Grayscale turns them into tones of grey, and Black &amp; White prints crisp pure black that saves toner.</p>
              <div class="ne-modes"><div id="modes" class="ne-cards" role="radiogroup" aria-label="Preset"></div>
                <div class="ne-ba" aria-hidden="true"><figure><canvas id="ba-before" width="16" height="9"></canvas><figcaption>Before</figcaption></figure><figure><canvas id="ba-after" width="16" height="9"></canvas><figcaption>After</figcaption></figure></div></div>
            </section>
            <section>
              <div class="ne-row"><h2 class="ne-label ne-grow" id="weight-title">Ink weight / stroke density</h2><output id="weight-label" for="weight"></output></div>
              <input id="weight" type="range" min="0" max="2" step="1" aria-labelledby="weight-title">
              <div class="ne-stops" aria-hidden="true"><span>Fine</span><span>Standard</span><span>Deep</span></div>
            </section>
            <section>${toggle("keep", "Preserve Diagrams &amp; Question Boxes", "Keep charts, formulas, and diagrams unchanged without dark inverted blocks")}</section>
            <section>${toggle("mask-on", "Remove Institute Logo or Watermark", "Select one or more regions on the page to mask cleanly with white across all pages")}
              <div id="mask-tools" class="ne-row" hidden><span id="mask-count" class="muted small ne-grow" aria-live="polite"></span><button class="btn btn-ghost small" id="mask-add" type="button">Add area</button><button class="btn btn-ghost small" id="mask-clear" type="button">Clear</button></div></section>
            <section><div class="ne-row"><h2 class="ne-label ne-grow">Paper style</h2><button class="link" id="paper-reset" type="button">Reset to Blank</button></div><div id="papers" class="ne-cards five" role="radiogroup" aria-label="Paper style"></div></section>
            <section>
              <div class="ne-row"><h2 class="ne-label ne-grow" id="layout-title">Choose slide layout on A4</h2><div class="segs" id="layout-tabs" role="tablist" aria-label="Layout controls"><button type="button" role="tab" data-v="simple">Simple Mode</button><button type="button" role="tab" data-v="advanced">Advanced Mode</button></div></div>
              <div class="ne-two"><div><span class="ne-sub">Slides per sheet</span><div id="per" class="ne-cards pills" role="radiogroup" aria-label="Slides per sheet"></div></div><div><span class="ne-sub">Orientation</span><div id="orient" class="ne-cards pills" role="radiogroup" aria-label="Orientation"></div></div></div>
              <div id="layouts" class="ne-cards three" role="radiogroup" aria-label="Layout"></div>
              <div id="advanced-layout" class="ne-two" hidden><label class="opt"><span>Margins <output id="margin-val"></output></span><input id="margin" type="range" min="0" max="25" step="1"></label><label class="opt"><span>Gap between slides <output id="gap-val"></output></span><input id="gap" type="range" min="0" max="20" step="1"></label></div>
            </section>
            <section><h2 class="ne-label">Separation of slides</h2><div id="seps" class="ne-cards four" role="radiogroup" aria-label="Separation of slides"></div></section>
            <section>${toggle("slide-nums", "Slide Number", "On slides (#1)")}${toggle("page-nums", "Page Number", "1, 2, 3… on sheet")}</section>
          </div>
        </div>
        <button id="scroll-hint" class="ne-hint" type="button">Scroll to proceed ${line("m6 9 6 6 6-6")}</button>
        <div class="ne-foot" id="enhance-foot"><button class="btn btn-ghost" type="button" data-go="3">Back</button><button class="btn ne-cta" id="enhance-next" type="button">Proceed to Download →</button></div>
      </div>

      <div data-step="5" class="ne-panel ne-finish" hidden>
        <div class="ne-doc"><span class="ne-pdf">${ICONS.jpgToPdf}</span><span class="ne-fname"><b id="fin-name"></b><small id="fin-meta"></small></span><button class="btn btn-ghost small" type="button" data-start-over>Start Over</button></div>
        <div class="ne-make">${tile(t)}<h2>Generate Enhanced PDF</h2><p id="fin-text"></p>
          <button class="btn ne-cta big" id="make" type="button">Download Enhanced PDF</button>
          <div id="make-progress" class="progress" hidden><div class="bar"><span id="make-bar"></span></div><div class="progress-row"><span id="make-text" role="status"></span><button class="link" id="make-cancel" type="button">Cancel</button></div></div>
          <p id="make-result" class="result" role="status" hidden></p></div>
        <div class="ne-foot"><button class="btn btn-ghost" type="button" data-go="4">← Back to Enhance</button><button class="btn btn-ghost" id="make-2" type="button">Download Enhanced PDF</button></div>
      </div>
    </section>`;

function toolPage(t) {
  const enhancer = t.slug === "notes-enhancer";
  const url = `${ORIGIN}/${t.slug}/`;
  const schema = { "@context": "https://schema.org", "@graph": [
    { "@type": "WebApplication", "@id": `${url}#app`, name: `${t.name} by HipedUp`, url, description: t.description, applicationCategory: "UtilitiesApplication", operatingSystem: "Any (runs in a web browser)", browserRequirements: "Requires JavaScript and a modern web browser", isAccessibleForFree: true, offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, publisher: { "@id": `${ORIGIN}/#organization` } },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "HipedUp", item: `${ORIGIN}/` }, { "@type": "ListItem", position: 2, name: "Tools", item: `${ORIGIN}/tools/` }, { "@type": "ListItem", position: 3, name: t.name, item: url }] },
    { "@type": "FAQPage", mainEntity: t.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
  ] };
  const app = () => `<section class="tool-app">
      ${intake(t)}
      <div id="work" class="work" hidden>
        ${WORK[t.slug](t)}
      </div>
    </section>`;
  const related = t.related.map(toolBySlug).filter(Boolean);
  return `${head({ title: t.title, description: t.description, url, schema })}${enhancer ? '\n  <link rel="stylesheet" href="/css/enhance.css">\n  <script src="/js/theme.js"></script>' : ""}
  <script type="module" src="/js/tools/${t.slug}.js"></script>
</head>
<body data-tool="${t.slug}">
  ${header("tools")}
  <main class="tool-main">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">HipedUp</a> / <a href="/tools/">Tools</a> / ${esc(t.name)}</nav>
    ${enhancer ? enhancerApp(t) : `<section class="tool-hero">${tile(t)}<h1>${esc(t.h1)}</h1><p>${esc(t.lede)}</p></section>
    ${app()}`}
    <div class="tool-info">
      <h2 class="section-title">How to use ${esc(t.name)}</h2>
      <ol class="steps">
        ${t.steps.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join("\n        ")}
      </ol>
      <h2 class="section-title">Questions</h2>
      <div class="faq">
        ${t.faq.map(([q, a]) => `<details><summary><h3>${esc(q)}</h3></summary><p>${esc(a)}</p></details>`).join("\n        ")}
      </div>
      <h2 class="section-title">More free tools</h2>
      <div class="related">${grid(related)}</div>
    </div>
  </main>
  ${footer()}
  ${ANALYTICS}
</body>
</html>
`;
}

function hubPage() {
  const url = `${ORIGIN}/tools/`;
  const schema = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": `${url}#page`, name: "Free PDF tools for students", url, description: "Merge, split, compress, convert, number, organize, crop and invert PDFs. Free, private, in your browser.", isPartOf: { "@id": `${ORIGIN}/#website` } },
    { "@type": "ItemList", itemListElement: TOOLS.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, url: `${ORIGIN}${toolHref(t)}` })) },
  ] };
  const SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
  return `${head({ title: "Free PDF Tools: Merge, Split, Compress, Convert | HipedUp", description: "Every PDF tool a student needs: merge, split, compress, PDF to JPG, JPG to PDF, page numbers, organize, crop and invert. Free and private.", url, schema })}
  <script type="module" src="/js/tools/hub.js"></script>
</head>
<body>
  ${header("tools")}
  <main class="hub">
    <div class="hub-head">
      <h1>Every PDF tool you need.<br><span class="accent">Nothing uploaded.</span></h1>
      <p>Free tools for lecture notes and study PDFs. They all run in your browser, so your files never leave your device and there's no sign-up or limit.</p>
    </div>
    <div class="hub-bar">
      <div class="filter-chips" id="chips" role="group" aria-label="Filter tools">${CATEGORIES.map((c, i) => `<button type="button" data-cat="${c.id}" aria-pressed="${i === 0}">${c.label}</button>`).join("")}</div>
      <label class="tool-search">${SEARCH}<input id="q" type="search" placeholder="Search tools" aria-label="Search tools"><kbd>/</kbd></label>
    </div>
    ${grid(TOOLS, "grid")}
    <p class="hub-empty" id="empty" hidden>No tool matches that search.</p>
  </main>
  ${footer()}
  ${ANALYTICS}
</body>
</html>
`;
}

// ------------------------------------------------------------------ homepage structured data
// FAQPage and HowTo are built from the questions and the 3-step guide as they read on the page, so the
// markup never says something the page does not. The Organization, WebSite and WebApplication nodes stay.
const plain = (html) => html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
function homeSchema(src) {
  const faqHtml = src.match(/<div class="faq">([\s\S]*?)\n\s*<\/div>/)?.[1];
  const stepsHtml = src.match(/How to print dark lecture slides<\/h2>\s*<ol class="steps">([\s\S]*?)<\/ol>/)?.[1];
  const ldMatch = src.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  if (!faqHtml || !stepsHtml || !ldMatch) throw new Error("index.html: FAQ, steps or JSON-LD not found");
  const faq = [...faqHtml.matchAll(/<summary><h3>([\s\S]*?)<\/h3><\/summary><p>([\s\S]*?)<\/p>/g)].map(([, q, a]) => [plain(q), plain(a)]);
  const steps = [...stepsHtml.matchAll(/<li><h3>([\s\S]*?)<\/h3><p>([\s\S]*?)<\/p><\/li>/g)].map(([, n, t]) => [plain(n), plain(t)]);
  if (faq.length !== 7 || steps.length !== 3) throw new Error(`index.html: expected 7 questions and 3 steps, found ${faq.length} and ${steps.length}`);
  const ld = JSON.parse(ldMatch[1]);
  ld["@graph"] = ld["@graph"].filter((n) => n["@type"] !== "FAQPage" && n["@type"] !== "HowTo");
  ld["@graph"].push(
    { "@type": "FAQPage", "@id": `${ORIGIN}/#faq`, mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    { "@type": "HowTo", "@id": `${ORIGIN}/#howto`, name: "How to print dark lecture slides", description: "Turn dark lecture slide PDFs into white, ink-saving, print-ready pages in your browser.", tool: { "@type": "HowToTool", name: "HipedUp (free, in the browser)" }, step: steps.map(([name, text], i) => ({ "@type": "HowToStep", position: i + 1, name, text })) },
  );
  const json = JSON.stringify(ld).replace(/</g, "\\u003c"); // a "<" in the text can never close the script tag
  return src.replace(ldMatch[0], () => `<script type="application/ld+json">${json}</script>`);
}

// ------------------------------------------------------------------ write
let written = 0;
const put = (rel, text) => { const f = path.join(SITE, rel); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, text); written++; };
for (const t of TOOLS) if (t.slug) put(`${t.slug}/index.html`, toolPage(t));
put("tools/index.html", hubPage());

// homepage: nav, tools stylesheet, tool grid and footer (between markers, so this can be re-run)
let h = home;
const between = (src, name, content) => {
  const re = new RegExp(`<!-- ${name}:start -->[\\s\\S]*?<!-- ${name}:end -->`);
  if (!re.test(src)) throw new Error(`marker ${name} missing in index.html`);
  return src.replace(re, `<!-- ${name}:start -->${content}<!-- ${name}:end -->`);
};
if (!h.includes("<!-- nav:start -->")) h = h.replace(/(<a class="brand"[\s\S]*?<\/a>)/, "$1\n    <!-- nav:start --><!-- nav:end -->");
if (!h.includes("css/tools.css")) h = h.replace('<link rel="stylesheet" href="css/app.css">', '<link rel="stylesheet" href="css/app.css">\n  <link rel="stylesheet" href="css/tools.css">');
if (!h.includes("<!-- grid:start -->")) h = h.replace('<h2 class="section-title">What HipedUp does</h2>', '<!-- grid:start --><!-- grid:end -->\n      <h2 class="section-title">What HipedUp does</h2>');
if (!h.includes("<!-- footer:start -->")) h = h.replace("  <!-- Cloudflare Web Analytics -->", "  <!-- footer:start --><!-- footer:end -->\n  <!-- Cloudflare Web Analytics -->");
h = between(h, "nav", nav("home"));
h = between(h, "grid", `\n      <h2 class="section-title">More free tools for your study PDFs</h2>\n      ${grid(TOOLS.filter((t) => t.slug))}\n      `);
h = between(h, "footer", footer());
h = homeSchema(h);
put("index.html", h);

put("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${["/", "/tools/", ...TOOLS.filter((t) => t.slug).map(toolHref)].map((u) => `  <url>\n    <loc>${ORIGIN}${u}</loc>\n    <lastmod>${TODAY}</lastmod>\n  </url>`).join("\n")}
</urlset>
`);

put("llms.txt", `# HipedUp

> HipedUp (also typed Hyped Up or Hiped Up) is a set of free browser tools for students' PDFs. The flagship turns dark lecture slide PDFs into clean, white, ink-saving, print-ready pages with up to 8 slides on a sheet. Every tool processes files in the browser; nothing is uploaded.

## Tools

${TOOLS.map((t) => `- [${t.name}](${ORIGIN}${toolHref(t)}): ${t.short}.`).join("\n")}
- [All tools](${ORIGIN}/tools/): every tool on one page.
`);
console.log(`wrote ${written} files`);

// version every script and stylesheet URL so browsers never mix a new page with old cached code
await import("./stamp-assets.mjs");

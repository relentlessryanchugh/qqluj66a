Static site, no build step. Serve the `site/` folder over http:

```sh
python -m http.server 5180 --directory site
```

Third-party code in `site/vendor/`:

- pdf.js © Mozilla and contributors, Apache License 2.0 (`site/vendor/pdfjs/LICENSE`)
- pdf-lib © Andrew Dillon, MIT License (`site/vendor/pdf-lib.LICENSE.md`)

## Tool pages

The tool pages (`site/<tool>/index.html`), the `/tools/` hub, the homepage tool grid, `sitemap.xml` and `llms.txt`
are generated from `site/js/tools/registry.js`. After changing a tool's text or adding a tool, run:

```sh
node scripts/build-tools.mjs
```

Each tool's code is in `site/js/tools/<tool>.js`; shared helpers are in `kit.js` (PDF tools) and `ui.js` (DOM only).

Script and stylesheet URLs carry `?v=<hash>` so browsers never run old cached code with a new page.
`build-tools.mjs` stamps them; after editing only `site/js` or `site/css`, run `node scripts/stamp-assets.mjs`.

## Notes Enhancer

`/notes-enhancer/` is a five-step page: Upload, Re-order, Preview, Enhance, Download. Its markup is `enhancerApp` in
`scripts/build-tools.mjs`, its styles `site/css/enhance.css`, and its entry `site/js/tools/notes-enhancer.js`.

- `site/js/enhance/store.js`: the one store (files, pages, selection, preserve data, settings)
- `files.js`, `preview.js`, `enhance.js`, `finish.js`: the steps
- `image.js` (filters), `sheets.js` (A4 geometry): pure, no DOM; `worker.js` runs the filters and the detector
- `draw.js`: composes a sheet once, for the live preview (canvas) and for the PDF (vector paper, slide images)
- `site/js/lib/preserve/`: finds photos, diagrams, tables and boxes to keep. Pure. Every threshold is in `config.js`;
  raise `DETECTOR_VERSION` there when results change, because they are cached for the session

Unit tests (Node 20 or newer, nothing to install):

```sh
npm test
```

## Offline and installing

`site/manifest.webmanifest` makes the site installable (icons in `site/icons/`, drawn from `site/favicon.svg`).
`site/sw.js` is the service worker: on install it caches every page, script, stylesheet, font, icon and the PDF
engines, then the rest of `/vendor`, so every tool works offline after one visit. Pages are network-first;
everything else comes from the cache. The file lists and the cache version at the top of `sw.js` are written by
`scripts/build-sw.mjs`, which `stamp-assets.mjs` (and so `build-tools.mjs`) runs: rebuild after any change.

On Android, an installed HipedUp appears in the Share menu for PDFs and images. The worker keeps the shared files
in a local cache (nothing is uploaded) and opens `/?shared=<n>`; `js/pwa.js` hands them to the app.

`js/analytics.js` has `track(name, props)`, which does nothing yet. It drops anything that is not a number,
boolean or short label, so file names can't leak through it.

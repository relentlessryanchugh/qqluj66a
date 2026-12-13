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

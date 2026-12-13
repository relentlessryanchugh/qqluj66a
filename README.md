Static site, no build step. Serve the `site/` folder over http:

```sh
python -m http.server 5180 --directory site
```

Third-party code in `site/vendor/`:

- pdf.js © Mozilla and contributors, Apache License 2.0 (`site/vendor/pdfjs/LICENSE`)
- pdf-lib © Andrew Dillon, MIT License (`site/vendor/pdf-lib.LICENSE.md`)

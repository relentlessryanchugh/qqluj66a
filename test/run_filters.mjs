// node test/run_filters.mjs <job.json> : runs site/js/filters.js on raw RGBA files listed in the job.
import fs from "node:fs";
import path from "node:path";
import { processPage } from "../site/js/filters.js";
const jobPath = process.argv[2];
const job = JSON.parse(fs.readFileSync(jobPath, "utf8"));
const dir = path.dirname(jobPath);
for (const c of job.cases) {
  const raw = fs.readFileSync(path.join(dir, c.input));
  const px = new Uint8ClampedArray(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const t0 = performance.now();
  processPage(px, c.width, c.height, c.message);
  c.ms = performance.now() - t0;
  fs.writeFileSync(path.join(dir, c.output), px);
}
fs.writeFileSync(path.join(dir, "js_results.json"), JSON.stringify(job.cases.map((c) => ({ output: c.output, ms: c.ms }))));

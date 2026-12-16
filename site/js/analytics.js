// The one place product events go. It does nothing for now: no vendor, no network request, no storage.
// Callers pass only counts and short labels: never file names, file contents or anything typed by the user.
// To wire up an analytics tool later, send { name, props } from here and nowhere else.

const ALLOWED = /^[a-z][a-z_]{1,39}$/;

/**
 * Record a product event, such as track("export_done", { sheets: 5, seconds: 3.2 }).
 * Props may hold numbers, booleans and short fixed labels; anything else is dropped here, so a file name
 * can never leave through this function by mistake.
 */
export function track(name, props = {}) {
  if (!ALLOWED.test(name)) return;
  const clean = {};
  for (const [k, v] of Object.entries(props || {})) {
    if (!ALLOWED.test(k)) continue;
    if (typeof v === "number" && Number.isFinite(v)) clean[k] = Math.round(v * 100) / 100;
    else if (typeof v === "boolean") clean[k] = v;
    else if (typeof v === "string" && /^[a-z0-9_-]{1,24}$/.test(v)) clean[k] = v; // labels like "raster", not free text
  }
  void clean; // no vendor yet: nothing is sent or stored
}

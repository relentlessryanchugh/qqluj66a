// The start page can be used before its scripts have arrived on a slow connection: a file chosen or dropped then, or a
// press on the sample button, is kept and carried out once they have. If one of them does not arrive, the page loads
// itself again, once. A plain script in <head>, so it is there first.
(() => {
  const root = document.documentElement, input = () => document.getElementById("file-input");
  let ready = false, sample = false, failed = false;
  const RETRY = "early.retry"; // "1", or "sample" when the button had been pressed; there only while it is tried again
  const keep = (v) => { try { v ? sessionStorage.setItem(RETRY, v) : sessionStorage.removeItem(RETRY); return true; } catch { return false; } };
  const retried = (() => { try { return sessionStorage.getItem(RETRY); } catch { return null; } })();
  if (retried === "sample") sample = true;
  const waiting = () => root.classList.add("waiting");
  const hasFiles = (e) => !ready && [...(e.dataTransfer?.types || [])].includes("Files");
  addEventListener("click", (e) => { if (!ready && e.target.closest?.("#sample")) { sample = true; waiting(); } });
  addEventListener("change", (e) => { if (!ready && e.target.id === "file-input") { sample = false; waiting(); } });
  addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); // or the browser leaves the page to show the file
    if (!input() || !e.dataTransfer.files.length) return;
    input().files = e.dataTransfer.files;
    sample = false;
    waiting();
  });
  addEventListener("error", (e) => {
    if (!(e.target instanceof HTMLScriptElement) || !e.target.src.startsWith(location.origin)) return;
    failed = true;
  }, true);
  // module scripts have run by now
  addEventListener("DOMContentLoaded", () => {
    ready = true;
    root.classList.remove("waiting");
    if (failed) {
      if (!retried && !input()?.files.length && keep(sample ? "sample" : "1")) { location.reload(); return; }
      keep(null);
      const p = document.getElementById("load-error");
      if (p) { p.textContent = "This page did not load fully. Check your connection and reload it."; p.hidden = false; }
      return;
    }
    keep(null);
    if (input()?.files.length) input().dispatchEvent(new Event("change", { bubbles: true }));
    else if (sample) document.getElementById("sample").click();
  });
})();

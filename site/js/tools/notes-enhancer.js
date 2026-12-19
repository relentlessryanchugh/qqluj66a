// The Notes Enhancer: Upload, Re-order, Preview, Enhance, Download. This file is the shell around the steps.
import { $, $$, closeSource, el } from "./kit.js?v=967dddf384";
import { initEnhance } from "../enhance/enhance.js?v=967dddf384";
import { initFiles } from "../enhance/files.js?v=967dddf384";
import { initFinish } from "../enhance/finish.js?v=967dddf384";
import { initPreview } from "../enhance/preview.js?v=967dddf384";
import { stopDetecting } from "../enhance/detector.js?v=967dddf384";
import { reset, set, state, subscribe } from "../enhance/store.js?v=967dddf384";
import { confirmDialog, ICON } from "../enhance/ui.js?v=967dddf384";

const STEPS = [["Upload", "Upload"], ["Re-order", "Re-order & Merge"], ["Preview", "Preview & Edit Pages"], ["Enhance", "Enhance Document"], ["Download", "Download Enhanced PDF"]];
const panels = $$("[data-step]");

/** Open a step. Going forward needs the steps before it; going back never loses anything. */
function go(n, { history: record = true } = {}) {
  if (n > 1 && !state.files.length) n = 1;
  if (n === state.step) return;
  const from = state.step;
  if (from === 4) enhance.leave();
  if (from === 5) finish.leave();
  if (n < 3) stopDetecting();
  set({ step: n, reached: n === 1 && !state.files.length ? 1 : Math.max(n, state.reached) });
  if (record) history.pushState({ step: n }, "");
  if (n >= 3 && n < 5) preview.enter();
  if (n === 4) enhance.enter();
  scrollTo(0, 0);
  $("#step-title").focus({ preventScroll: true });
}

const renderFiles = initFiles({ go });
const preview = initPreview({ go });
const enhance = initEnhance({ go });
const finish = initFinish();

function shell() {
  const { step } = state;
  for (const p of panels) p.hidden = Number(p.dataset.step) !== step;
  document.body.classList.toggle("working", step > 1);
  $("#step-title").textContent = STEPS[step - 1][1];
  $("#back").setAttribute("aria-label", step === 1 ? "Back to all tools" : `Back to ${STEPS[step - 2][0]}`);
  // a step stays open to jump to as long as what it depends on is unchanged: editing the file list closes the later ones
  $("#stepper").replaceChildren(...STEPS.map(([name], i) => {
    const n = i + 1, done = n < step, open = done && state.files.length > 0;
    const inner = [el("span", { class: "dot", trustedHtml: done ? ICON.check : null }, done ? null : n), el("span", { class: "name" }, name)];
    return el("li", { class: done ? "done" : n === step ? "now" : "" },
      open ? el("button", { type: "button", "aria-label": `${name}, done. Go back to this step`, onclick: () => go(n) }, ...inner) : el("span", { "aria-current": n === step ? "step" : null }, ...inner));
  }));
}

subscribe((keys) => {
  if (keys.has("step") || keys.has("files")) shell();
  if (state.step === 2 && (keys.has("files") || keys.has("step"))) renderFiles();
  if (state.step === 3) preview.render();
  if (state.step === 4) enhance.render(keys);
  if (state.step === 5 && (keys.has("step") || keys.has("pages"))) finish.render();
});
// a change to the settings or the pages makes the finished PDF out of date
subscribe((keys) => { if (keys.has("settings") && state.output) set({ output: null }); });

$("#back").addEventListener("click", () => { if (state.step === 1) location.href = "/tools/"; else go(state.step - 1); });
for (const b of $$("[data-go]")) b.addEventListener("click", () => go(Number(b.dataset.go)));
for (const b of $$("[data-start-over]")) b.addEventListener("click", async () => {
  if (!(await confirmDialog({ title: "Start over?", text: "This clears your files, page order, selection and covered areas. Nothing is deleted from your computer.", yes: "Start over" }))) return;
  const files = state.files;
  stopDetecting();
  enhance.leave(); enhance.clear(); finish.leave();
  reset();
  for (const f of files) closeSource(f.src);
  history.replaceState({ step: 1 }, "");
  scrollTo(0, 0);
});

history.replaceState({ step: 1 }, "");
addEventListener("popstate", (e) => go(Math.min(e.state?.step || 1, state.reached), { history: false }));
addEventListener("beforeunload", (e) => { if (finish.busy) e.preventDefault(); });

// ------------------------------------------------------------------ theme
const system = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => (document.documentElement.dataset.theme || (system.matches ? "dark" : "light")) === "dark";
const paintTheme = () => { const b = $("#theme"), dark = isDark(); b.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme"); b.title = b.getAttribute("aria-label"); b.classList.toggle("dark", dark); };
$("#theme").addEventListener("click", () => {
  const to = isDark() ? "light" : "dark";
  document.documentElement.dataset.theme = to;
  try { localStorage.setItem("theme", to); } catch {}
  paintTheme();
});
system.addEventListener("change", paintTheme);
paintTheme();
shell();

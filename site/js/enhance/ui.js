// Small interface pieces the steps share: icons, dialogs, lazy thumbnails.
import { renderPage } from "../engine.js?v=2e24e37401";
import { el } from "../tools/ui.js?v=2e24e37401";

const svg = (body, box = 24) => `<svg viewBox="0 0 ${box} ${box}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const ICON = {
  pdf: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>'),
  grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>',
  left: svg('<path d="m15 5-7 7 7 7"/>'), right: svg('<path d="m9 5 7 7-7 7"/>'),
  up: svg('<path d="m5 15 7-7 7 7"/>'), down: svg('<path d="m5 9 7 7 7-7"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'), close: svg('<path d="m6 6 12 12M18 6 6 18"/>'),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  spark: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2c.7 5.6 3.4 9.3 10 10-6.600.7-9.300 4.400-10 10-.7-5.600-3.400-9.300-10-10 6.600-.7 9.300-4.400 10-10z"/></svg>',
};

/** An icon-only button with its label. */
export const iconButton = (icon, label, onclick, cls = "icon-btn") => el("button", { type: "button", class: cls, "aria-label": label, title: label, onclick, trustedHtml: ICON[icon] });

/** Ask before something that can't be undone. Resolves true for yes. */
export function confirmDialog({ title, text, yes }) {
  return new Promise((resolve) => {
    const answer = (v) => { box.close(); box.remove(); resolve(v); };
    const box = el("dialog", { class: "ne-dialog", "aria-labelledby": "ne-ask" },
      el("h2", { id: "ne-ask" }, title), el("p", {}, text),
      el("div", { class: "ne-row end" },
        el("button", { type: "button", class: "btn btn-ghost", onclick: () => answer(false) }, "Cancel"),
        el("button", { type: "button", class: "btn ne-danger", onclick: () => answer(true) }, yes)));
    box.addEventListener("cancel", (e) => { e.preventDefault(); answer(false); });
    document.body.append(box);
    box.showModal();
  });
}

/** Draws page thumbnails as they come near the screen, one at a time; the wrapper shows a skeleton until then. */
export class LazyThumbs {
  constructor(width) {
    this.width = width;
    this.turn = Promise.resolve();
    this.jobs = new WeakMap();
    this.io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { this.io.unobserve(e.target); this.#draw(e.target); }
    }, { rootMargin: "400px" });
  }
  watch(canvas, page) { this.jobs.set(canvas, page); this.io.observe(canvas); }
  #draw(canvas) {
    const page = this.jobs.get(canvas);
    this.turn = this.turn.then(async () => {
      if (canvas.isConnected) await renderPage(page.file.src, page.index, { width: this.width, canvas });
      else this.io.observe(canvas);
    }).catch((err) => {
      if (err?.name === "RenderingCancelledException") return; // its file was removed meanwhile
      console.error(`Thumbnail of page ${page.index + 1} failed`, err); canvas.parentElement?.classList.add("failed");
    }).then(() => canvas.parentElement?.classList.remove("skeleton"));
  }
}
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Pages to write on, added after a slide: they take a slide's place on the sheet, at the size of the slide they follow.
// A note page prints in the sheet's note style (blank, ruled lines or a dot grid) and is not counted as a slide. A blank
// slide is an empty place: the sheet's own paper shows, with the border and number every slide gets. Pages are only
// kept for this session, like zones; the export draws them as vectors (engine.js).
import { chosenPreset, notePageDecor, placeOnSheet, resolveLayout, slotDecor } from "./layout.js?v=7ba52ac73e";
import { paperShapes } from "./sheet-styles.js?v=7ba52ac73e";

/** " + 1 note page + 2 blank slides", or nothing. */
export function addedText(pages) {
  const part = (list, what) => (list.length ? ` + ${list.length} ${what}${list.length === 1 ? "" : "s"}` : "");
  return part(pages.filter((p) => p.blank && !p.empty), "note page") + part(pages.filter((p) => p.empty), "blank slide");
}

/** What is on an added page: the paper where it shows through, and its frame and lines, measured from the page's corner. */
export function blankShapes(page, s) {
  const g = resolveLayout(s), pl = placeOnSheet(0, page.size[0], page.size[1], g), at = { ...pl, x: 0, y: 0 };
  const paper = page.empty || g.fill === "blank" ? paperShapes(g.paperStyle, ...g.sheet).map((d) => ({ ...d, x1: d.x1 - pl.x, x2: d.x2 - pl.x, y1: d.y1 - pl.y, y2: d.y2 - pl.y })) : [];
  return { W: pl.width, H: pl.height, shapes: [...paper, ...(page.empty ? slotDecor(at, g) : notePageDecor(at, g))] };
}

/** Draw the page onto a canvas as it will print, at the scale of the current layout, with hairlines a little heavier. */
function drawBlank(ctx, w, page, s) {
  const { W, H, shapes } = blankShapes(page, s), k = w / W, h = H * k;
  ctx.save();
  for (const d of shapes) {
    const v = Math.round(d.g * 255);
    ctx.strokeStyle = `rgb(${v} ${v} ${v})`;
    ctx.setLineDash(d.dash ? d.dash.map((x) => x * k) : []);
    ctx.beginPath();
    if (d.t === "rect") {
      ctx.lineWidth = Math.max(1, d.lw * k * 1.5);
      const i = ctx.lineWidth / 2;
      ctx.roundRect(i, i, w - 2 * i, h - 2 * i, (d.r || 0) * k);
      ctx.stroke();
    } else if (d.t === "line") {
      ctx.lineWidth = Math.max(1, d.w * k * (d.cap ? 1.4 : 1));
      ctx.lineCap = d.cap || "butt";
      ctx.moveTo(d.x1 * k, (H - d.y1) * k);
      ctx.lineTo(d.x2 * k, (H - d.y2) * k);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** app: { settings() }. */
export function blankPages(app) {
  let seq = 1, drawn = "";
  return {
    /** A new note page, or blank slide, of this size. */
    make(size, empty) {
      const id = `n${seq++}`;
      const page = { source: { id, kind: "blank", name: empty ? "Blank slide" : "Note page", pageCount: 1, pageSizes: [size] }, index: 0, size, include: true, key: `${id}:0`, blank: true, empty };
      page.source.draw = (ctx, w) => drawBlank(ctx, w, page, app.settings());
      return page;
    },
    /** True once after anything the drawings depend on has changed: thumbnails and preview have to be drawn again. */
    stale() {
      const s = app.settings(), key = [s.notesFillStyle, chosenPreset(s).id, s.rows, s.cols, s.paper, s.margin, s.gap, s.separator, s.orientation, s.paperStyle, s.booklet].join("|");
      const changed = key !== drawn;
      drawn = key;
      return changed;
    },
  };
}

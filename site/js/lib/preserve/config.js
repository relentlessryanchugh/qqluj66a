// Every threshold of the preserve detector, in one place. Colours are 0-255, luminance and saturation 0-1. Lengths
// are shares of the page's shorter side and areas shares of the page unless a comment says px, which then means
// pixels of the small copy the page is analysed at.
export const ANALYSIS_WIDTH = 400;
/** Part of the result cache key: raise it whenever a change here or in detect.js changes results. */
export const DETECTOR_VERSION = 4;

export const PRESERVE_CONFIG = Object.freeze({
  // background
  darkLuminance: 0.35,    // a background darker than this makes the page a dark page
  edgeBand: 0.04,         // the border band whose pixels count extra in the background vote...
  edgeWeight: 3,          // ...this many times
  cell: 8,                // px, side of a grid cell
  flatSpread: 8,          // a cell whose pixels stay this close to their median is flat
  bgTolerance: 30,        // a flat cell this close to the page's background colour is background
  driftTolerance: 9,      // and so is a flat neighbour that differs by at most this (gradients, vignettes)
  inkMin: 13, inkMax: 24, // a pixel is ink when it differs this much from the background (more on a noisy page)

  // visual cells (photos, illustrations, filled boxes)
  bodyRadius: 2,          // px: a pixel is "solid" when everything this far around it is ink; letters vanish
  minBody: 0.3,           // share of solid pixels from which a cell is looked at
  weights: Object.freeze({ saturation: 0.25, variance: 0.3, smoothness: 0.3, directions: 0.15 }), // of the cell score
  fullSaturation: 0.5, fullVariance: 32, fullSmooth: 0.5, // values that earn a full mark
  visualScore: 0.42,      // a cell scoring this is visual; a solid cell below it can only extend a region
  minVisualCells: 4,      // visual cells a region needs...
  minVisualShare: 0.22,   // ...and their share of its solid cells (a bold flat heading has almost none)
  bodyCore: 5,            // px: a picture on a dark page has bodies more than twice this thick...
  minCore: 0.045,         // ...in this share of its box; big lettering and close lines of text have none
  cardCore: 0.2,          // a flat fill needs this much: bright block letters have less
  cardTint: 100,          // 0-255: how coloured the paper of a pasted card can be
  darkPanel: 0.15,        // a flat fill darker than this on a dark page is part of the slide's design
  coverArt: 0.6,          // on a dark page, an illustration this large is the cover slide itself
  photoFill: 0.8,         // a region filling this much of its own box is a photo, a looser one an illustration

  // cards: pasted pages, question boxes and tables with their own flat fill
  cardFill: 0.45,         // share of the card that has its fill colour
  cardSolid: 0.86,        // share of its bounding box the card covers
  cardContrast: 30,       // how far the fill is from the page background
  cardLuminance: 0.55,    // on a dark page, a pasted light card: pixels brighter than this...
  cardLight: 0.4,         // ...fill this share of each of its cells
  cardCover: 0.62,        // and such cells this share of its box (a white coat in a drawing covers less)
  cardPaper: 0.22,        // share of the card that is its paper colour
  minCard: 0.17,

  // lines: frames, tables and drawings
  minHole: 0.06,          // narrowest area a drawing must enclose
  minHoleArea: 0.003,
  rectangular: 0.9,       // how much of its bounding box an enclosed area covers to be a rectangle (an ellipse: 0.79)
  tableCells: 4,          // enclosed rectangles that make a table
  minRule: 0.3,           // shortest rule (share of the width) for tables without side borders
  ruleAlign: 0.02,        // such rules must start and end at the same place
  ruleClutter: 0.5,       // ink allowed just above and below a rule
  ruleInk: 0.96,          // share of a rule that is ink; a line of small text has gaps between its letters
  tableRules: 3,
  notebookRules: 12,      // more page-wide rules than this are notebook paper, not a table

  // regions
  minSide: 0.095,
  minArea: 0.019,
  minBox: 0.11,           // a lined box lower than this is a framed word
  pad: 0.012,
  wholePage: 0.82,        // a region this large is the slide itself: its own box is the page
  minPaper: 0.3,          // less background than this on the page: all of it is a picture
  mergeOverlap: 0.3,      // regions sharing this much of the smaller one become one

  // PDF structure
  flattenedImage: 0.85,   // one image covering this much of the page and next to no text: an exported slide
  flattenedText: 40,      // characters such a page may still have
  minImage: 0.01,         // smallest embedded image that counts as a picture
  minPaths: 25,           // vector paths that touch, from which they are a drawing...
  pathGap: 0.004,         // ...touching meaning this close
});

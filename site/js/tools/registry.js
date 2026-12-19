// Every HipedUp tool: one entry feeds the tool page, the /tools/ hub, the homepage grid and the sitemap.
// Plain data only (no browser APIs), so the page generator can import it in Node too.

const ic = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const DOC = '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>';

export const ICONS = {
  print: ic('<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>'),
  merge: ic('<path d="M9 3h6l4 4v8a2 2 0 0 1-2 2"/><path d="M15 3v4h4"/><rect x="4" y="7" width="11" height="14" rx="2"/><path d="M7.5 14h4M9.5 12v4"/>'),
  split: ic('<circle cx="6" cy="6" r="2.6"/><circle cx="6" cy="18" r="2.6"/><path d="M8.2 7.6 20 17M8.2 16.4 20 7"/>'),
  compress: ic('<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>'),
  pdfToJpg: ic('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m21 15-5-5-9 10"/>'),
  jpgToPdf: ic(DOC + '<path d="m8 17 2.5-2.5 2 2 3-3"/>'),
  pageNumbers: ic(DOC + '<path d="M9.5 12h5M9.5 15.5h5M11.2 10.5l-.7 6.5M13.6 10.5l-.7 6.5"/>'),
  organize: ic('<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><path d="M17.25 14v7M14 17.5l3.25 3.5 3.25-3.5"/>'),
  crop: ic('<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>'),
  enhance: ic('<path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.500c.3 2.300 1.200 3.200 3.500 3.500-2.300.3-3.200 1.200-3.500 3.500-.3-2.300-1.200-3.200-3.500-3.500 2.300-.3 3.200-1.200 3.500-3.500z"/><path d="M9 12h5M9 16h6"/>'),
  invert: ic('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>'),
};

export const CATEGORIES = [
  { id: "all", label: "All" },
  { id: "pdf", label: "PDF tools" },
  { id: "image", label: "Images" },
];

const PRIVATE = "Files are processed in your browser and never uploaded.";

export const TOOLS = [
  {
    slug: "", path: "/", name: "Print Dark Slides", icon: "print", category: "pdf", badge: "Flagship",
    short: "Dark lecture slides to white, ink-saving pages, up to 8 per sheet",
  },
  {
    slug: "notes-enhancer", name: "Notes Enhancer", icon: "enhance", category: "pdf", badge: "New",
    short: "Lecture slides to clean A4 notes in five guided steps, with diagrams kept",
    title: "Notes Enhancer: Lecture Slides to Printable A4 Notes | HipedUp",
    description: "Turn lecture slide PDFs into clean, printable A4 notes in five steps. Dark backgrounds go white; photos, diagrams and tables are kept. Free and private.",
    h1: "Notes Enhancer", lede: "Turn lecture slides into clean A4 notes: dark backgrounds go white, and photos, diagrams, tables and boxed questions keep their own look.",
    accept: "pdf", multiple: true, drop: "Drag and drop your PDFs here",
    steps: [["Upload and put in order", "Add one or more PDFs, drag them into order and pick the slides you want. Add blank slides where you need room to write."], ["Check what is preserved", "Every slide is searched for photos, diagrams, tables and boxes. A green mark shows what keeps its own look, and you can turn it on or off."], ["Choose the look and download", "Pick color, grayscale or black and white, the stroke weight, paper style and layout with a live A4 preview, then download the finished PDF."]],
    faq: [["How does it know what to preserve?", "It looks at the images and drawings inside the PDF and at the pixels of every slide. Areas with shading, many colours, enclosed shapes or grid lines are kept; plain writing on a flat background is converted to dark ink on white."], ["What happens to a diagram drawn on a dark slide?", "Filled pictures keep their own pixels without the dark block around them. Drawings made only of thin pale lines are redrawn in dark ink, because pale lines would vanish on white paper."], ["Can I remove an institute logo?", "You can cover it: turn on Remove Institute Logo or Watermark, drag over the logo on the preview, and that area prints white on every page. Use it on notes you are allowed to change."], ["Are my files uploaded?", `No. ${PRIVATE}`]],
    related: ["organize-pdf", "compress-pdf", "merge-pdf", "invert-pdf"],
  },
  {
    slug: "merge-pdf", name: "Merge PDF", icon: "merge", category: "pdf",
    short: "Combine PDFs into one file, in the order you choose",
    title: "Merge PDF Files Free, Online and Private | HipedUp",
    description: "Combine several PDFs into one. Drag to reorder, pick page ranges from each file, and download. Free, no sign-up, files never leave your device.",
    h1: "Merge PDF files", lede: "Put several PDFs into one document. Drag files into order, keep only the pages you need from each, and download the result.",
    accept: "pdf", multiple: true, drop: "Drop PDFs to merge",
    steps: [["Add your PDFs", "Drop in two or more PDF files, or add them one at a time."], ["Set the order", "Drag the cards, sort by name, and type a page range for any file you only need part of."], ["Merge and download", "Click Merge PDF. The pages keep their text, links and quality because nothing is re-rendered."]],
    faq: [["Does merging reduce quality?", "No. Pages are copied as they are, so text stays selectable and images are not recompressed."], ["Can I take only some pages from a file?", "Yes. Each file has a Pages box: type ranges such as 1-3, 7 to keep only those pages."], ["Is there a file limit?", "There is no fixed limit. Very large files are limited only by your device's memory."], ["Are my files uploaded?", `No. ${PRIVATE}`]],
    related: ["organize-pdf", "compress-pdf", "add-page-numbers", "split-pdf"],
  },
  {
    slug: "split-pdf", name: "Split PDF", icon: "split", category: "pdf",
    short: "Extract pages or split into separate files",
    title: "Split PDF: Extract Pages or Split into Files, Free | HipedUp",
    description: "Split a PDF by page ranges, every N pages or into single pages, or pick pages visually to extract. Free, private, runs in your browser.",
    h1: "Split a PDF", lede: "Pull out the pages you need, or cut one PDF into several files by range, by every few pages, or one file per page.",
    accept: "pdf", multiple: false, drop: "Drop a PDF to split",
    steps: [["Add a PDF", "Drop in the PDF you want to split."], ["Choose how to split", "Click pages to extract them, type ranges like 1-4, 5-9, split every N pages, or make one file per page."], ["Download", "One file downloads as a PDF. Several files download together in a ZIP."]],
    faq: [["How do I extract just a few pages?", "Choose Extract pages, then click the pages you want or type them, for example 2, 5-8. They are saved as one new PDF."], ["Can I split into chapters?", "Yes. Use Custom ranges and type one range per file, such as 1-12, 13-30, 31-."], ["Why is there a ZIP?", "When the split makes more than one file, they are bundled in a ZIP so they download in one go."], ["Are my files uploaded?", `No. ${PRIVATE}`]],
    related: ["merge-pdf", "organize-pdf", "pdf-to-jpg", "compress-pdf"],
  },
  {
    slug: "compress-pdf", name: "Compress PDF", icon: "compress", category: "pdf",
    short: "Make PDFs smaller while keeping text sharp",
    title: "Compress PDF: Reduce PDF File Size Free and Private | HipedUp",
    description: "Shrink PDF file size by recompressing images while text stays sharp and selectable. Three levels, before and after sizes, nothing uploaded.",
    h1: "Compress a PDF", lede: "Make a PDF smaller for email, portals and phones. Images are recompressed, text stays vector and selectable.",
    accept: "pdf", multiple: true, drop: "Drop PDFs to compress",
    steps: [["Add PDFs", "Drop in one or more PDF files."], ["Pick a level", "Light keeps images as they are, Balanced suits most files, Strong shrinks images harder, and Max turns pages into pictures for the smallest file."], ["Download", "See the new size of each file before you download. If a file can't be made smaller, the original is kept."]],
    faq: [["Will my text get blurry?", "No. Light and Balanced only touch images, so text and drawings stay sharp. Only Max (as images) turns pages into pictures, and it says so."], ["How much smaller will it get?", "It depends on the file. PDFs full of photos or scans shrink the most; PDFs that are mostly text are already small."], ["Why did a file not get smaller?", "Some PDFs are already well compressed. HipedUp keeps the original when its version would not be smaller."], ["Are my files uploaded?", `No. ${PRIVATE}`]],
    related: ["merge-pdf", "pdf-to-jpg", "split-pdf", "organize-pdf"],
  },
  {
    slug: "pdf-to-jpg", name: "PDF to JPG", icon: "pdfToJpg", category: "image",
    short: "Turn PDF pages into JPG, PNG or WebP images",
    title: "PDF to JPG: Convert PDF Pages to Images Free | HipedUp",
    description: "Convert PDF pages to JPG, PNG or WebP at up to 300 DPI. Choose pages, preview them, and download one image or a ZIP. Free and private.",
    h1: "PDF to JPG", lede: "Save PDF pages as high-quality images. Pick the pages, format and resolution, then download one image or a ZIP of all of them.",
    accept: "pdf", multiple: false, drop: "Drop a PDF to convert",
    steps: [["Add a PDF", "Drop in the PDF whose pages you want as images."], ["Choose pages and quality", "Click pages to pick them, choose JPG, PNG or WebP, and set the resolution."], ["Download", "One page downloads as an image; several download as a ZIP."]],
    faq: [["Which resolution should I pick?", "150 DPI is fine for screens and sharing. Use 300 DPI for printing or zooming in on detail."], ["JPG or PNG?", "JPG makes smaller files and suits photos and slides. PNG is lossless and best for text, diagrams and screenshots."], ["Can I convert just one page?", "Yes. Click only that page and it downloads as a single image."], ["Are my files uploaded?", `No. ${PRIVATE}`]],
    related: ["jpg-to-pdf", "split-pdf", "compress-pdf", "crop-pdf"],
  },
  {
    slug: "jpg-to-pdf", name: "JPG to PDF", icon: "jpgToPdf", category: "image",
    short: "Turn photos and images into one PDF",
    title: "JPG to PDF: Convert Images and Photos to PDF Free | HipedUp",
    description: "Turn JPG, PNG and WebP images into one PDF. Reorder, rotate, pick A4, Letter or fit-to-image pages and margins. Phone photos come out the right way up.",
    h1: "JPG to PDF", lede: "Combine photos, scans and screenshots into one PDF. Reorder and rotate them, choose the page size and margins, and download.",
    accept: "image", multiple: true, drop: "Drop images to convert",
    steps: [["Add images", "Drop in JPG, PNG, WebP or GIF images, from your computer or your phone's camera roll."], ["Arrange the pages", "Drag to reorder, rotate any image, and pick the page size, orientation and margin."], ["Download", "Click Convert to PDF. JPG photos are embedded as they are, without recompression."]],
    faq: [["Are my photos recompressed?", "JPG images are placed in the PDF as they are, so they keep their full quality. Other formats are stored losslessly."], ["Why do phone photos sometimes come out sideways elsewhere?", "Phones store a rotation flag instead of rotating the picture. HipedUp reads that flag, so each photo comes out upright."], ["Can each page match the image size?", "Yes. Choose Fit to image as the page size and each page is exactly the size of its picture."], ["Are my files uploaded?", `No. ${PRIVATE}`]],
    related: ["pdf-to-jpg", "merge-pdf", "compress-pdf", "organize-pdf"],
  },
  {
    slug: "add-page-numbers", name: "Add Page Numbers", icon: "pageNumbers", category: "pdf",
    short: "Number your pages, with the style and position you want",
    title: "Add Page Numbers to PDF Free, Choose Position and Style | HipedUp",
    description: "Add page numbers to a PDF in 6 positions and 4 formats, such as Page 1 of 10. Set the start number, skip a cover page and preview live. Free and private.",
    h1: "Add page numbers to a PDF", lede: "Number your pages in the corner or centre, as 1, 1 / 10 or Page 1 of 10. Skip a cover page and preview the result before you download.",
    accept: "pdf", multiple: false, drop: "Drop a PDF to number",
    steps: [["Add a PDF", "Drop in the PDF you want to number."], ["Choose the style", "Pick a position, a format, the size and the first number. Skip the cover or number only some pages."], ["Download", "The numbers are added as real text, and the rest of the PDF is left untouched."]],
    faq: [["Can I start from a number other than 1?", "Yes. Set Start at to any number, for example when the PDF is a later chapter."], ["Can I leave the cover page unnumbered?", "Yes. Set Skip first pages to 1, or type which pages get numbers."], ["Does it work on rotated pages?", "Yes. Numbers are placed relative to how each page is displayed, so they sit upright."], ["Are my files uploaded?", `No. ${PRIVATE}`]],
    related: ["merge-pdf", "organize-pdf", "crop-pdf", "compress-pdf"],
  },
  {
    slug: "organize-pdf", name: "Organize PDF", icon: "organize", category: "pdf",
    short: "Reorder, rotate, delete and duplicate pages",
    title: "Organize PDF Pages: Reorder, Rotate and Delete Free | HipedUp",
    description: "Rearrange PDF pages with drag and drop. Rotate, delete, duplicate and add blank pages, combine several files, and undo any step. Free and private.",
    h1: "Organize PDF pages", lede: "See every page, drag them into order, rotate the sideways ones, delete what you don't need, and add blank pages for notes.",
    accept: "pdf", multiple: true, drop: "Drop PDFs to organize",
    steps: [["Add PDFs", "Drop in one PDF, or several to combine their pages."], ["Rearrange", "Drag pages into order, rotate, duplicate or delete them, and insert blank pages. Select several pages to change them together."], ["Download", "Pages are copied as they are, so text and quality are unchanged."]],
    faq: [["Can I undo a change?", "Yes. Use Undo, or press Ctrl+Z (Cmd+Z on Mac)."], ["How do I change many pages at once?", "Click to select a page, Shift-click to select a run, and Ctrl- or Cmd-click to add pages. Then rotate or delete them together."], ["Does rotating reduce quality?", "No. Rotation is stored as a page setting; the content is not re-rendered."], ["Are my files uploaded?", `No. ${PRIVATE}`]],
    related: ["merge-pdf", "split-pdf", "add-page-numbers", "crop-pdf"],
  },
  {
    slug: "crop-pdf", name: "Crop PDF", icon: "crop", category: "pdf",
    short: "Trim margins by hand or automatically",
    title: "Crop PDF: Trim Margins Automatically or by Hand, Free | HipedUp",
    description: "Crop PDF pages by dragging a box, or trim white margins automatically on every page. Apply to all pages or one. Text stays sharp. Free and private.",
    h1: "Crop a PDF", lede: "Cut away wide margins, headers or black borders. Drag the crop box, or let Auto-trim find the content on every page.",
    accept: "pdf", multiple: false, drop: "Drop a PDF to crop",
    steps: [["Add a PDF", "Drop in the PDF you want to crop."], ["Set the crop", "Drag the box on the preview, type exact margins, or use Auto-trim to remove empty margins from each page."], ["Download", "Choose all pages, odd or even pages, or just this one, and download."]],
    faq: [["Does cropping lower the quality?", "No. Cropping changes the visible area of each page; the content stays vector and sharp."], ["What does Auto-trim do?", "It looks at each page, finds where the content is, and crops away the empty border around it, with a small margin left."], ["Can I crop only one page?", "Yes. Set Apply to as This page only, or choose odd or even pages for book scans."], ["Are my files uploaded?", `No. ${PRIVATE}`]],
    related: ["organize-pdf", "add-page-numbers", "pdf-to-jpg", "invert-pdf"],
  },
  {
    slug: "invert-pdf", name: "Invert PDF", icon: "invert", category: "pdf",
    short: "Dark mode for reading, or white pages for printing",
    title: "Invert PDF Colors: Dark Mode PDF or White Background | HipedUp",
    description: "Invert PDF colours for a dark-mode reading copy, or turn dark pages white for printing. Invert all pages or only dark or light ones. Text stays sharp.",
    h1: "Invert PDF colours", lede: "Make a dark-mode copy of a PDF for night reading, or flip dark slides to white so they print without draining ink.",
    accept: "pdf", multiple: false, drop: "Drop a PDF to invert",
    steps: [["Add a PDF", "Drop in the PDF you want to invert."], ["Choose a direction", "Dark mode turns white pages black. White background turns dark pages white. Or invert every page."], ["Download", "Pages are inverted as vector graphics, so text stays sharp and the file stays small."]],
    faq: [["What's the difference between the modes?", "Dark mode only inverts light pages, White background only inverts dark pages, and Invert all flips every page."], ["Will colours look strange?", "Inverting turns colours into their opposites, so red becomes cyan. For printing lecture slides with diagrams and highlights, the Print Dark Slides tool handles colour more carefully."], ["Does the text stay selectable?", "Yes. The inversion is drawn on top of the original page, so text stays selectable and searchable."], ["Are my files uploaded?", `No. ${PRIVATE}`]],
    related: ["", "crop-pdf", "compress-pdf", "merge-pdf"],
  },
];

export const toolBySlug = (slug) => TOOLS.find((t) => t.slug === slug);
export const toolHref = (t) => t.path || `/${t.slug}/`;

// Every page's text of an uploaded PDF, read on the server (5 Dec). Until now the browser read the pages while the file
// uploaded, and pdf.js gives every PDF it opens one block of memory as long as the whole file. Marcel's Whittier upload
// (4 Dec, and again 5 Dec after the fingerprint was read in pieces) asked his Chrome tab for that block while it was still
// reading Vol 1 with the AI: "260617 Whit GMP Set_Vol 2.pdf wasn't stored: Array buffer allocation failed", the 26 MB
// project manual too. The tab can't be made to have that memory, so the reading moved: the browser only sends the file,
// and the server (app/api/project-files/read) reads its pages here, a batch at a time, from byte ranges of the stored copy.
//
// Shared by the server route and the checks; no browser APIs.

import { compactFloorPlanFromText } from "./floor-plan-label";
import { MAX_READ_CHARS, type DocKind, type PageText, type StoredSheet } from "./project-files";

type TextItem = { str: string; transform: number[] };
const SHEET = /^[A-Z]{1,3}[-.]?\d{1,3}(?:\.\d{1,3})?[A-Z]?$/;

/** The sheet number printed largest in a page's title-block corner (bottom right), if the page has text. */
export function sheetFromItems(items: TextItem[], width: number, height: number): string {
  let best = { size: 0, text: "" };
  for (const item of items) {
    const text = item.str.trim();
    const [a, b, , , x, y] = item.transform;
    const size = Math.hypot(a, b);
    if (SHEET.test(text) && x > width * 0.65 && y < height * 0.35 && size > best.size) best = { size, text };
  }
  return best.text;
}

/** What one page gives: its text and, for drawings, the sheet its text layer names. */
export function pageReading(n: number, kind: DocKind, items: unknown[], width: number, height: number): { page: PageText; sheet?: StoredSheet } {
  const texts = items.filter((item): item is TextItem & { hasEOL?: boolean } => typeof item === "object" && item !== null && "str" in item);
  const page: PageText = { page: n, text: texts.map(item => item.str + (item.hasEOL ? "\n" : "")).join("") };
  if (kind !== "drawings") return { page };
  const printed = sheetFromItems(texts, width, height);
  const plan = compactFloorPlanFromText(page.text);
  const sheet = plan && !/^A[-.]?\d/.test(printed) ? plan.sheet : printed;
  return { page, sheet: { page: n, sheet, title: plan?.title ?? "", date: "" } };
}

/** Bytes `begin` to `end` (exclusive) of the PDF, however they are fetched. */
export type ReadRange = (begin: number, end: number) => Promise<Uint8Array>;

/**
 * Pages `first` to `last` (1-based, inclusive, clipped to the document) of a PDF `size` bytes long, read with pdf.js from
 * the ranges they need. A range that can't be fetched fails the batch instead of leaving pdf.js waiting for it. Stops early,
 * after at least one page, once the text passes MAX_READ_CHARS: the caller asks again from the page after the last one.
 */
export async function readPdfPages(size: number, read: ReadRange, kind: DocKind, first: number, last: number): Promise<{ pageCount: number; pages: PageText[]; sheets: StoredSheet[] }> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // pdf.js reads in this thread on a server; with its worker module already loaded it doesn't look for the file.
  const g = globalThis as { pdfjsWorker?: unknown };
  // @ts-expect-error pdf.js ships no types for its worker module
  g.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  let fail: (error: unknown) => void = () => {};
  const failed = new Promise<never>((_, reject) => { fail = reject; });
  failed.catch(() => {});
  const transport = new pdfjs.PDFDataRangeTransport(size, null);
  transport.requestDataRange = (begin: number, end: number) => { read(begin, end).then(bytes => transport.onDataRange(begin, bytes), fail); };
  const task = pdfjs.getDocument({ range: transport, rangeChunkSize: 1 << 20, disableAutoFetch: true, disableStream: true, verbosity: 0, useSystemFonts: false });
  try {
    const doc = await Promise.race([task.promise, failed]);
    const pageCount = doc.numPages;
    const pages: PageText[] = [], sheets: StoredSheet[] = [];
    let chars = 0;
    for (let n = Math.max(1, first); n <= Math.min(last, pageCount) && (!pages.length || chars < MAX_READ_CHARS); n++) {
      const page = await Promise.race([doc.getPage(n), failed]);
      const content = await Promise.race([page.getTextContent(), failed]);
      const view = page.getViewport({ scale: 1 });
      const got = pageReading(n, kind, content.items, view.width, view.height);
      pages.push(got.page);
      chars += got.page.text.length;
      if (got.sheet) sheets.push(got.sheet);
      page.cleanup();
    }
    return { pageCount, pages, sheets };
  } finally { await task.destroy(); }
}

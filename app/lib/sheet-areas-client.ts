"use client";

// The areas a scope item covers on a stored sheet (lib/sheet-areas), worked out in this browser when the item is clicked in
// Drawing Flip: the sheet's linework and words from its PDF page, the finish legends from the set's stored text. No AI. A
// sheet's linework grid is kept for the last few sheets, so clicking the next item on the same sheet is quick.

import { pageTurn } from "./page-turns";
import { drawingRegister, type StoredDocument } from "./project-files";
import { openStoredPdf, readStoredText } from "./project-files-client";
import { boundaryGrid, itemAreas, itemTags, legendRows, sheetEdges, type BoundaryGrid, type ItemAreas, type LegendRow, type PageSize } from "./sheet-areas";
import { tagTextBoxes } from "./tag-search";
import type { TextBox } from "./text-anchor";

type Sheet = { grid: BoundaryGrid | null; boxes: TextBox[]; page: PageSize };
const sheets = new Map<string, Promise<Sheet>>();
const KEPT = 3;

/** A sheet's linework grid and its words (boxes as lib/tag-search reads them, turned text included). */
function readSheet(doc: StoredDocument, pageNumber: number): Promise<Sheet> {
  const key = `${doc.id}:${pageNumber}`;
  if (!sheets.has(key)) {
    const job = (async () => {
      const [pdfjs, pdf] = await Promise.all([import("pdfjs-dist"), openStoredPdf(doc)]);
      const page = await pdf.getPage(pageNumber);
      try {
        const view = page.getViewport({ scale: 1 }), size = { width: view.width, height: view.height };
        const { items } = await pageTurn<{ items: { str?: string; transform?: number[]; width?: number; height?: number }[] }>(() => page.getTextContent());
        const boxes = tagTextBoxes(items.filter(item => "str" in item), view);
        const ops = await pageTurn<{ fnArray: number[]; argsArray: unknown[] }>(() => page.getOperatorList()).catch(() => null);
        const edges = ops ? sheetEdges(ops, pdfjs.OPS as unknown as Record<string, number>, view.transform) : [];
        return { grid: edges.length ? boundaryGrid(edges, size) : null, boxes, page: size };
      } finally { page.cleanup(); }
    })();
    job.catch(() => sheets.delete(key));
    sheets.set(key, job);
    while (sheets.size > KEPT) sheets.delete(sheets.keys().next().value!);
  }
  return sheets.get(key)!;
}

/** The finish legends of a drawing set: this sheet's own, and those on its finish schedule and legend sheets. */
async function setLegends(documents: StoredDocument[], doc: StoredDocument, pageNumber: number): Promise<LegendRow[]> {
  const legendPages = new Set(drawingRegister(documents).filter(r => r.doc.id === doc.id && /FINISH|LEGEND|SCHEDULE/i.test(r.title)).map(r => r.page));
  legendPages.add(pageNumber);
  const pages = await readStoredText(doc).catch(() => []);
  return pages.filter(p => legendPages.has(p.page)).flatMap(p => legendRows(p.text));
}

/**
 * Every area an item covers on a stored sheet. `texts`: what the item says (title, detail, the words its findings quote).
 * Rejects when the sheet can't be opened.
 */
export async function findItemAreas(documents: StoredDocument[], doc: StoredDocument, pageNumber: number, sheet: string, texts: string[]): Promise<ItemAreas> {
  const [read, rows] = await Promise.all([readSheet(doc, pageNumber), setLegends(documents, doc, pageNumber)]);
  const tags = itemTags(texts, rows);
  if (!tags.length) return { looked: [], tags: [], areas: [], marks: [] };
  // The fill is the slow part on a dense sheet: let the click paint first.
  await new Promise(resolve => setTimeout(resolve, 0));
  return itemAreas(read.grid, read.boxes, tags, read.page, sheet);
}

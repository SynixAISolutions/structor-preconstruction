"use client";

// The areas a scope item covers on a stored sheet (lib/sheet-areas), worked out in this browser when the item is clicked in
// Drawing Flip: the sheet's linework and words read on the server (9 Dec; the browser opened the whole drawing set for them
// before), the finish legends from the set's stored text. No AI. A
// sheet's linework grid is kept for the last few sheets, so clicking the next item on the same sheet is quick.

import { drawingRegister, type StoredDocument } from "./project-files";
import { readPageDrawing, readStoredText } from "./project-files-client";
import { itemAreas, itemTags, legendRows, type BoundaryGrid, type ItemAreas, type LegendRow, type PageSize } from "./sheet-areas";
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
      // The grid comes built from the sheet's edges (9 Dec: Whittier Vol 1 p58's 843,072 edges were too many to send).
      const { view, items, grid = null } = await readPageDrawing(doc, pageNumber, { lines: false, grid: true });
      return { grid, boxes: tagTextBoxes(items, view), page: { width: view.width, height: view.height } };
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

/** A finish legend or schedule row with the sheet it is printed on. */
export type SheetLegendRow = LegendRow & { sheet: string };
const projectLegends = new Map<string, Promise<SheetLegendRow[]>>();
/**
 * Every finish legend and schedule row in the project's drawings (sheets titled FINISH, LEGEND or SCHEDULE), with its sheet:
 * what a tag on the drawings is (Scopes & bid forms' search). Read once per set of sheets; a sheet that can't be read adds none.
 */
export function legendRowsOf(documents: StoredDocument[]): Promise<SheetLegendRow[]> {
  const sheets = drawingRegister(documents).filter(r => /FINISH|LEGEND|SCHEDULE/i.test(r.title));
  const key = sheets.map(r => `${r.doc.id}:${r.page}`).join("|");
  if (!projectLegends.has(key)) {
    projectLegends.set(key, Promise.all(sheets.map(r => readStoredText(r.doc, { first: r.page, last: r.page })
      .then(pages => pages.flatMap(p => legendRows(p.text).map(row => ({ ...row, sheet: r.sheet }))), () => [] as SheetLegendRow[]))).then(lists => lists.flat()));
    while (projectLegends.size > 3) projectLegends.delete(projectLegends.keys().next().value!);
  }
  return projectLegends.get(key)!;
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

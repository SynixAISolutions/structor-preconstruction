// Sheet numbers and titles from each drawing sheet's title block, read by the AI (Danial, 7 Dec: "why does the sheets in
// project files not have titles; they are always on top of where it says the sheet number like A101.1 or above it or to
// the right; always have AI extract those"). Whittier's two volumes (431 sheets) had no title on any sheet and no number
// on 207: they were stored on 5 Dec, when the browser couldn't open the files to read their title blocks, and every later
// upload of the same PDFs reused that stored copy as it was. Project files counts only numbered sheets, so it showed 220.
//
// So a drawing set whose sheets lack a number or a title is read again once, on the server (app/ui/sheet-title-reader),
// and each sheet is looked at twice when the first look misses: the right-hand strip, then the lower-right corner, where
// a title block along the bottom edge prints its number. Shared by the browser, the AI job and the checks.

import { compactFloorPlanTitle } from "./floor-plan-label";
import type { StoredDocument, StoredSheet } from "./project-files";

/** What the AI read from one title block (lib/ai-jobs-more "title-block"): empty strings for what it couldn't read. */
export type TitleRead = { sheet: string; title: string; date: string };

/**
 * The reader that last read a drawing set's missing titles; a set read by an older one (or never) is read again. 2 (7 Dec):
 * sheet numbers with letters after the dash are kept (SHEET_NUMBER), so the sets read by 1 are read once more for them.
 */
export const SHEET_TITLES_VERSION = 2;

/**
 * What a sheet number looks like: a discipline prefix, then letters and digits with at least one digit, and maybe a
 * decimal part: A-101, A1.1, A-201.1, AC113B, FPD-110A, L0202, and the lower and roof levels' AD-U101 or AD-0U1 (7 Dec:
 * Whittier's five "LEVEL U1" and "LEVEL R1" demolition and finish plans were left without a number by the older pattern,
 * which wanted digits right after the dash). A name or a phrase with a space is not one.
 */
export const SHEET_NUMBER = /^[A-Z]{1,4}[-.]?(?=[A-Z0-9]*\d)[A-Z0-9]{1,6}(?:\.\d{1,3})?$/i;

type Box = [number, number, number, number];
/**
 * The title-block strip: right 8.5% of a sheet's lower half, drawn at the scale that gives the whole sheet 2,200 px
 * (`pageSize`, on the server during an upload) or with its own longest side `size` px (a stored set read again, which
 * may be drawn in the browser: lib/project-files-client renderStoredRegion), about the same on a 36 x 24 sheet.
 */
export const TITLE_STRIP = { box: [0.915, 0.5, 0.085, 0.5] as Box, pageSize: 2200, size: 750 };
/** The second look: the lower-right corner, where a title block that runs along the bottom edge has its number and title. */
export const TITLE_CORNER = { box: [0.6, 0.72, 0.4, 0.28] as Box, pageSize: 2200, size: 900 };

// Words a title block prints as a label or a heading, never a sheet's title (6 Dec: Whittier's "Revision").
const LABELS = new Set([
  "title", "sheet title", "drawing title", "sheet name", "drawing name", "sheet", "sheet no", "sheet number", "drawing no",
  "drawing number", "dwg no", "revision", "revisions", "rev", "revision no", "description", "issue", "issues", "issued for",
  "issue date", "date", "scale", "project", "project no", "project number", "job no", "key plan", "seal", "stamp",
  "consultant", "consultants", "owner", "architect", "engineer", "drawn by", "checked by", "approved by", "mark", "no",
]);

/**
 * The sheet title as printed, or "" when what was read is a label or heading ("SHEET TITLE", "REVISIONS"), a label's
 * prefix is dropped ("SHEET TITLE: FIRST FLOOR PLAN" is "FIRST FLOOR PLAN"), and anything without a word is no title.
 */
export function usableSheetTitle(value: unknown): string {
  const title = (typeof value === "string" ? value : "").replace(/\s+/g, " ").trim()
    .replace(/^(?:sheet|drawing)\s+(?:title|name)\s*[:\-–]\s*/i, "").slice(0, 160);
  if (!/[a-z]{2}/i.test(title)) return "";
  return LABELS.has(title.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim()) ? "" : title;
}

/** Whether the first look left the number or the title unread, so the corner is looked at too. */
export const needsSecondLook = (read: TitleRead) => !read.sheet || !usableSheetTitle(read.title);

/** Two looks at one sheet as one reading: what the first found, and what only the second found. */
export const combineTitleReads = (first: TitleRead, second: TitleRead): TitleRead => ({
  sheet: first.sheet || second.sheet,
  title: usableSheetTitle(first.title) || usableSheetTitle(second.title),
  date: first.date || second.date,
});

/**
 * What the AI read, put on a sheet right after its upload: its number and title replace the text layer's guess. A compact
 * floor-plan title ("FLOOR PLAN L2", read from the text layer) keeps its number and title, as that title can sit outside
 * the part of the sheet the AI is shown.
 */
export function takeTitleBlock(sheet: StoredSheet, read: TitleRead): void {
  if (compactFloorPlanTitle(sheet.title)) {
    if (read.date) sheet.date = read.date;
    return;
  }
  const title = usableSheetTitle(read.title);
  if (read.sheet) sheet.sheet = read.sheet;
  if (title) sheet.title = title;
  if (read.date) sheet.date = read.date;
}

/** A set's sheets that have no number or no title. */
export const sheetsNeedingTitles = (doc: Pick<StoredDocument, "sheets">): StoredSheet[] => doc.sheets.filter(s => !s.sheet || !s.title);

/** Whether a drawing set's missing numbers and titles are still to be read (once per reader version). */
export const needsTitleReading = (doc: Pick<StoredDocument, "kind" | "sheets" | "titlesVersion">): boolean =>
  doc.kind === "drawings" && (doc.titlesVersion ?? 0) < SHEET_TITLES_VERSION && sheetsNeedingTitles(doc).length > 0;

/**
 * A set's sheets with the readings put in where they are still blank: a number or title someone typed (in the upload
 * check, while the set was being read) stays as it is.
 */
export function fillTitles(sheets: StoredSheet[], reads: ReadonlyMap<number, TitleRead>): StoredSheet[] {
  return sheets.map(s => {
    const read = reads.get(s.page);
    if (!read) return s;
    return { ...s, sheet: s.sheet || read.sheet, title: s.title || usableSheetTitle(read.title), date: s.date || read.date };
  });
}

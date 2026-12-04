import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const B = await import("../lib/sheet-blocks.ts");
const T = await import("../lib/text-anchor.ts");
const { quoteOnPage } = await import("../lib/ai-jobs.ts");

// A sheet's words laid out as a person reads them (lib/sheet-blocks): a heading with its notes, a keynote's number with
// its text, columns apart, a schedule row by row. The boxes are what lib/text-anchor pageTextBoxes gives: 0 to 1 of the
// page's width (x, w) and height (y, h), on a 36 x 24 sheet.
const ASPECT = 1.5, H = 0.005;
const wide = (chars, h) => (chars * 0.6 * h) / ASPECT;
/** A printed line, one text box per word (pdf.js often splits a line so). */
function line(text, x, y, h = H) {
  const out = [];
  let at = x;
  for (const w of text.split(" ")) { out.push({ str: w, x: at, y, w: wide(w.length, h), h }); at += wide(w.length + 1, h); }
  return out;
}

const general = [
  ...line("GENERAL NOTES", 0.62, 0.100, 0.008),
  ...line("1. ALL WORK SHALL COMPLY WITH", 0.62, 0.114),
  ...line("APPLICABLE CODES.", 0.62, 0.122),
  ...line("2. CONTRACTOR SHALL VERIFY ALL", 0.62, 0.130),
  ...line("DIMENSIONS IN THE FIELD.", 0.62, 0.138),
];
// Keynotes: each number about five text heights left of its text, on the same lines as the general notes.
const keynote = (n, text, y) => [...line(n, 0.80, y), ...line(text, 0.80 + wide(1, H) + (5 * H) / ASPECT, y)];
const keynotes = [
  ...line("KEYNOTES", 0.80, 0.100, 0.008),
  ...keynote("1", "PATCH AND REPAIR EXISTING GYPSUM BOARD", 0.114),
  ...keynote("2", "NEW 5/8\" TYPE X GYPSUM BOARD ON METAL STUDS", 0.122),
  ...keynote("3", "REMOVE EXISTING CARPET", 0.130),
];
// A room finish schedule: four cells a row, each fifteen text heights apart.
const row = (cells, y) => cells.flatMap((c, i) => line(c, 0.05 + i * 0.05, y));
const schedule = [
  ...row(["ROOM", "NAME", "FLOOR", "BASE"], 0.700),
  ...row(["101", "OFFICE", "VCT-1", "RB-1"], 0.710),
  ...row(["102", "CORRIDOR", "VCT-2", "RB-1"], 0.718),
];
const plan = [...line("OFFICE", 0.30, 0.40), ...line("101", 0.30, 0.408), ...line("FIRST FLOOR PLAN", 0.20, 0.60, 0.007)];
const boxes = [...general, ...keynotes, ...schedule, ...plan];
const text = B.sheetBlocks(boxes, ASPECT);

assert.ok(text.includes("## GENERAL NOTES\n1. ALL WORK SHALL COMPLY WITH\nAPPLICABLE CODES.\n2. CONTRACTOR SHALL VERIFY ALL\nDIMENSIONS IN THE FIELD."), `the general notes stay under their heading, apart from the keynotes:\n${text}`);
assert.ok(text.includes("## KEYNOTES\n1 PATCH AND REPAIR EXISTING GYPSUM BOARD\n2 NEW 5/8\" TYPE X GYPSUM BOARD ON METAL STUDS\n3 REMOVE EXISTING CARPET"), `each keynote's number is joined to its text:\n${text}`);
assert.ok(text.includes("101 | OFFICE | VCT-1 | RB-1\n102 | CORRIDOR | VCT-2 | RB-1"), `a schedule is read row by row:\n${text}`);
assert.ok(text.includes("## FIRST FLOOR PLAN"), "a title printed larger is a heading");
assert.ok(text.indexOf("## GENERAL NOTES") < text.indexOf("## KEYNOTES"), "columns go left to right");
assert.equal(B.sheetBlocks([...boxes].reverse(), ASPECT), text, "the PDF's own order doesn't change the layout");
assert.equal(B.sheetBlocks([], ASPECT), "", "a page with no text layer has no blocks");

// The text is printed twice for a bold look: read once.
assert.equal(B.sheetBlocks([...line("GENERAL NOTES", 0.1, 0.1), ...line("GENERAL NOTES", 0.1003, 0.1001)], ASPECT), "## GENERAL NOTES");

// Every line the AI copies from the blocks is on the sheet: the quote check passes, and the highlight finds the words.
for (const quote of ["1 PATCH AND REPAIR EXISTING GYPSUM BOARD", "ALL WORK SHALL COMPLY WITH APPLICABLE CODES.", "101 | OFFICE | VCT-1 | RB-1", "3 REMOVE EXISTING CARPET"]) {
  assert.ok(quoteOnPage(quote, text), `"${quote}" passes the quote check on the blocks`);
  assert.ok(T.findOnSheet(boxes, quote).length > 0, `"${quote}" is found on the sheet for its highlight`);
}
assert.ok(!quoteOnPage("COMPLY WITH 1 PATCH AND REPAIR", text), "two columns never read as one line");

console.log("sheet blocks: headings, keynotes, columns and schedules laid out as printed");

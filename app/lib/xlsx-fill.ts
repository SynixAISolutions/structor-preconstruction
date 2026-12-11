// Writing amounts into someone else's Excel file without disturbing it (the owner's budget form, lib/budget-form). An
// .xlsx is a zip of XML parts: only the chosen cells of one worksheet change, each keeping its own style (its number
// format, font, borders and fill), and a cell that holds a formula is never written over. The workbook is told to
// recalculate on opening, so the form's own totals add up the new amounts. Everything else in the file (other sheets,
// formatting, formulas, images, print setup) is carried over byte for byte. Pure.

import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped } from "fflate";

export type CellFill = { ref: string; value: number };
export type FillResult = { bytes: Uint8Array; written: string[]; skipped: { ref: string; reason: string }[] };

export class XlsxFillError extends Error {}
const fail = (message: string): never => { throw new XlsxFillError(message); };

const unescapeXml = (s: string) => s.replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attr = (tag: string, name: string): string | undefined => tag.match(new RegExp(`\\s${name.replace(/[:]/g, "\\:")}="([^"]*)"`))?.[1];

/** "AB" → 28. */
export function columnNumber(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
/** 28 → "AB". */
export function columnLetters(n: number): string {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}
export function splitRef(ref: string): { col: number; row: number } {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref.trim()) ?? fail(`${ref} isn't a cell.`);
  return { col: columnNumber(m[1]), row: Number(m[2]) };
}

/** The worksheet part of a sheet, by its name ("xl/worksheets/sheet2.xml"). */
export function sheetPart(files: Unzipped, sheetName: string): string {
  const workbook = files["xl/workbook.xml"] ?? fail("This isn't an Excel workbook (.xlsx).");
  const tags = [...strFromU8(workbook).matchAll(/<sheet\b[^>]*>/g)].map(m => m[0]);
  const tag = tags.find(t => unescapeXml(attr(t, "name") ?? "") === sheetName) ?? fail(`The workbook has no sheet named ${sheetName}.`);
  const rid = tag.match(/\s[A-Za-z0-9_]+:id="([^"]*)"/)?.[1] ?? fail(`Sheet ${sheetName} can't be found in the workbook.`);
  const rels = strFromU8(files["xl/_rels/workbook.xml.rels"] ?? fail("The workbook's parts list is missing."));
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map(m => m[0]).find(t => attr(t, "Id") === rid) ?? fail(`Sheet ${sheetName} can't be found in the workbook.`);
  const target = attr(rel, "Target") ?? fail(`Sheet ${sheetName} can't be found in the workbook.`);
  const parts = (target.startsWith("/") ? target.slice(1) : `xl/${target}`).split("/");
  const path: string[] = [];
  for (const part of parts) { if (part === "..") path.pop(); else if (part !== ".") path.push(part); }
  const joined = path.join("/");
  return files[joined] ? joined : fail(`Sheet ${sheetName}'s part is missing from the file.`);
}

/** A number as Excel stores it: plain digits, to the cent. */
const stored = (value: number) => {
  if (!Number.isFinite(value)) fail("An amount isn't a number.");
  const n = Math.round(value * 100) / 100;
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, "");
};

/** Sets the cells in a worksheet's XML; formulas are left alone. */
export function setCells(xml: string, fills: readonly CellFill[]): { xml: string; written: string[]; skipped: { ref: string; reason: string }[] } {
  let out = xml;
  const written: string[] = [], skipped: { ref: string; reason: string }[] = [];
  if (!/<sheetData\b/.test(out)) fail("The sheet has no cells to fill.");
  if (/<sheetData\s*\/>/.test(out)) out = out.replace(/<sheetData\s*\/>/, "<sheetData></sheetData>");
  for (const fill of fills) {
    const { col, row } = splitRef(fill.ref);
    const ref = `${columnLetters(col)}${row}`;
    const value = stored(fill.value);
    const rowMatch = new RegExp(`<row\\b[^>]*\\sr="${row}"[^>]*?(?:\\/>|>([\\s\\S]*?)<\\/row>)`).exec(out);
    if (!rowMatch) {
      // No such row yet: a new one, in row order.
      const rows = [...out.matchAll(/<row\b[^>]*\sr="(\d+)"/g)];
      const after = rows.find(m => Number(m[1]) > row);
      const fresh = `<row r="${row}"><c r="${ref}"><v>${value}</v></c></row>`;
      out = after ? out.slice(0, after.index) + fresh + out.slice(after.index) : out.replace("</sheetData>", `${fresh}</sheetData>`);
      written.push(ref);
      continue;
    }
    const whole = rowMatch[0];
    const openTag = whole.match(/^<row\b[^>]*?(?=\/?>)/)![0];
    const content = rowMatch[1] ?? "";
    const cellMatch = new RegExp(`<c\\b[^>]*\\sr="${ref}"[^>]*?(?:\\/>|>([\\s\\S]*?)<\\/c>)`).exec(content);
    let nextContent: string;
    if (cellMatch) {
      if (/<f[\s>/]/.test(cellMatch[1] ?? "")) { skipped.push({ ref, reason: "it holds a formula" }); continue; }
      const style = attr(cellMatch[0].match(/^<c\b[^>]*?(?=\/?>)/)![0], "s");
      nextContent = content.slice(0, cellMatch.index) + `<c r="${ref}"${style !== undefined ? ` s="${style}"` : ""}><v>${value}</v></c>` + content.slice(cellMatch.index + cellMatch[0].length);
    } else {
      // A new cell, in column order; the row's own style (if it has one) dresses it.
      const rowStyle = /\scustomFormat="1"/.test(openTag) ? attr(openTag, "s") : undefined;
      const cell = `<c r="${ref}"${rowStyle !== undefined ? ` s="${rowStyle}"` : ""}><v>${value}</v></c>`;
      const next = [...content.matchAll(/<c\b[^>]*\sr="([A-Za-z]+)\d+"/g)].find(m => columnNumber(m[1]) > col);
      nextContent = next ? content.slice(0, next.index) + cell + content.slice(next.index) : content + cell;
    }
    // A row's "spans" is only a reading hint; once a cell is added beyond it, it goes.
    const tag = openTag.replace(/\sspans="[^"]*"/, "");
    out = out.slice(0, rowMatch.index) + `${tag}>${nextContent}</row>` + out.slice(rowMatch.index + whole.length);
    written.push(ref);
  }
  return { xml: out, written, skipped };
}

/** Tells Excel to recalculate everything on opening, so the form's totals include the new amounts. */
export function recalcOnOpen(workbookXml: string): string {
  if (/<calcPr\b/.test(workbookXml)) {
    return workbookXml.replace(/<calcPr\b([^>]*?)(\/?)>/, (_m, attrs: string, slash: string) => `<calcPr${attrs.replace(/\sfullCalcOnLoad="[^"]*"/, "")} fullCalcOnLoad="1"${slash}>`);
  }
  const anchor = workbookXml.includes("</definedNames>") ? "</definedNames>" : "</sheets>";
  return workbookXml.includes(anchor) ? workbookXml.replace(anchor, `${anchor}<calcPr fullCalcOnLoad="1"/>`) : workbookXml;
}

/** The workbook with the amounts written into sheet `sheetName`. */
export function fillWorkbook(bytes: Uint8Array, sheetName: string, fills: readonly CellFill[]): FillResult {
  let files: Unzipped;
  try { files = unzipSync(bytes); } catch { return fail("This file can't be opened as an Excel workbook (.xlsx). Save the form as .xlsx and try again."); }
  const part = sheetPart(files, sheetName);
  const { xml, written, skipped } = setCells(strFromU8(files[part]), fills);
  files[part] = strToU8(xml);
  files["xl/workbook.xml"] = strToU8(recalcOnOpen(strFromU8(files["xl/workbook.xml"])));
  return { bytes: zipSync(files, { level: 6 }), written, skipped };
}

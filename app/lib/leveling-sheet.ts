// Scopes exported in the contractor's own leveling sheet (Marcel, 4 Dec: exports should be in the company's own leveling
// sheet format; Wyre AI exports into MCN's sheet). MCN's bid sheets (Jelleff Rec Live Bid sheet, Whittier GMP Bidform)
// give each trade a tab laid out the same way, and it is the layout lib/bid-sheet-import already reads:
//
//   rows 1-9    Project, Bid Date, Trade ("09 - DRYWALL & CEILINGS"), Rev/Date, the estimator's contact; to the right a
//               block of three columns per bidder (Y/N/P, Note, Adjustment) with Subcontractor, Contact, Email, Level
//               Scope?, Base Bid, Adjustments, Total Bid
//   row 12      Scope Items to include, but not necessarily limited to: | Desired Scope | Response / Comment | | QTY |
//               UOM | $/UOM | COST | then Y/N/P | Note | Adjustment for each bidder
//   Section 1 - General           the lines every trade carries
//   Section 2 - Bid Breakdown     Base Bid (Complete Package), Tax Deduct
//   Section 3 - Scope of Work     A Specifications (the sections the trade carries), B Inclusions ("Heading:" rows, each
//                                 followed by its lines, a blank numbered row between groups), C Exclusions
//
// Inclusions are the Detailed scope as Scopes & bid forms shows it: each heading (the trade's general line) with the
// lines it covers, then the lines no heading covers yet. Bidders are the companies invited to the trade's package, with
// "Bidder 4"… placeholders up to MCN's usual count, as the template has. Pure; the screen passes the loaded xlsx module.

import type { WorkBook, WorkSheet } from "xlsx";
import { sheetName, safeFileName } from "./scope-export";
import { bidForm, type Procurement, type ScopeItem, type TradePackage } from "./procurement";

export type LevelingBidder = { company: string; name: string; email: string };
export type LevelingInput = {
  projectName: string;
  /** Who the sheet is from: the trade's estimator, else this name. */
  estimator: string;
  /** A company's name, contact and email from the directory, by bidder id; null when the company was removed. */
  bidder: (bidderId: string) => LevelingBidder | null;
  /** A specification section's title from the project manual, by "09 29 00"; empty when unknown. */
  sectionTitle: (code: string) => string;
  /** Write the trade's headings (its general lines) and its detailed lines. */
  general: boolean;
  detailed: boolean;
};

type Cell = string | number | { f: string };
export type LevelingSheet = { name: string; rows: Cell[][]; widths: number[]; packageId: string };

/** MCN's sheets carry seven bidder blocks, unused ones named "Bidder 4", "Bidder 5"… */
export const BIDDER_BLOCKS = 7;
/** Columns before the bidders: Item #, scope line, Desired Scope, Response / Comment, (blank), QTY, UOM, $/UOM, COST. */
const LEAD = 9;
const col = (i: number) => { let s = ""; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

/** "09 - DRYWALL & CEILINGS", as MCN's Trade row reads. */
export const tradeLabel = (pkg: Pick<TradePackage, "division" | "name">) => `${pkg.division ? `${pkg.division} - ` : ""}${pkg.name.toUpperCase()}`;

/** The trade's Inclusions: each heading with the lines it covers, in the heading's order, then the lines under none. */
export function inclusionGroups(pkg: TradePackage, items: ScopeItem[]): { heading: string; lines: ScopeItem[] }[] {
  const own = items.filter(item => !item.allTrades);
  const byId = new Map(own.map(item => [item.id, item]));
  const placed = new Set<string>();
  const groups = (pkg.general?.lines ?? []).map(line => {
    const lines = line.members.map(id => byId.get(id)).filter((item): item is ScopeItem => !!item && !placed.has(item.id));
    lines.forEach(item => placed.add(item.id));
    return { heading: line.text, lines };
  });
  const rest = own.filter(item => !placed.has(item.id));
  if (rest.length) groups.push({ heading: groups.length ? "Other scope items" : "", lines: rest });
  return groups;
}

/** One trade's tab in the leveling sheet layout. */
export function levelingTab(state: Procurement, pkg: TradePackage, input: LevelingInput, name: string): LevelingSheet {
  const items = bidForm(state, pkg.id);
  const invited = state.invitations.filter(inv => inv.packageId === pkg.id && inv.status !== "declined")
    .map(inv => input.bidder(inv.bidderId)).filter((b): b is LevelingBidder => !!b);
  const bidders = [...invited, ...Array.from({ length: Math.max(0, BIDDER_BLOCKS - invited.length) }, (_, i) => ({ company: `Bidder ${invited.length + i + 1}`, name: "Name", email: "Email" }))];
  const width = LEAD + bidders.length * 3;
  const blank = (): Cell[] => Array.from({ length: width }, () => "");
  const rows: Cell[][] = [];
  const put = (row: Cell[], at: number, ...cells: Cell[]) => { cells.forEach((c, i) => { row[at + i] = c; }); return row; };
  const block = (b: number) => LEAD + b * 3; // a bidder's Y/N/P column

  // Rows 1-11: the trade on the left, each bidder's block on the right.
  const header: [string, string][] = [["Project:", input.projectName], ["Bid Date:", pkg.due || ""], ["", ""], ["Trade:", tradeLabel(pkg)],
    ["Rev/Date:", pkg.published ? `Rev ${pkg.published.version} · ${pkg.published.at.slice(0, 10)}` : "Date Issued MM-DD-YYYY"], ["", ""],
    ["Contact:", pkg.owner || input.estimator], ["Email:", ""], ["Phone:", ""]];
  header.forEach(([label, value]) => rows.push(put(blank(), 0, label, value)));
  rows.push(blank(), blank());
  const labels = ["Subcontractor:", "Contact:", "Email:", "Phone:"];
  labels.forEach((label, r) => { rows[r][LEAD - 1] = label; bidders.forEach((b, i) => { rows[r][block(i) + 1] = [b.company, b.name, b.email, ""][r]; }); });

  // Row 12: the columns. Lines start on row 14.
  const head = put(blank(), 0, "Scope Items to include, but not necessarily limited to:", "", "Desired Scope", "Response / Comment", "", "QTY", "UOM", "$/UOM", "COST");
  bidders.forEach((_, i) => put(head, block(i), "Y/N/P", "Note", "Adjustment"));
  rows.push(head, blank());
  const first = rows.length + 1;

  const line = (n: Cell, text: string, item?: ScopeItem) => {
    const row = put(blank(), 0, n, text, text ? "Y" : "");
    if (item?.quantity) put(row, 5, item.quantity.value, item.quantity.unit);
    rows.push(row);
  };
  const section = (title: string) => { rows.push(blank()); rows.push(put(blank(), 1, title)); rows.push(blank()); };

  section("Section 1 - General");
  const everyTrade = input.detailed ? items.filter(item => item.allTrades) : [];
  if (everyTrade.length) everyTrade.forEach((item, i) => line(i + 1, item.title, item));
  else line(1, "Acknowledge receipt and completion of all bid documents, addenda and RFI responses");

  section("Section 2 - Bid Breakdown");
  line(1, "Base Bid (Complete Package)");
  line(2, "Tax Deduct (if applicable)");

  section("Section 3 - Scope of Work");
  rows.push(put(blank(), 1, "Furnish and Install All Items UON (Unless Otherwise Noted)", "Y"));
  rows.push(put(blank(), 0, "A", "Specifications"));
  const sections = pkg.sections?.length ? pkg.sections : pkg.code ? [pkg.code] : [];
  sections.forEach(code => { const title = input.sectionTitle(code); line("", title ? `${code} - ${title}` : code); });

  rows.push(put(blank(), 0, "B", "Inclusions"));
  let n = 0;
  const groups = inclusionGroups(pkg, items);
  groups.forEach((group, g) => {
    if (g > 0) rows.push(put(blank(), 0, ++n));
    if (group.heading) {
      if (input.general && input.detailed) rows.push(put(blank(), 0, ++n, `${group.heading}:`));
      else if (input.general) line(++n, group.heading);
    }
    if (input.detailed) group.lines.forEach(item => line(++n, item.title, item));
  });
  if (!n) line(1, "");

  rows.push(put(blank(), 0, "C", "Exclusions"));
  for (let i = 1; i <= 3; i++) line(i, "");
  const last = rows.length;

  // Each bidder's Adjustments add up its column; Total Bid is the base bid plus them, as MCN's sheet works it out.
  bidders.forEach((_, i) => {
    const y = block(i), adj = col(y + 2);
    put(rows[4], y, "Level Scope?", "");
    put(rows[5], y, "Base Bid:", "");
    put(rows[6], y, "Adjustments:", { f: `SUM(${adj}${first}:${adj}${last})` });
    put(rows[8], y, "Total Bid:", { f: `IF(${col(y + 1)}6="","",${col(y + 1)}6+${col(y + 1)}7)` });
  });
  return { name, rows, packageId: pkg.id, widths: [6, 72, 9, 24, 3, 8, 7, 9, 11, ...bidders.flatMap(() => [7, 26, 12])] };
}

/** A "Bid Sheet" summary tab, then a tab per chosen trade, in the trades' order. Throws with a message to show. */
export function levelingSheets(state: Procurement, packageIds: string[], input: LevelingInput): LevelingSheet[] {
  const chosen = state.packages.filter(p => packageIds.includes(p.id));
  if (!chosen.length) throw new Error("Choose at least one trade to export.");
  if (!input.general && !input.detailed) throw new Error("Choose the headings, the detailed scope, or both.");
  const taken = new Set<string>(["bid sheet"]);
  const tabs = chosen.map(pkg => levelingTab(state, pkg, input, sheetName(`${pkg.code} ${pkg.name}`, taken)));
  const summary: LevelingSheet = { name: "Bid Sheet", packageId: "", widths: [12, 40, 34, 12, 40], rows: [
    ["Project:", input.projectName], [], ["CSI", "Trade", "Tab", "Lines", "Invited"],
    ...chosen.map((pkg, i) => {
      const invited = state.invitations.filter(inv => inv.packageId === pkg.id && inv.status !== "declined").map(inv => input.bidder(inv.bidderId)?.company).filter(Boolean);
      return [pkg.code, pkg.name, tabs[i].name, bidForm(state, pkg.id).length, invited.join(", ")];
    }),
  ]};
  return [summary, ...tabs];
}

/** The tabs as an Excel workbook. Pass the loaded xlsx module. */
export function levelingWorkbook(sheets: LevelingSheet[], XLSX: typeof import("xlsx")): WorkBook {
  const book = XLSX.utils.book_new();
  for (const sheet of sheets) {
    // A formula cell needs a value to be written at all; Excel works the real one out on opening.
    const ws: WorkSheet = XLSX.utils.aoa_to_sheet(sheet.rows.map(row => row.map(c => typeof c === "object" ? { t: "n", v: 0, f: c.f } : c)));
    ws["!cols"] = sheet.widths.map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(book, ws, sheet.name);
  }
  return book;
}

/** "Maple Street Recreation Center leveling sheet 2026-12-04.xlsx". */
export const levelingFileName = (projectName: string, date = new Date().toISOString().slice(0, 10)) => `${safeFileName(`${projectName} leveling sheet ${date}`)}.xlsx`;

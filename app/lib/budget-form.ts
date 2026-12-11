// The owner's budget form, filled in from the budget (Marcel's Features 36: Structor fills the client's own budget form
// from the estimate; lib/owner-budget reads one the other way). The client's form is an Excel workbook of their own:
// Structor finds its cost lines (the text down the left, the amount column beside it) and fills each from the budget:
// a line naming a CSI division takes that division's total, a line naming general conditions, insurance, bonds, fee or
// contingency takes those lines, and a line sharing a word with a trade takes that trade. Each budget line fills one
// form line at most; the ones that fit nowhere are listed, so nothing is left out unseen. Totals and formulas on the form
// are never written over (lib/xlsx-fill keeps them, and the form adds up the new amounts itself). The estimator checks
// every amount before downloading. Pure.

import type { BudgetState } from "./budget";
import { columnLetters } from "./xlsx-fill";

/** One cell of the form as read (SheetJS): its text or number, and whether it holds a formula. */
export type FormCell = { row: number; col: number; text: string | null; number: number | null; formula: boolean };
export type FormSheet = { name: string; cells: FormCell[] };
/** A line of the form that an amount can go on. */
export type FormLine = { row: number; label: string; amountRef: string; current: number | null; formula: boolean; total: boolean };
export type FormLayout = { sheet: string; labelCol: number; amountCol: number; headerRow: number | null; lines: FormLine[] };
/** A budget line (or a trade's estimate) an amount comes from. */
export type Figure = { id: string; label: string; division: string | null; indirect: boolean; amount: number };
export type LineFill = { row: number; figureIds: string[]; amount: number | null; how: "division" | "cost" | "words" | null };
export type FormFill = { fills: LineFill[]; unplaced: Figure[] };

const AMOUNT_HEADER = /\b(amount|budget|cost|costs|total|estimate|estimated|price|value|usd)\b|\$/i;
const TOTAL_LABEL = /\b(sub-?\s?total|grand total|total|sum)\b/i;
const STOP = new Set(["work", "works", "system", "systems", "and", "other", "general", "misc", "miscellaneous", "division", "cost", "costs", "total", "item", "items", "with", "from", "the"]);
const words = (text: string) => new Set(text.toLowerCase().replace(/&/g, " and ").split(/[^a-z]+/).filter(w => w.length >= 4 && !STOP.has(w)));
/** Names a form and a budget use for the same trade ("Drywall partitions" is the budget's "Gypsum wallboard systems"). */
const SAME_TRADE: string[][] = [["drywall", "gypsum", "wallboard"], ["sitework", "earthwork", "excavation"], ["hvac", "mechanical"], ["acoustical", "ceilings"], ["millwork", "casework"], ["storefront", "glazing"], ["roofing", "roof"]];
const withSameTrade = (found: Set<string>) => new Set([...found, ...SAME_TRADE.filter(group => group.some(w => found.has(w))).flat()]);

/** The non-trade costs a form names, each with the words that find it on the form and in the budget. */
const COSTS: { name: string; form: RegExp; budget: RegExp }[] = [
  { name: "General conditions", form: /general\s+(conditions|requirements)|\bgcs?\b|supervision|staffing/i, budget: /general\s+(conditions|requirements)|supervision|staff|project management|superintend/i },
  { name: "Insurance", form: /insurance|liability|builder'?s risk|\bsdi\b|subguard/i, budget: /insurance|liability|builder'?s risk|\bsdi\b|subguard/i },
  { name: "Bonds", form: /\bbonds?\b/i, budget: /\bbonds?\b/i },
  { name: "Fee", form: /\bfee\b|profit|overhead|\bo\s?&\s?p\b|mark-?up/i, budget: /\bfee\b|profit|overhead|\bo\s?&\s?p\b|mark-?up/i },
  { name: "Contingency", form: /contingenc/i, budget: /contingenc/i },
  { name: "Escalation", form: /escalation/i, budget: /escalation/i },
  { name: "Permits", form: /permit/i, budget: /permit/i },
  { name: "Allowances", form: /allowance/i, budget: /allowance/i },
];

/** The CSI division a form line names: "03", "Div. 3", "Division 09 – Finishes", "03 30 00", "033000". */
export function formDivision(label: string): string | null {
  const text = label.trim();
  const named = /^div(?:ision)?\.?\s*(\d{1,2})\b/i.exec(text);
  if (named) return named[1].padStart(2, "0");
  const code = /^(\d{2})(?:\s?\d{2}\s?\d{2}\b|\d{3}\b|(?=[\s.\-–—:·|]|$))/.exec(text);
  return code && Number(code[1]) <= 49 ? code[1] : null;
}

/** A sheet as SheetJS reads it (XLSX.read), as the form's cells; `decode` is XLSX.utils.decode_cell. */
export function formSheetFrom(name: string, ws: Record<string, { v?: unknown; f?: string }>, decode: (ref: string) => { r: number; c: number }): FormSheet {
  return {
    name,
    cells: Object.keys(ws).filter(k => !k.startsWith("!")).map(ref => {
      const cell = ws[ref], at = decode(ref);
      return { row: at.r + 1, col: at.c + 1, text: typeof cell.v === "string" ? cell.v : null, number: typeof cell.v === "number" ? cell.v : null, formula: Boolean(cell.f) };
    }),
  };
}

const cellAt = (sheet: FormSheet) => {
  const map = new Map(sheet.cells.map(c => [`${c.row}:${c.col}`, c]));
  return (row: number, col: number) => map.get(`${row}:${col}`);
};

/** The form's lines for an amount column: the words left of it on each row (a code column and a description read as one). */
export function formLines(sheet: FormSheet, amountCol: number, headerRow: number | null): FormLine[] {
  const at = cellAt(sheet);
  const rows = [...new Set(sheet.cells.map(c => c.row))].filter(r => headerRow === null || r > headerRow).sort((a, b) => a - b);
  const lines: FormLine[] = [];
  for (const row of rows) {
    // Text only: a number left of the amount (an item number, a quantity) could pass for a division.
    const parts = sheet.cells.filter(c => c.row === row && c.col < amountCol && c.text?.trim()).sort((a, b) => a.col - b.col).map(c => c.text!.trim());
    const label = parts.join(" · ").replace(/\s+/g, " ").trim();
    if (!label || !/[A-Za-z]/.test(label)) continue;
    const amount = at(row, amountCol);
    lines.push({ row, label, amountRef: `${columnLetters(amountCol)}${row}`, current: amount?.number ?? null, formula: Boolean(amount?.formula), total: TOTAL_LABEL.test(label) });
  }
  return lines;
}

/** Where the form's lines and amounts are: the column with most words, the amount column beside it (by its heading). */
export function guessLayout(sheet: FormSheet): FormLayout {
  const at = cellAt(sheet);
  const cols = [...new Set(sheet.cells.map(c => c.col))].sort((a, b) => a - b);
  const textCount = (col: number) => sheet.cells.filter(c => c.col === col && c.text && /[A-Za-z]{3}/.test(c.text)).length;
  const labelCol = cols.slice(0, 6).reduce((best, col) => textCount(col) > textCount(best) ? col : best, cols[0] ?? 1);
  // A heading such as "Amount", "Budget" or "Total cost" in the first rows, right of the labels.
  let headerRow: number | null = null, amountCol: number | null = null;
  for (const c of [...sheet.cells].filter(c => c.row <= 30 && c.col > labelCol && c.text && AMOUNT_HEADER.test(c.text) && c.text.length <= 40).sort((a, b) => a.row - b.row || a.col - b.col)) {
    headerRow = c.row; amountCol = c.col; break;
  }
  if (amountCol === null) {
    // Else the first column right of the labels with numbers or room for them on the labelled rows.
    const labelled = [...new Set(sheet.cells.filter(c => c.col === labelCol && c.text).map(c => c.row))];
    const fit = (col: number) => labelled.filter(r => { const c = at(r, col); return !c || c.number !== null || c.formula; }).length + labelled.filter(r => at(r, col)?.number !== null && at(r, col)?.number !== undefined).length;
    const candidates = cols.filter(c => c > labelCol);
    amountCol = candidates.length ? candidates.reduce((best, col) => fit(col) > fit(best) ? col : best, candidates[0]) : labelCol + 1;
  }
  return { sheet: sheet.name, labelCol, amountCol, headerRow, lines: formLines(sheet, amountCol, headerRow) };
}

/** The budget's lines as figures: what the contractor carries (not the owner's), with an amount. */
export function budgetFigures(state: Pick<BudgetState, "lines">, use: "budget" | "forecast" = "budget"): Figure[] {
  return state.lines.filter(l => !l.byOwner).map(l => ({
    id: l.id, label: l.description, indirect: l.classification === "indirect",
    division: l.csiCode && /^\d{2}/.test(l.csiCode.trim()) ? l.csiCode.trim().slice(0, 2) : null,
    amount: use === "forecast" ? (l.forecast ?? l.budget) : l.budget,
  })).filter(f => f.amount !== 0);
}

const sum = (figures: Figure[]) => Math.round(figures.reduce((n, f) => n + f.amount, 0) * 100) / 100;

/**
 * Each fillable form line's amount: specific lines first (a named cost, then a shared word), so a division line only
 * takes the division's budget lines nobody took; each budget line is used once.
 */
export function fillForm(lines: readonly FormLine[], figures: readonly Figure[]): FormFill {
  const open = lines.filter(l => !l.formula && !l.total);
  const used = new Set<string>();
  const result = new Map<number, LineFill>();
  const take = (line: FormLine, found: Figure[], how: LineFill["how"]) => {
    const fresh = found.filter(f => !used.has(f.id));
    if (!fresh.length) return false;
    fresh.forEach(f => used.add(f.id));
    result.set(line.row, { row: line.row, figureIds: fresh.map(f => f.id), amount: sum(fresh), how });
    return true;
  };
  // 1. Named costs: general conditions, insurance, bonds, fee, contingency…
  for (const line of open) {
    if (formDivision(line.label) !== null && !COSTS.some(c => c.form.test(line.label))) continue;
    // "Insurance & Bonds" takes both.
    const costs = COSTS.filter(c => c.form.test(line.label));
    if (costs.length) take(line, figures.filter(f => costs.some(c => c.budget.test(f.label) || (c.name === "General conditions" && f.division === "01"))), "cost");
  }
  // 2. A word in common with a trade (a line with no division of its own).
  for (const line of open) {
    if (result.has(line.row) || formDivision(line.label) !== null) continue;
    const mine = withSameTrade(words(line.label));
    if (mine.size) take(line, figures.filter(f => !f.indirect && [...words(f.label)].some(w => mine.has(w))), "words");
  }
  // 3. A CSI division: what's left of it.
  for (const line of open) {
    if (result.has(line.row)) continue;
    const division = formDivision(line.label);
    if (division) take(line, figures.filter(f => f.division === division && !COSTS.some(c => c.budget.test(f.label))), "division");
  }
  const fills = lines.map(l => result.get(l.row) ?? { row: l.row, figureIds: [], amount: null, how: null });
  return { fills, unplaced: figures.filter(f => !used.has(f.id)) };
}

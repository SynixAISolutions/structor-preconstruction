"use client";

import { useMemo, useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { budgetFigures, fillForm, formLines, formSheetFrom, guessLayout, type FormSheet } from "../../lib/budget-form";
import type { BudgetState } from "../../lib/budget";
import { XlsxFillError, columnLetters, fillWorkbook } from "../../lib/xlsx-fill";
import { Badge, Button, Panel, usd } from "./shared";
import "./budget-form-fill.css";

type Loaded = { name: string; bytes: Uint8Array; sheets: FormSheet[] };
const parseMoney = (text: string) => { const clean = text.replace(/[$,\s]/g, ""); return clean ? Number(clean) : null; };

/**
 * The owner's budget form, filled from the budget (Marcel's Features 36): choose the client's own Excel form, check
 * the amount Structor puts on each of its lines, and download the form filled in, its own formatting and formulas kept.
 * The file stays in this browser; nothing is uploaded or read by the AI.
 */
export function BudgetFormFill({ budget, notify }: { budget: Pick<BudgetState, "lines">; notify: (message: string) => void }) {
  const [file, setFile] = useState<Loaded | null>(null);
  const [sheetName, setSheetName] = useState("");
  const [amountCol, setAmountCol] = useState<number | null>(null);
  const [use, setUse] = useState<"budget" | "forecast">("budget");
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [error, setError] = useState("");

  async function open(chosen: File | undefined) {
    if (!chosen) return;
    setError("");
    if (!/\.xlsx$/i.test(chosen.name)) { setError("Choose the form as an Excel workbook (.xlsx). An older .xls form can be saved as .xlsx from Excel first."); return; }
    const bytes = new Uint8Array(await chosen.arrayBuffer());
    const XLSX = await import("xlsx");
    let book;
    try { book = XLSX.read(bytes); } catch { setError("This file can't be read as an Excel workbook."); return; }
    const sheets = book.SheetNames.map(name => formSheetFrom(name, book.Sheets[name] as Record<string, { v?: unknown; f?: string }>, XLSX.utils.decode_cell));
    const best = [...sheets].sort((a, b) => guessLayout(b).lines.length - guessLayout(a).lines.length)[0];
    setFile({ name: chosen.name, bytes, sheets });
    setSheetName(best?.name ?? "");
    setAmountCol(null);
    setTyped({});
  }

  const sheet = file?.sheets.find(s => s.name === sheetName) ?? null;
  const guessed = useMemo(() => sheet ? guessLayout(sheet) : null, [sheet]);
  const column = amountCol ?? guessed?.amountCol ?? null;
  const lines = useMemo(() => sheet && guessed && column ? (column === guessed.amountCol ? guessed.lines : formLines(sheet, column, guessed.headerRow)) : [], [sheet, guessed, column]);
  const figures = useMemo(() => budgetFigures(budget, use), [budget, use]);
  const matched = useMemo(() => fillForm(lines, figures), [lines, figures]);
  const byId = new Map(figures.map(f => [f.id, f]));
  // The same budget line in several cost centers reads once, with how many.
  const named = (ids: string[]) => { const counts = new Map<string, number>(); for (const id of ids) { const label = byId.get(id)?.label ?? ""; counts.set(label, (counts.get(label) ?? 0) + 1); } return [...counts].map(([label, n]) => n > 1 ? `${label} ×${n}` : label).join(", "); };
  const unplacedByName = [...matched.unplaced.reduce((m, f) => m.set(f.label, (m.get(f.label) ?? 0) + f.amount), new Map<string, number>())];
  const fillOf = (row: number) => matched.fills.find(f => f.row === row);
  const amountOf = (row: number): number | null => typed[row] !== undefined ? parseMoney(typed[row]) : fillOf(row)?.amount ?? null;
  const fillable = lines.filter(l => !l.formula);
  const total = fillable.reduce((n, l) => n + (amountOf(l.row) ?? 0), 0);
  const unplacedTotal = matched.unplaced.reduce((n, f) => n + f.amount, 0);
  const columns = sheet ? [...new Set(sheet.cells.map(c => c.col))].filter(c => c > (guessed?.labelCol ?? 0)).sort((a, b) => a - b) : [];

  function download() {
    if (!file || !sheet) return;
    const bad = fillable.find(l => typed[l.row] !== undefined && typed[l.row].trim() && !Number.isFinite(parseMoney(typed[l.row]) ?? Number.NaN));
    if (bad) { setError(`Row ${bad.row}, ${bad.label}: enter the amount in dollars.`); return; }
    try {
      const cells = fillable.map(l => ({ ref: l.amountRef, value: amountOf(l.row) })).filter((c): c is { ref: string; value: number } => c.value !== null);
      const result = fillWorkbook(file.bytes, sheet.name, cells);
      const url = URL.createObjectURL(new Blob([result.bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const link = document.createElement("a");
      link.href = url; link.download = `${file.name.replace(/\.xlsx$/i, "")} (filled).xlsx`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setError("");
      notify(`${result.written.length} amount${result.written.length === 1 ? "" : "s"} written into ${file.name}${result.skipped.length ? `; ${result.skipped.length} left alone (formulas)` : ""}. Check it in Excel before sending it.`);
    } catch (e) { if (e instanceof XlsxFillError) setError(e.message); else throw e; }
  }

  return <Panel title="Owner's budget form" subtitle="Fill the client's own Excel budget form from this budget: each of its lines gets the amount for its division, trade or cost; check them, then download the form. Its formatting, formulas and totals stay as the client made them."
    action={<label className="ui-btn secondary budget-form-pick"><Upload size={15}/>{file ? "Choose another form" : "Choose the owner's form (.xlsx)"}<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={event => { void open(event.target.files?.[0]); event.target.value = ""; }}/></label>}>
    {error && <p className="budget-form-error" role="alert">{error}</p>}
    {!file ? <div className="budget-form-empty"><FileSpreadsheet size={28}/><p>Choose the form the client asked you to fill in. It stays in this browser: nothing is uploaded, and the AI doesn&apos;t read it.</p></div> : <>
      <div className="budget-form-controls">
        <strong>{file.name}</strong>
        {file.sheets.length > 1 && <label>Sheet <select value={sheetName} onChange={event => { setSheetName(event.target.value); setAmountCol(null); setTyped({}); }}>{file.sheets.map(s => <option key={s.name} value={s.name}>{s.name}</option>)}</select></label>}
        {columns.length > 0 && <label>Amounts in column <select value={column ?? ""} onChange={event => { setAmountCol(Number(event.target.value)); setTyped({}); }}>{columns.map(c => <option key={c} value={c}>{columnLetters(c)}</option>)}</select></label>}
        <label>Fill with <select value={use} onChange={event => { setUse(event.target.value as "budget" | "forecast"); setTyped({}); }}><option value="budget">Budget</option><option value="forecast">Forecast</option></select></label>
      </div>
      {!lines.length ? <p className="budget-form-note">No lines found left of column {column ? columnLetters(column) : "?"}. Choose the column the amounts go in.</p> : <>
        <div className="ui-table-wrap"><table className="ui-table budget-form-table"><thead><tr><th>Row</th><th>The form&apos;s line</th><th>From the budget</th><th>Amount</th></tr></thead><tbody>
          {lines.map(l => { const fill = fillOf(l.row); return <tr key={l.row} className={l.formula ? "budget-form-formula" : ""}>
            <td>{l.amountRef}</td><td>{l.label}</td>
            <td>{l.formula ? <Badge>{l.total ? "The form's total" : "A formula"}: left as it is</Badge> : fill?.figureIds.length ? <span className="budget-form-from">{named(fill.figureIds)}<small>{fill.how === "division" ? "by its division" : fill.how === "cost" ? "by name" : "by trade"}</small></span> : <span className="budget-form-none">Nothing matched: type an amount, or leave it blank</span>}</td>
            <td>{l.formula ? "—" : <input className="budget-form-amount" aria-label={`Amount for ${l.label}`} inputMode="decimal" value={typed[l.row] ?? (fill?.amount ?? "").toString()} placeholder="Blank" onChange={event => { const value = event.target.value; setTyped(t => ({ ...t, [l.row]: value })); }}/>}</td>
          </tr>; })}
        </tbody></table></div>
        <div className="budget-form-foot">
          <span>Filled: <strong>{usd(total)}</strong> on {fillable.filter(l => amountOf(l.row) !== null).length} lines</span>
          <Button variant="primary" onClick={download}><Download size={15}/>Download the filled form</Button>
        </div>
        {matched.unplaced.length > 0 && <div className="budget-form-unplaced"><strong>Not on the form, {usd(unplacedTotal)}:</strong> {unplacedByName.map(([label, amount]) => `${label} ${usd(amount)}`).join(" · ")}. Add them to a line&apos;s amount if the form has a place for them.</div>}
      </>}
    </>}
  </Panel>;
}

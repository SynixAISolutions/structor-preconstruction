"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import type { Procurement } from "../../lib/procurement";
import { displayDate, downloadText } from "../../lib/format";
import { safeFileName, scopeExportFileName, scopeExportSheets, scopeWorkbook, tradeScopes } from "../../lib/scope-export";
import { levelingFileName, levelingSheets, levelingWorkbook } from "../../lib/leveling-sheet";
import { useLocalDraft } from "../../lib/use-local-draft";
import { REMOVED_COMPANIES_KEY, withStartingCompanies } from "../../lib/directory";
import { initialBidders, type Bidder } from "../../lib/data/commercial";
import { initialSpecSections } from "../../lib/data/preconstruction";
import { Button, Modal } from "./shared";

type Format = "excel" | "leveling" | "pdf" | "pdf-each" | "bid-form";

/**
 * Export in Scopes & bid forms (Marcel's issues log, item 20): asks which trades, which scope and which format, then
 * saves an Excel workbook with a tab per trade (lib/scope-export), one PDF with each trade from a new page, or a PDF
 * per trade in a .zip (lib/scope-pdf), each holding what that trade shows. Or the contractor's own leveling sheet (Marcel,
 * 4 Dec: "exports should use the company's own leveling sheet format"): MCN's bid sheet layout, a tab per trade with
 * its invited companies across the top (lib/leveling-sheet).
 */
export function ScopeExportButton({ state, projectName, notify }: { state: Procurement; projectName: string; notify: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [general, setGeneral] = useState(true);
  const [detailed, setDetailed] = useState(true);
  const [format, setFormat] = useState<Format>("excel");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedDirectory] = useLocalDraft<Bidder[]>("directory", initialBidders);
  const [removedCompanies] = useLocalDraft<string[]>(REMOVED_COMPANIES_KEY, []);
  const [specSections] = useLocalDraft("specification-sections", initialSpecSections);
  const all = state.packages.map(p => p.id);
  const start = () => { setChosen(all); setError(""); setOpen(true); };
  const trades = (n: number) => `${n} trade${n === 1 ? "" : "s"}`;
  async function save() {
    setBusy(true); setError("");
    try {
      const choice = { packageIds: chosen, general, detailed };
      const today = new Date().toISOString().slice(0, 10), options = { projectName, exportedAt: displayDate(today) };
      if (format === "bid-form") {
        // The trades' bid forms for subcontractors to fill in (lib/bid-form-pdf): one PDF, or a PDF each in a .zip.
        const { bidFormSheet, bidFormPdf, bidFormFileName } = await import("../../lib/bid-form-pdf");
        const forms = chosen.map(id => bidFormSheet(state, id));
        const pdfOptions = { projectName, exportedAt: displayDate(today), dateLabel: displayDate };
        if (forms.length === 1) downloadText(bidFormFileName(projectName, forms[0]), await bidFormPdf(forms, pdfOptions) as Uint8Array<ArrayBuffer>, "application/pdf");
        else {
          const { zipSync } = await import("fflate");
          const files: Record<string, Uint8Array> = {};
          for (const form of forms) files[bidFormFileName(projectName, form)] = await bidFormPdf([form], pdfOptions);
          downloadText(scopeExportFileName(projectName, today, "zip"), zipSync(files) as Uint8Array<ArrayBuffer>, "application/zip");
        }
        notify(`Exported ${trades(forms.length)} as bid forms for subcontractors${forms.length > 1 ? ", a PDF each, in one .zip" : ""}.`);
      } else if (format === "leveling") {
        const directory = withStartingCompanies(savedDirectory, removedCompanies);
        const sheets = levelingSheets(state, chosen, {
          projectName, estimator: "", general, detailed,
          bidder: id => { const b = directory.find(c => c.id === id); return b ? { company: b.company, name: b.name, email: b.email } : null; },
          sectionTitle: code => specSections.find(s => s.id === code)?.title ?? "",
        });
        const XLSX = await import("xlsx");
        XLSX.writeFile(levelingWorkbook(sheets, XLSX), levelingFileName(projectName, today));
        notify(`Exported ${trades(chosen.length)} to your leveling sheet, one tab each.`);
      } else if (format === "excel") {
        const sheets = scopeExportSheets(state, choice, projectName);
        const XLSX = await import("xlsx");
        XLSX.writeFile(scopeWorkbook(sheets, XLSX), scopeExportFileName(projectName, today, "xlsx"));
        notify(`Exported ${trades(chosen.length)} to Excel, one tab each.`);
      } else {
        const scopes = tradeScopes(state, choice);
        const { scopePdf, scopePdfsByTrade } = await import("../../lib/scope-pdf");
        if (format === "pdf-each" && scopes.length > 1) {
          const files = await scopePdfsByTrade(scopes, options);
          const { zipSync } = await import("fflate");
          downloadText(scopeExportFileName(projectName, today, "zip"), zipSync(Object.fromEntries(files.map(f => [f.name, f.bytes]))) as Uint8Array<ArrayBuffer>, "application/zip");
          notify(`Exported ${trades(scopes.length)}, a PDF each, in one .zip.`);
        } else {
          const name = scopes.length === 1 ? `${safeFileName(`${projectName} ${scopes[0].code} ${scopes[0].trade} scope ${today}`)}.pdf` : scopeExportFileName(projectName, today, "pdf");
          downloadText(name, await scopePdf(scopes, { ...options, summary: scopes.length > 1 }) as Uint8Array<ArrayBuffer>, "application/pdf");
          notify(`Exported ${trades(scopes.length)} to PDF${scopes.length > 1 ? ", each from a new page" : ""}.`);
        }
      }
      setOpen(false);
    } catch (e) { setError(e instanceof Error ? e.message : "The scopes couldn't be exported."); }
    setBusy(false);
  }
  const toggle = (id: string, on: boolean) => setChosen(current => on ? [...current, id] : current.filter(x => x !== id));
  const label = format === "excel" || format === "leveling" ? "Excel" : format === "pdf-each" && chosen.length > 1 ? "PDFs" : "PDF";
  return <>
    <Button onClick={start}><Download size={16}/>Export</Button>
    {open && <Modal title="Export scopes" subtitle="The scope as each trade shows it, for the trades you choose, as Excel or PDF." onClose={() => { if (!busy) setOpen(false); }}>
      <form className="scope-export" onSubmit={e => { e.preventDefault(); void save(); }}>
        <fieldset><legend>What to include</legend>
          <label><input type="checkbox" checked={general} onChange={e => setGeneral(e.target.checked)}/> Headings: the grouped lines each trade's detailed scope sits under</label>
          <label><input type="checkbox" checked={detailed} onChange={e => setDetailed(e.target.checked)}/> Detailed scope: every bid-form line, with the lines that apply to every trade</label>
        </fieldset>
        <fieldset><legend>Trades · {chosen.length} of {all.length}</legend>
          <div className="scope-export-quick"><button type="button" onClick={() => setChosen(all)}>Select all</button><button type="button" onClick={() => setChosen([])}>Clear</button></div>
          <div className="scope-export-trades">{state.packages.map(pkg => <label key={pkg.id}><input type="checkbox" checked={chosen.includes(pkg.id)} onChange={e => toggle(pkg.id, e.target.checked)}/> <span>{pkg.code} · {pkg.name}</span></label>)}</div>
        </fieldset>
        <fieldset><legend>Format</legend>
          <label><input type="radio" name="scope-export-format" checked={format === "excel"} onChange={() => setFormat("excel")}/> Excel workbook: a Summary tab, then a tab per trade</label>
          <label><input type="radio" name="scope-export-format" checked={format === "leveling"} onChange={() => setFormat("leveling")}/> Leveling sheet: your bid sheet's layout, a tab per trade with Sections 1 to 3, the headings over their lines, and a column block for each invited company</label>
          <label><input type="radio" name="scope-export-format" checked={format === "pdf"} onChange={() => setFormat("pdf")}/> PDF: one file, each trade from a new page</label>
          <label><input type="radio" name="scope-export-format" checked={format === "bid-form"} onChange={() => setFormat("bid-form")}/> Bid form for subcontractors: a PDF each trade's subcontractors fill in, every line with Included Yes / No and notes, then their base bid and signature</label>
          <label><input type="radio" name="scope-export-format" checked={format === "pdf-each"} onChange={() => setFormat("pdf-each")}/> PDF per trade: a separate PDF for each trade, ready to send to its subcontractors, in one .zip</label>
        </fieldset>
        {error && <p role="alert" className="scope-export-error">{error}</p>}
        <div className="proc-form-actions"><Button onClick={() => setOpen(false)} disabled={busy}>Cancel</Button><Button type="submit" variant="primary" disabled={busy || !chosen.length || (format !== "bid-form" && !general && !detailed)}><Download size={15}/>{busy ? "Exporting…" : `Export ${trades(chosen.length)} as ${label}`}</Button></div>
      </form>
    </Modal>}
  </>;
}

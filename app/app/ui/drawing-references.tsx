"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Map as MapIcon } from "lucide-react";
import { byDiscipline } from "../../lib/drawing-references";
import { useProjectDocuments } from "../../lib/project-files-client";
import type { TradePackage } from "../../lib/procurement";
import { useDrawingReferences } from "../../lib/use-drawing-references";
import { ocrScannedSheets, stopSheetOcr, useSheetOcr } from "../../lib/sheet-text-ocr";
import { stopReferences, useReferenceRun } from "../../lib/sheet-reference-client";
import { CONFIRM_ABOVE, dollars, estimateCost } from "../../lib/ai-cost";
import { useAiReader } from "../../lib/ai-reader-client";
import { StoredDocumentViewer, type MarkLayer } from "./project-file-viewer";
import { Button, Modal } from "./shared";
import { AI_DETAILS, costNote } from "../../lib/clean-demo";

/**
 * Reading the drawings for every trade, said once at the top of Scopes & bid forms (Marcel, 7 Dec: "new sheets found, not
 * read for scopes yet" showed in every trade he opened, and confused him; it is about the whole set, not one trade): the
 * AI reading every sheet as it runs, the offer to read them (again, after sheets were added), and scanned sheets with no
 * text. Nothing shows once every sheet is read on the drawings as they are now.
 */
export function DrawingReadNotice({ packages }: { packages: TradePackage[] }) {
  const { ready, error, sheets, searchable, ai, findWithAi, aiWork } = useDrawingReferences(packages);
  const aiRun = useReferenceRun();
  const reader = useAiReader();
  // Claude costs money per page: the button says about how much before it runs (Danial, 28 Oct).
  const estimate = reader?.reader === "claude" ? estimateCost(reader.model, aiWork) : null;
  const [confirming, setConfirming] = useState(false);
  const askFirst = () => { if (estimate !== null && estimate > CONFIRM_ABOVE) setConfirming(true); else findWithAi(); };
  const { documents } = useProjectDocuments();
  const ocr = useSheetOcr();
  if (!ready || error || !sheets) return null;
  const unsearched = sheets - searchable;
  const read = !!ai && ai.read > 0;
  const failed = aiRun.failed.length > 0 ? aiRun.failed : ai?.failed ?? [];
  const when = ai ? new Date(ai.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  const offer = searchable > 0 && (aiRun.running || !read || !ai!.current || failed.length > 0);
  const scanned = ocr.running || unsearched > 0 || ocr.failed.length > 0;
  if (!offer && !scanned) return null;
  return <section className="pkg-drawing-refs pkg-drawing-notice" aria-label="Reading the drawings for every trade">
    {offer && <p className="pkg-drawing-ocr" role="status">
      {aiRun.running
        ? <>Structor AI is reading every sheet for every trade: request {Math.min(aiRun.done + 1, aiRun.total)} of {aiRun.total}{costNote(aiRun.cost ? `, ${dollars(aiRun.cost)} so far` : "")}. Stay on this page until it finishes: leaving it stops the reading. <Button onClick={stopReferences}>Stop</Button></>
        : <>{!read ? "Each trade's sheets are found by printed CSI numbers and section titles only, until Structor AI reads every sheet. "
          : !ai!.current ? `${ai!.newSheets ? `${ai!.newSheets} sheet${ai!.newSheets === 1 ? " was" : "s were"} added to the drawings` : "The drawings changed"} after Structor AI read every sheet for the trades on ${when}, so no trade has ${ai!.newSheets === 1 ? "its" : "their"} notes yet. `
          : ""}{read && ai!.current ? costNote(ai!.cost ? `That reading cost ${dollars(ai!.cost)}. ` : "") : ""}{confirming
          ? <>{AI_DETAILS ? `This reading costs about ${dollars(estimate ?? 0)} of Claude credits.` : "Structor AI will read every sheet. It takes a few minutes."} <Button onClick={() => setConfirming(false)}>Cancel</Button> <Button onClick={() => { setConfirming(false); findWithAi(); }}>Yes, read the sheets</Button></>
          : <Button onClick={askFirst}>{!read ? "Find every trade on the drawings with AI" : !ai!.current ? "Read the sheets for every trade" : "Read the sheets again"}{costNote(estimate !== null ? ` (about ${dollars(estimate)}, ${aiWork.requests} requests)` : "")}</Button>}{failed.length > 0 && ` Not read: ${failed.slice(0, 3).join("; ")}.`}</>}
    </p>}
    {scanned && <p className="pkg-drawing-ocr" role="status">
      {ocr.running
        ? <>Reading scanned sheet {ocr.sheet} ({Math.min(ocr.done + 1, ocr.total)} of {ocr.total}){ocr.part ? `, part ${ocr.part.done + 1} of ${ocr.part.total}` : ""}. Each sheet is saved as soon as it is read; stay on this page until it finishes. <Button onClick={stopSheetOcr}>Stop</Button></>
        : <>{unsearched > 0 && <>{unsearched} scanned sheet{unsearched === 1 ? " has" : "s have"} no text to search. Structor can read {unsearched === 1 ? "it" : "them"} once with OCR in this tab (about a minute a sheet) and save the text for everyone. <Button onClick={() => void ocrScannedSheets(documents)}>Make {unsearched === 1 ? "it" : "them"} searchable</Button></>}{ocr.saved > 0 && ` ${ocr.saved} sheet${ocr.saved === 1 ? "" : "s"} made searchable.`}{ocr.failed.length > 0 && ` Not read: ${ocr.failed.join("; ")}.`}</>}
    </p>}
  </section>;
}

/**
 * Where a trade is on the drawings, grouped by discipline as Wyre lists them: the lines the AI found on every
 * sheet (lib/sheet-reference-client), or, until it has read them, the printed CSI numbers and section titles
 * (lib/drawing-references). A sheet opens on the trade's printed lines, highlighted green; "Highlight all
 * packages" adds every other trade's lines on that sheet in its own colour. Reading the sheets is offered once for every
 * trade, above them (DrawingReadNotice).
 */
export function PackageDrawingReferences({ pkg, packages, colors }: { pkg: TradePackage; packages: TradePackage[]; colors: Map<string, string> }) {
  const { ready, error, sheets, searchable, referencesFor, ai } = useDrawingReferences(packages);
  const { documents } = useProjectDocuments();
  const [index, setIndex] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  if (ready && !sheets) return null;
  const refs = ready ? referencesFor(pkg.id) : [];
  const open = index === null ? null : refs[index] ?? null;
  const doc = open ? documents.find(d => d.id === open.docId) : undefined;
  const layers: MarkLayer[] = open && all ? packages.filter(p => p.id !== pkg.id).map(p => ({ key: p.id, label: p.name, color: colors.get(p.id) ?? "#657eae", quotes: referencesFor(p.id).find(r => r.docId === open.docId && r.page === open.page)?.lines ?? [] })).filter(l => l.quotes.length) : [];
  const byAi = !!ai && ai.packages.includes(pkg.id) && ai.read > 0;
  const when = ai ? new Date(ai.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  return <section className="pkg-drawing-refs" aria-label={`${pkg.name} on the drawings`}>
    <header><MapIcon size={14}/><strong>On the drawings</strong>
      <small role="status">{!ready ? "Loading the printed text of every sheet…" : error || (byAi
        ? `${refs.length ? `${refs.length} sheet${refs.length === 1 ? "" : "s"}` : "No sheets"}, found by ${AI_DETAILS ? `the AI (${ai!.model})` : "Structor AI"} reading ${ai!.read} sheets on ${when}${ai!.current ? "" : ", before the newest sheets"}`
        : refs.length ? `${refs.length} sheet${refs.length === 1 ? "" : "s"} print this package's CSI numbers or section titles` : `Not in the printed text of the ${searchable} searchable sheets`)}</small>
    </header>
    {refs.length > 0 && <div className="pkg-drawing-groups">{byDiscipline(refs).map(g => <details key={g.discipline}>
      <summary>{g.discipline} ({g.refs.length})</summary>
      <div className="pkg-drawing-chips">{g.refs.map(r => <button key={`${r.docId}:${r.page}`} type="button" className="pkg-source-chip" title={r.lines.slice(0, 3).join(" · ")} onClick={() => setIndex(refs.indexOf(r))}>{r.sheet}{r.title ? ` · ${r.title}` : ""}</button>)}</div>
    </details>)}</div>}
    {open && <Modal title={`${open.sheet}${open.title ? ` · ${open.title}` : ""}`} subtitle={`${pkg.name} · ${open.lines.length} printed line${open.lines.length === 1 ? "" : "s"} on this sheet`} wide onClose={() => setIndex(null)}>
      <div className="pkg-drawing-bar">
        <span className="stored-viewer-pages"><button className="ui-icon-btn" aria-label="Previous sheet" disabled={index === 0} onClick={() => setIndex(i => (i ?? 1) - 1)}><ChevronLeft size={16}/></button><span>{(index ?? 0) + 1} / {refs.length} sheets</span><button className="ui-icon-btn" aria-label="Next sheet" disabled={index === refs.length - 1} onClick={() => setIndex(i => (i ?? 0) + 1)}><ChevronRight size={16}/></button></span>
        <label><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)}/> Highlight all packages on this sheet</label>
      </div>
      {all && <p className="pkg-drawing-legend">{layers.length ? layers.map(l => <span key={l.key}><i style={{ background: l.color }}/>{l.label}</span>) : "No other package's words are printed on this sheet."}<span><i className="selected"/>{pkg.name}</span></p>}
      {doc ? <StoredDocumentViewer key={`${open.docId}:${open.page}`} doc={doc} page={open.page} onPageChange={() => {}} range={{ first: open.page, last: open.page }} highlight={open.lines} layers={all ? layers : undefined}/> : <p role="alert">This drawing set is no longer in Project files.</p>}
    </Modal>}
  </section>;
}

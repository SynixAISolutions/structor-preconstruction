"use client";

import { useState } from "react";
import { useProjectDocuments } from "../../lib/project-files-client";
import type { TradePackage } from "../../lib/procurement";
import { useDrawingReferences } from "../../lib/use-drawing-references";
import { ocrScannedSheets, stopSheetOcr, useSheetOcr } from "../../lib/sheet-text-ocr";
import { stopReferences, useReferenceRun } from "../../lib/sheet-reference-client";
import { CONFIRM_ABOVE, dollars, estimateCost } from "../../lib/ai-cost";
import { useAiReader } from "../../lib/ai-reader-client";
import { Button } from "./shared";
import { AI_DETAILS, costNote } from "../../lib/clean-demo";

/**
 * Reading the drawings for every trade, said once at the top of Scopes & bid forms (Marcel, 7 Dec: "new sheets found, not
 * read for scopes yet" showed in every trade he opened, and confused him; it is about the whole set, not one trade): the
 * AI reading every sheet as it runs, the offer to read them (again, after sheets were added), and scanned sheets with no
 * text. Nothing shows once every sheet is read on the drawings as they are now. Each trade's own list of sheets is in
 * Drawing Flip's "Step through a trade" (Danial, 9 Dec: the per-trade "On the drawings" panel here repeated it in every trade).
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
        : <>{unsearched > 0 && <>{unsearched} scanned sheet{unsearched === 1 ? " has" : "s have"} no text to search. Structor can read {unsearched === 1 ? "it" : "them"} once with OCR on the server and save the text for everyone. <Button onClick={() => void ocrScannedSheets(documents)}>Make {unsearched === 1 ? "it" : "them"} searchable</Button></>}{ocr.saved > 0 && ` ${ocr.saved} sheet${ocr.saved === 1 ? "" : "s"} made searchable.`}{ocr.failed.length > 0 && ` Not read: ${ocr.failed.join("; ")}.`}</>}
    </p>}
  </section>;
}

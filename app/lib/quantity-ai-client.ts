"use client";

// Runs the AI quantity pass for one trade (lib/quantity-ai). Each planned sheet is drawn on the server and its text read
// from Project files (lib/project-files-client: an AI's sheets are never drawn in the estimator's tab, 8 Dec), one
// request per sheet, or per part of a sheet carrying more lines than one request takes, a few at a time in the tab's
// AI pool. What comes back is proposals; applyAiQuantities puts them on the lines, Not checked.

import type { Dropped } from "./ai-jobs";
import { quantitySheetId, type QuantityItem, type QuantityProposal, type SheetQuantity } from "./quantity-ai";
import type { RegisterRow } from "./project-files";

/** `read`: the sheets read without failing (quantitySheetId), so the next run goes on to others. */
export type QuantityRun = { proposals: QuantityProposal[]; dropped: Dropped[]; failures: { sheet: string; error: string }[]; cost: number | null; read: string[] };
/** Requests sent at once: a sheet drawn on the server takes a few seconds, its reading a few more. */
export const QUANTITY_AT_ONCE = 3;

export async function findQuantities(args: {
  pkg: { id: string; name: string; code: string };
  plan: { row: RegisterRow; items: QuantityItem[] }[];
  signal?: AbortSignal; onProgress?: (done: number, total: number, reading: string) => void;
}): Promise<QuantityRun> {
  const { renderStoredPage, readStoredText } = await import("./project-files-client");
  const { aiJob } = await import("./ai-more-client");
  const { inAiPool } = await import("./ai-pool");
  const run: QuantityRun = { proposals: [], dropped: [], failures: [], cost: null, read: [] };
  const failed = new Set<string>(), read = new Set<string>();
  let next = 0, done = 0;
  const work = async () => {
    for (let i = next++; i < args.plan.length && !args.signal?.aborted; i = next++) {
      const { row, items } = args.plan[i], id = quantitySheetId(row);
      args.onProgress?.(done, args.plan.length, row.sheet);
      try {
        const [{ image }, text] = await Promise.all([
          renderStoredPage(row.doc, row.page, 2000, true),
          readStoredText(row.doc, { first: row.page, last: row.page }).then(p => p.find(x => x.page === row.page)?.text ?? "").catch(() => ""),
        ]);
        const result = await inAiPool(() => aiJob<{ sheet: string; quantities: SheetQuantity[]; dropped: Dropped[]; cost?: number | null }>("scope-quantities",
          { pkg: args.pkg, document: row.doc.name, sheet: row.sheet, page: row.page, text: text.slice(0, 60_000), image, items }, args.signal));
        run.proposals.push(...result.quantities.map(q => ({ ...q, document: row.doc.name, page: row.page, sheet: result.sheet || row.sheet })));
        run.dropped.push(...result.dropped.map(d => ({ ...d, what: `${row.sheet}: ${d.what}` })));
        if (typeof result.cost === "number") run.cost = (run.cost ?? 0) + result.cost;
        read.add(id);
      } catch (error) {
        if (args.signal?.aborted) break;
        failed.add(id);
        if (!run.failures.some(f => f.sheet === row.sheet)) run.failures.push({ sheet: row.sheet, error: error instanceof Error ? error.message : String(error) });
      }
      done++;
      args.onProgress?.(done, args.plan.length, row.sheet);
    }
  };
  await Promise.all(Array.from({ length: Math.min(QUANTITY_AT_ONCE, args.plan.length) }, work));
  // A sheet asked in parts counts as read only when every part came back.
  run.read = [...read].filter(id => !failed.has(id));
  return run;
}

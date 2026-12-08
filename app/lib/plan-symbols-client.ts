"use client";

// The drawing set's symbol legends for the schematic model (lib/plan-symbols): the sheets whose titles name symbols, legends
// or abbreviations, each read for its vector lines and printed words the way a floor plan is. No AI, so no credits.

import { legendSymbols, mergeLegends, symbolLegendSheets, type LegendSymbol } from "./plan-symbols";
import type { RegisterRow } from "./project-files";
import { readPageDrawing } from "./project-files-client";
import { pageTextBoxes } from "./text-anchor";

/** Every symbol type the set's legend sheets define, first sheet first. A sheet that can't be read is a warning, not a failure. */
export async function readSymbolLegends(register: RegisterRow[], warnings: string[], signal?: AbortSignal, onProgress?: (text: string) => void): Promise<LegendSymbol[]> {
  let legend: LegendSymbol[] = [];
  for (const row of symbolLegendSheets(register)) {
    signal?.throwIfAborted();
    onProgress?.(`Reading the symbol legend on ${row.sheet}…`);
    try {
      // Read on the server (9 Dec; in this tab before).
      const { view, items, segments, curves, fills } = await readPageDrawing(row.doc, row.page);
      signal?.throwIfAborted();
      const boxes = pageTextBoxes(items, view);
      legend = mergeLegends(legend, legendSymbols(boxes, { segments, curves, fills }, { width: view.width, height: view.height }, { documentId: row.doc.id, sheet: row.sheet, page: row.page }));
    } catch (error) {
      if (signal?.aborted) throw error;
      warnings.push(`${row.sheet}: the symbol legend could not be read.`);
    }
  }
  return legend;
}

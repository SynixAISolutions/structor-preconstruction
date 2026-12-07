"use client";

// The drawing set's symbol legends for the schematic model (lib/plan-symbols): the sheets whose titles name symbols, legends
// or abbreviations, each read for its vector lines and printed words the way a floor plan is. No AI, so no credits.

import type { PDFPageProxy } from "pdfjs-dist";
import { pageTurn } from "./page-turns";
import { vectorsFromOperators } from "./plan-vectors";
import { legendSymbols, mergeLegends, symbolLegendSheets, type LegendSymbol } from "./plan-symbols";
import type { RegisterRow } from "./project-files";
import { openStoredPdf } from "./project-files-client";
import { pageTextBoxes } from "./text-anchor";

/** Every symbol type the set's legend sheets define, first sheet first. A sheet that can't be read is a warning, not a failure. */
export async function readSymbolLegends(register: RegisterRow[], warnings: string[], signal?: AbortSignal, onProgress?: (text: string) => void): Promise<LegendSymbol[]> {
  let legend: LegendSymbol[] = [];
  for (const row of symbolLegendSheets(register)) {
    signal?.throwIfAborted();
    onProgress?.(`Reading the symbol legend on ${row.sheet}…`);
    try {
      const [pdfjs, pdf] = await Promise.all([import("pdfjs-dist"), openStoredPdf(row.doc)]);
      const page: PDFPageProxy = await pdf.getPage(row.page), view = page.getViewport({ scale: 1 });
      const { items } = await pageTurn(() => page.getTextContent(), true);
      const drawing = vectorsFromOperators(await pageTurn(() => page.getOperatorList(), true), pdfjs.OPS as unknown as Record<string, number>, view.transform);
      signal?.throwIfAborted();
      const boxes = pageTextBoxes(items.filter(item => "str" in item), view);
      legend = mergeLegends(legend, legendSymbols(boxes, drawing, { width: view.width, height: view.height }, { documentId: row.doc.id, sheet: row.sheet, page: row.page }));
    } catch (error) {
      if (signal?.aborted) throw error;
      warnings.push(`${row.sheet}: the symbol legend could not be read.`);
    }
  }
  return legend;
}

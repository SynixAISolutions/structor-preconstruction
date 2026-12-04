"use client";

// Reads a project's facade from its exterior elevation sheets in the browser (Marcel, 4 Dec 2026, item 4): the AI finds
// each sheet's elevation views and legend, then reads each view's level lines and material notes; the views are drawn and
// split into areas by lib/facade-reading. About two AI readings per view (Haiku), a cent or two per sheet.

import type { PDFPageProxy } from "pdfjs-dist";
import { aiJob } from "./ai-more-client";
import type { ElevationLegendRead, ElevationLevelRead, ElevationNoteRead, ElevationViewRead } from "./ai-jobs-more";
import { drawingTextRuns } from "./drawing-dimensions";
import { exteriorElevationSheets, separateViews, type FacadeElevation, type FacadeMaterial, type FacadeReading, type OpeningType } from "./facade-materials";
import { pieceKind } from "./facade-pieces";
import { readElevationView } from "./facade-reading";
import { hatchOf, type Hatch } from "./facade-regions";
import { textLegend, viewTextTags } from "./facade-text-tags";
import { legendTypeSizes, typeKey } from "./facade-window-types";
import { glazingDetailSheets, printedGlazingElevations, printedWindowSizes } from "./glazing-detail-references";
import { pageTurn } from "./page-turns";
import { vectorsFromOperators } from "./plan-vectors";
import { drawingRegister, type StoredDocument } from "./project-files";
import { openStoredPdf, readPageTextBoxes, renderStoredGray, renderStoredPage, renderStoredRegion } from "./project-files-client";
import { feetPerInch, type SchematicModel } from "./schematic-model";
import { pageTextBoxes } from "./text-anchor";

type Box = [number, number, number, number];
/** The most pixels a view is drawn at for reading (8 million: 2626's tallest elevation at 2 pixels a point is 7.9). */
const MAX_PIXELS = 8_000_000;
/** A view wider than this (width / height) is read by the AI in parts, so its notes stay legible. */
const WIDE = 2.2;

/** The pieces of a view the AI reads, as page fractions: the whole view, or overlapping parts of a wide one. */
export function noteTiles(view: Box, page: { width: number; height: number }): Box[] {
  const [x, y, w, h] = view, aspect = (w * page.width) / (h * page.height);
  if (aspect <= WIDE) return [view];
  const parts = Math.ceil(aspect / 1.8), overlap = .08 * w, width = (w + overlap * (parts - 1)) / parts;
  return Array.from({ length: parts }, (_, i) => [x + i * (width - overlap), y, width, h] as Box);
}

/** A point read on a part of a view, as a fraction of the whole view. */
const onView = (tile: Box, view: Box, [px, py]: [number, number]): [number, number] =>
  [(tile[0] + px * tile[2] - view[0]) / view[2], (tile[1] + py * tile[3] - view[1]) / view[3]];

/**
 * The facade of the project's model from its exterior elevations. `model` gives the floors the views' level lines are
 * matched to. Throws when no elevation sheet is uploaded; views that can't be read become warnings.
 */
export async function readFacade(args: { documents: StoredDocument[]; model: SchematicModel; signal?: AbortSignal; onProgress?: (text: string) => void }): Promise<FacadeReading> {
  const register = drawingRegister(args.documents);
  const sheets = exteriorElevationSheets(register);
  if (!sheets.length) throw new Error("No exterior elevation sheets were found. Upload the architectural drawings with the exterior elevations in Project files.");
  const modelLevels = args.model.levels.map(level => ({ order: level.order, elevation: level.elevation }));
  const materials: FacadeMaterial[] = [], elevations: FacadeElevation[] = [], warnings: string[] = [];
  let legend: ElevationLegendRead[] = [], cost = 0;
  const swatches: { tag: string; name: string; hatch: Hatch }[] = [];
  /** Hatches named on the views read so far, by material index: for the views read after them. */
  const exemplars: { material: number; hatch: Hatch }[] = [];
  const ask = async <T>(job: string, input: unknown): Promise<T> => {
    const read = await aiJob<T & { cost?: number }>(job, input, args.signal);
    cost += typeof read.cost === "number" ? read.cost : 0;
    return read;
  };
  for (const row of sheets) {
    args.signal?.throwIfAborted();
    args.onProgress?.(`Finding the elevations on ${row.sheet}…`);
    let views: ElevationViewRead[];
    try {
      const { image } = await renderStoredPage(row.doc, row.page, 1800, true);
      const read = await ask<{ views: ElevationViewRead[]; legend: ElevationLegendRead[] }>("elevation-views", { sheet: row.sheet, title: row.title, image });
      views = read.views;
      // Where the sheet has text, its legend comes from it: Haiku misreads codes (WD1 for WDS on 2626) and gives no swatch.
      const textBoxes = await pageTurn(() => readPageTextBoxes(row.doc, row.page), true).catch(() => []);
      const printed = textLegend(textBoxes, views.map(v => v.box));
      const sheetLegend: ElevationLegendRead[] = printed.length ? printed : read.legend;
      // Each legend swatch is measured once, at the views' resolution: the middle 70% of its box, clear of its outline.
      for (const entry of sheetLegend) {
        if (!entry.swatch || swatches.some(s => s.tag ? s.tag === entry.tag : s.name === entry.name)) continue;
        const [x0, y0, x1, y1] = entry.swatch, w = x1 - x0, h = y1 - y0;
        const sample = await renderStoredGray(row.doc, row.page, [x0 + .15 * w, y0 + .15 * h, .7 * w, .7 * h], 2, true).catch(() => null);
        if (sample) swatches.push({ tag: entry.tag, name: entry.name, hatch: hatchOf(sample) });
      }
      // One legend for the set: a sheet that repeats it adds nothing; a tag first seen here is added.
      legend = [...legend, ...sheetLegend.filter(entry => !legend.some(known => known.tag && known.tag === entry.tag || known.name === entry.name))];
    } catch (error) {
      if (args.signal?.aborted) throw error;
      warnings.push(`${row.sheet}: its elevation views could not be read.`);
      continue;
    }
    if (!views.length) { warnings.push(`${row.sheet}: no exterior elevation views were found on it.`); continue; }
    const pdfjs = await import("pdfjs-dist"), pdf = await openStoredPdf(row.doc), pdfPage: PDFPageProxy = await pdf.getPage(row.page);
    const viewport = pdfPage.getViewport({ scale: 1 }), page = { width: viewport.width, height: viewport.height };
    const operators = await pageTurn(() => pdfPage.getOperatorList(), true).catch(() => null);
    const vectors = operators ? vectorsFromOperators(operators, pdfjs.OPS as unknown as Record<string, number>, viewport.transform) : null;
    const strokes = vectors?.segments ?? [], fills = vectors?.fills ?? [];
    pdfPage.cleanup();
    const boxes = await pageTurn(() => readPageTextBoxes(row.doc, row.page), true).catch(() => []);
    const sheetScale = views.map(v => feetPerInch(v.scale)).find(scale => scale) ?? null;
    const padded = separateViews(views.map(v => [Math.max(0, v.box[0] - .01), Math.max(0, v.box[1] - .01), Math.min(1, v.box[2] + .01), Math.min(1, v.box[3] + .01)]));
    // First every view's notes and level lines (the AI); then the views drawn and split, those with the most notes first,
    // so the hatches they name can name the same materials on views whose notes weren't read.
    const prepared: { title: string; view: Box; scale: number; notes: ElevationNoteRead[]; levels: ElevationLevelRead[] }[] = [];
    for (const [n, v] of views.entries()) {
      args.signal?.throwIfAborted();
      const scale = feetPerInch(v.scale) ?? sheetScale;
      if (!scale) { warnings.push(`${row.sheet} ${v.title}: no printed scale was read, so it was left out.`); continue; }
      // A little room round the AI's box, which is only approximate, but none into a neighbouring view's.
      const [x0, y0, x1, y1] = padded[n], view: Box = [x0, y0, x1 - x0, y1 - y0];
      args.onProgress?.(`Reading the notes on the ${v.title.toLowerCase()} (${row.sheet})…`);
      const notes: ElevationNoteRead[] = [], levels: ElevationLevelRead[] = [];
      try {
        for (const tile of noteTiles(view, page)) {
          const image = await renderStoredRegion(row.doc, row.page, tile, 2000, true);
          const read = await ask<{ levels: ElevationLevelRead[]; notes: ElevationNoteRead[]; unread?: string }>("elevation-notes",
            { sheet: row.sheet, title: v.title, image, tags: legend.map(entry => entry.tag).filter(Boolean) });
          if (read.unread) console.info(`Facade: nothing read on part of ${row.sheet} ${v.title}:`, read.unread);
          levels.push(...read.levels.map(level => ({ ...level, at: onView(tile, view, level.at) })));
          notes.push(...read.notes.map(note => ({ ...note, points: note.points.map(point => onView(tile, view, point)) })));
        }
      } catch (error) {
        if (args.signal?.aborted) throw error;
        warnings.push(`${row.sheet} ${v.title}: its notes could not be read (${error instanceof Error ? error.message : "unknown error"}).`);
      }
      prepared.push({ title: v.title, view, scale, notes, levels });
    }
    prepared.sort((a, b) => b.notes.length - a.notes.length);
    for (const { title, view, scale, notes, levels } of prepared) {
      args.signal?.throwIfAborted();
      args.onProgress?.(`Finding the materials on the ${title.toLowerCase()} (${row.sheet})…`);
      try {
        const area = view[2] * page.width * view[3] * page.height, pxPerPt = Math.min(2, Math.sqrt(MAX_PIXELS / area));
        const image = await renderStoredGray(row.doc, row.page, view, pxPerPt, true);
        const read = readElevationView({
          title, source: { documentId: row.doc.id, sheet: row.sheet, page: row.page }, view, feetPerInch: scale, page,
          strokes, fills, image, pxPerPt, levels, notes, textTags: viewTextTags(boxes, view, legend), legend, swatches: [...swatches, ...exemplars],
        }, materials, modelLevels);
        warnings.push(...read.warnings);
        exemplars.push(...read.exemplars);
        if (read.elevation) elevations.push(read.elevation);
      } catch (error) {
        if (args.signal?.aborted) throw error;
        warnings.push(`${row.sheet} ${title}: it could not be read (${error instanceof Error ? error.message : "unknown error"}).`);
      }
    }
  }
  if (!elevations.length) throw new Error(warnings.length ? warnings.join(" ") : "No elevation could be read.");
  const reading: FacadeReading = { elevations, materials, readAt: new Date().toISOString(), warnings, cost: Math.round(cost * 10000) / 10000 };
  const opening = await readOpeningTypes({ documents: args.documents, facade: reading, signal: args.signal, onProgress: args.onProgress });
  // Every material stays in the list, read or not: the elevations' grids point into it by position.
  return { ...reading, openingTypes: opening.types, warnings: [...warnings, ...opening.warnings] };
}

/** A sheet's own text and lines, for reading its dimensions. */
async function readSheetDrawing(doc: StoredDocument, pageNumber: number) {
  const [pdfjs, pdf] = await Promise.all([import("pdfjs-dist"), openStoredPdf(doc)]);
  const page: PDFPageProxy = await pdf.getPage(pageNumber), view = page.getViewport({ scale: 1 });
  const { items } = await pageTurn(() => page.getTextContent(), true);
  const words = items.filter(item => "str" in item);
  const operators = await pageTurn(() => page.getOperatorList(), true).catch(() => null);
  const segments = operators ? vectorsFromOperators(operators, pdfjs.OPS as unknown as Record<string, number>, view.transform).segments : [];
  page.cleanup();
  return { text: drawingTextRuns(words, view), boxes: pageTextBoxes(words, view), segments };
}

/**
 * The sizes of the window, storefront and louver types the facade's tags name (W1, SF3), read from the schedule and legend
 * sheets' own text and lines: no AI. Sheets drawn without text (Project 1's) give none; their openings keep their sizes
 * as measured on the elevations. Returns the types found and warnings for sheets that couldn't be read.
 */
export async function readOpeningTypes(args: { documents: StoredDocument[]; facade: FacadeReading; signal?: AbortSignal; onProgress?: (text: string) => void }): Promise<{ types: OpeningType[]; warnings: string[] }> {
  const found: OpeningType[] = [], warnings: string[] = [];
  const tags = new Set(args.facade.materials.flatMap(m => m.tag && pieceKind(m) === "opening" ? [typeKey(m.tag)] : []));
  if (tags.size) for (const row of glazingDetailSheets(drawingRegister(args.documents))) {
    args.signal?.throwIfAborted();
    args.onProgress?.(`Reading the window sizes on ${row.sheet}…`);
    try {
      const { text, boxes, segments } = await readSheetDrawing(row.doc, row.page);
      const printed = [...printedGlazingElevations(text, segments), ...printedWindowSizes(boxes)].flatMap(p => p.size ? [{
        tag: typeKey(p.tag), width: p.size.width, height: p.size.height, widthLabel: p.size.widthLabel, heightLabel: p.size.heightLabel, quote: p.quote,
      }] : []);
      for (const size of [...legendTypeSizes(text, segments), ...printed]) {
        if (found.some(type => type.tag === size.tag)) continue;
        found.push({ tag: size.tag, width: size.width, height: size.height, widthLabel: size.widthLabel, heightLabel: size.heightLabel,
          source: { documentId: row.doc.id, sheet: row.sheet, page: row.page, quote: size.quote } });
      }
    } catch (error) {
      if (args.signal?.aborted) throw error;
      warnings.push(`${row.sheet}: its window sizes could not be read.`);
    }
  }
  return { types: found.sort((a, b) => a.tag.localeCompare(b.tag, "en", { numeric: true })), warnings };
}

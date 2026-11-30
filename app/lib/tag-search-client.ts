"use client";

// The search of every sheet for wall, door and window tags (lib/tag-search), run in this browser over the open project's
// drawing set: the legends and schedules first, then every sheet whose text holds one of their codes, its words, and where a
// code is printed, the linework around it (lib/tag-symbols). Free: nothing goes to the AI. One search per tab, sheet by sheet
// (a sheet's drawing steps are read in their turn, lib/page-turns); the result goes in the project's "tag-search" draft, for
// the team to review (app/ui/tag-search).

import { useMemo, useSyncExternalStore } from "react";
import { drawingRegister, SCANNED_PAGE_TEXT, sheetKey, type RegisterRow, type StoredDocument } from "./project-files";
import { openStoredPdf, readStoredText } from "./project-files-client";
import { pageTurn } from "./page-turns";
import { readDraft, useLocalDraft, writeDraft } from "./use-local-draft";
import type { SchematicModel } from "./schematic-model";
import type { TextBox } from "./text-anchor";
import { symbolsAround } from "./tag-symbols";
import {
  definitionFamilies, EMPTY_TAG_SEARCH, findTags, measureHits, mergeDefinitions, modelDefinitions, notSheetNumbers, readDefinitions, sheetView, symbolTargets,
  TAG_SEARCH_KEY, TAG_SEARCH_VERSION, tagRows, tagTextBoxes, verifyTags, withResult,
  type MeasuredHit, type PageSize, type TagDefinition, type TagSearchResult, type TagSearchState,
} from "./tag-search";

export type TagSearchRun = { running: boolean; projectId: string; done: number; total: number; stage: string; error: string };
let snapshot: TagSearchRun = { running: false, projectId: "", done: 0, total: 0, stage: "", error: "" };
const listeners = new Set<() => void>();
const set = (change: Partial<TagSearchRun>) => { snapshot = { ...snapshot, ...change }; listeners.forEach(l => l()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
let controller: AbortController | null = null;

/** The search in this tab right now. */
export const useTagSearchRun = (): TagSearchRun => useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
/** Stops the search; nothing is saved for a stopped search. */
export const stopTagSearch = () => controller?.abort();

/** A legend's or schedule's heading anywhere in a sheet's text: a partition legend is often printed on the floor plan. */
const LEGEND_TEXT = /\b(?:WALL|PARTITION)\s+(?:TYPES|TYPE\s+LEGEND|SCHEDULE|LEGEND)\b|\bDOOR\s+(?:SCHEDULE|TYPES|LEGEND)\b|\b(?:WINDOW|GLAZING|STOREFRONT|CURTAIN\s*WALL)\s+(?:SCHEDULE|TYPES|LEGEND)\b/i;
const squeeze = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** A short name for the sheets a search reads (their files and pages in register order), so a search of other sheets shows as out of date. */
export function tagSearchKey(documents: StoredDocument[]): string {
  let hash = 2166136261;
  for (const ch of drawingRegister(documents).map(r => `${r.doc.id}:${r.page}`).join("|")) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

/** Searches the project's sheets and saves the result, keeping the team's review of every hit found again. */
export async function searchTags(projectId: string, documents: StoredDocument[]): Promise<void> {
  if (snapshot.running) return;
  controller = new AbortController();
  const signal = controller.signal;
  set({ running: true, projectId, done: 0, total: 0, stage: "Reading the legends and schedules", error: "" });
  try {
    const result = await runSearch(projectId, documents, signal);
    if (!signal.aborted) writeDraft<TagSearchState>(projectId, TAG_SEARCH_KEY, withResult(readDraft<TagSearchState>(projectId, TAG_SEARCH_KEY, EMPTY_TAG_SEARCH), result));
    set({ stage: "" });
  } catch (error) {
    set({ stage: "", error: signal.aborted ? "" : error instanceof Error ? error.message : "The search failed." });
  } finally {
    controller = null;
    set({ running: false });
  }
}

async function runSearch(projectId: string, documents: StoredDocument[], signal: AbortSignal): Promise<TagSearchResult> {
  const register = drawingRegister(documents);
  if (!register.length) throw new Error("Upload the drawing set in Project files first: the search reads its sheets.");
  const docs = [...new Map(register.map(r => [r.doc.id, r.doc])).values()];
  const texts = new Map<string, Map<number, { text: string; ocr: boolean }>>();
  for (const doc of docs) texts.set(doc.id, new Map((await readStoredText(doc)).map(p => [p.page, { text: p.text, ocr: !!p.ocr }])));
  const textOf = (r: RegisterRow) => texts.get(r.doc.id)?.get(r.page);
  // A scanned sheet's words were read by OCR, without their places: nothing on it can be checked.
  const searchable = (r: RegisterRow) => { const t = textOf(r); return !!t && !t.ocr && t.text.trim().length >= SCANNED_PAGE_TEXT; };
  const pdfjs = await import("pdfjs-dist");
  const OPS = pdfjs.OPS as unknown as Record<string, number>;
  const failed: string[] = [];
  const words = async (r: RegisterRow): Promise<{ boxes: TextBox[]; size: PageSize }> => {
    const page = await (await openStoredPdf(r.doc)).getPage(r.page);
    try {
      const view = page.getViewport({ scale: 1 });
      return { boxes: tagTextBoxes((await page.getTextContent()).items, view), size: { width: view.width, height: view.height } };
    } finally { page.cleanup(); }
  };

  // 1. The codes: every legend and schedule, and the wall types the 3D model's reading already found.
  const raw: TagDefinition[] = [], read = new Map<string, { boxes: TextBox[]; size: PageSize }>();
  const legends = register.filter(r => searchable(r) && (definitionFamilies(r.title).length > 0 || LEGEND_TEXT.test(textOf(r)?.text ?? "")));
  for (const r of legends) {
    signal.throwIfAborted();
    set({ stage: `Reading the legend on ${r.sheet}` });
    try {
      const sheet = await words(r);
      read.set(sheetKey(r.sheet), sheet);
      raw.push(...readDefinitions(sheet.boxes, r));
    } catch (error) { if (signal.aborted) throw error; failed.push(r.sheet); }
  }
  const model = readDraft<SchematicModel | null>(projectId, "schematic-model", null);
  raw.push(...modelDefinitions(model?.partitionTypes, model?.partitionSheet));
  // A sheet number read in a drawing index is a sheet, not a code (lib/tag-search notSheetNumbers).
  const definitions = mergeDefinitions(notSheetNumbers(raw, register));
  const keys = new Set(definitions.map(d => d.key)), codes = [...new Set(definitions.map(d => squeeze(d.code)))];

  // 2. Every sheet whose text holds a code: where each is printed, and the symbol drawn around it.
  const candidates = definitions.length ? register.filter(r => { if (!searchable(r)) return false; const text = squeeze(textOf(r)!.text); return codes.some(c => text.includes(c)); }) : [];
  const hits: MeasuredHit[] = [];
  set({ total: candidates.length, done: 0 });
  for (const [i, r] of candidates.entries()) {
    signal.throwIfAborted();
    set({ done: i, stage: `Searching ${r.sheet}` });
    try {
      const sheet = read.get(sheetKey(r.sheet)) ?? await words(r);
      const own = findTags(sheet.boxes, r.sheet, keys, sheet.size);
      if (!own.length) continue;
      const page = await (await openStoredPdf(r.doc)).getPage(r.page);
      try {
        const ops = await pageTurn<{ fnArray: number[]; argsArray: unknown[] }>(() => page.getOperatorList(), true);
        hits.push(...measureHits(own, symbolsAround(ops, OPS, page.getViewport({ scale: 1 }).transform, symbolTargets(own, sheet.size)), sheet.boxes, sheet.size));
      } finally { page.cleanup(); }
    } catch (error) { if (signal.aborted) throw error; failed.push(r.sheet); }
  }
  set({ done: candidates.length, stage: "Checking what was found" });

  // 3. The checks.
  const areas = raw.flatMap(d => d.area ? [{ sheet: d.sheet, area: d.area }] : []);
  const { found, dropped } = verifyTags({ definitions, areas, sheets: register, hits });
  const shown = new Set([...found.map(h => sheetKey(h.sheet)), ...definitions.map(d => sheetKey(d.sheet))]);
  return {
    version: TAG_SEARCH_VERSION, at: new Date().toISOString(), key: tagSearchKey(documents), total: register.length, searched: candidates.length,
    scanned: register.filter(r => !searchable(r)).length, failed,
    sheets: register.filter(r => shown.has(sheetKey(r.sheet))).map(r => ({ sheet: r.sheet, title: r.title, discipline: r.discipline, view: sheetView(r) })),
    definitions, found, dropped,
  };
}

/** The open project's tag search and the team's review of it, with each code's row (lib/tag-search tagRows). */
export function useTagSearch() {
  const [state, setState] = useLocalDraft<TagSearchState>(TAG_SEARCH_KEY, EMPTY_TAG_SEARCH);
  const rows = useMemo(() => tagRows(state), [state]);
  return { state, setState, rows };
}

// ── Opening a sheet in Drawing Flip ──
// Drawing Flip opens on the sheets with highlights; asked from here, it opens at the sheet with the code marked wherever it
// is printed there (app/ui/drawing-flip-ui reads this once it has the sheet).

const FLIP_SHEET = "drawing-flip-sheet";

/** Asks Drawing Flip to open at a sheet and mark these codes on it; then navigate there. */
export function showOnDrawings(sheet: string, codes: string[]): void {
  try { sessionStorage.setItem(FLIP_SHEET, JSON.stringify({ sheet, codes })); } catch { /* no storage: Drawing Flip opens where it was */ }
}
/** The sheet another screen asked Drawing Flip to open, if any. */
export function sheetAsked(): { sheet: string; codes: string[] } | null {
  try {
    const asked = JSON.parse(sessionStorage.getItem(FLIP_SHEET) ?? "null");
    return asked && typeof asked.sheet === "string" ? { sheet: asked.sheet, codes: Array.isArray(asked.codes) ? asked.codes.filter((c: unknown): c is string => typeof c === "string") : [] } : null;
  } catch { return null; }
}
/** The asked sheet is open: it isn't opened again on the next visit. */
export const sheetShown = () => { try { sessionStorage.removeItem(FLIP_SHEET); } catch { /* no storage */ } };

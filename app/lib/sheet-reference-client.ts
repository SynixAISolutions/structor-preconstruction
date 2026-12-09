"use client";

// Runs the AI over every sheet of the open project (lib/sheet-reference-ai), a few sheets per request, and saves
// what it found for each bid package in the project's "drawing-references-ai" draft, so every package's "On the
// drawings" list and its highlights come from it. Every upload runs it over the whole drawing set (lib/auto-scopes;
// Danial, 27 Nov: "It's supposed to read each and every single thing. There's no limit."), and the estimator can run
// it again. Each sheet is read laid out in blocks, headings with their notes (lib/sheet-blocks): laid out in this
// browser the first time and kept in Project files for everyone. A note the AI gives to several trades waits once for a
// person to choose (lib/multiple-trades). What is found is saved as the sheets are read, so Drawing Flip shows it while
// the rest is still being read.

import { useSyncExternalStore } from "react";
import type { DrawingReference, SheetText } from "./drawing-references";
import type { TradePackage } from "./procurement";
import { referenceBatches, SHEET_REFERENCE_LIMITS, type SheetReferenceAnswer } from "./sheet-reference-ai";
import { inAiPool, timed } from "./ai-pool";
import { drawingRegister, SCANNED_PAGE_TEXT, type PageText, type StoredDocument } from "./project-files";
import { loadIndex, readPageLayout, readStoredBlocks, readStoredText, saveStoredBlocks, storedDocuments } from "./project-files-client";
import { readDraft, writeDraft } from "./use-local-draft";
import { memoryForScan } from "./memory-client";
import { planMemory, sortingLessons } from "./memory";
import { sheetBlocks } from "./sheet-blocks";
import { renameForProject } from "./demo-names";
import { chooseTrades, choiceExamples, matchKey, moveNotes, settleBatches, settledFrom, splitMultiple, type Choice, type MultiMatch, type SettleAnswer, type Settled, type TradeChoices } from "./multiple-trades";
import { aiJob } from "./ai-more-client";

export const AI_REFERENCES_KEY = "drawing-references-ai";
/**
 * One AI pass over a project's sheets. `key` names the sheets it read; `packages` the packages it looked for.
 * `multiple`: notes it gave to several trades, waiting for a person; `settled`: such notes Structor AI was sure of and
 * placed itself (lib/multiple-trades), already in their trades' lines; `chosen`: what people chose for such notes, kept
 * from pass to pass. `partial`: the pass is still reading, or was stopped; sheets it hasn't read keep the last pass's lines.
 */
export type AiReferences = { key: string; model: string; at: string; packages: string[]; refs: Record<string, DrawingReference[]>; read: number; failed: string[]; cost?: number; multiple?: MultiMatch[]; settled?: Settled[]; chosen?: TradeChoices; choices?: Choice[]; partial?: boolean };

/** `cost`: dollars the run's Claude requests have cost so far (lib/ai-cost), 0 on DeepSeek. */
export type ReferenceRun = { running: boolean; projectId: string; done: number; total: number; failed: string[]; cost: number };
let snapshot: ReferenceRun = { running: false, projectId: "", done: 0, total: 0, failed: [], cost: 0 };
const listeners = new Set<() => void>();
const set = (change: Partial<ReferenceRun>) => { snapshot = { ...snapshot, ...change }; listeners.forEach(l => l()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
let controller: AbortController | null = null;
/** Drawing-search requests sent at once. */
export const PARALLEL_REFERENCES = 10;
/** What is found so far is saved this often while the pass reads (each save reaches everyone through the shared drafts). */
const SAVE_EVERY_MS = 15_000;

type Pkg = Pick<TradePackage, "id" | "name" | "code"> & { sections: string[] };

const post = (input: unknown, signal: AbortSignal): Promise<SheetReferenceAnswer & { model: string; cost: number | null }> => timed("sheet-references", async () => {
  const response = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job: "sheet-references", input }), signal });
  const body = await response.json().catch(() => ({ error: `The AI request failed (${response.status}).` }));
  if (!response.ok) throw new Error(body.error ?? `The AI request failed (${response.status}).`);
  return body;
});

/**
 * Moves printed notes to another trade from Drawing Flip (lib/multiple-trades moveNotes) in the saved read of every sheet,
 * which tells every open screen and the team's copy. False when there is no saved read or storage refused it.
 */
export function moveNotesTo(projectId: string, lines: readonly string[], to: string): boolean {
  const saved = readDraft<AiReferences | null>(projectId, AI_REFERENCES_KEY, null);
  if (!saved) return false;
  try { writeDraft<AiReferences>(projectId, AI_REFERENCES_KEY, moveNotes(saved, lines, to)); return true; } catch { return false; }
}

/** The text of every current sheet in register order, and the key naming them, as useDrawingReferences reads them. */
export async function loadSheetTexts(documents: StoredDocument[]): Promise<{ key: string; sheets: SheetText[] }> {
  const register = drawingRegister(documents);
  const docs = [...new Map(register.map(r => [r.doc.id, r.doc])).values()];
  const texts = await Promise.all(docs.map(d => readStoredText(d)));
  const byDoc = new Map(docs.map((d, i) => [d.id, new Map(texts[i].map(p => [p.page, p.text]))]));
  return {
    key: register.map(r => `${r.doc.id}:${r.page}`).join("|"),
    sheets: register.map(r => ({ docId: r.doc.id, page: r.page, sheet: r.sheet, title: r.title, discipline: r.discipline, text: byDoc.get(r.doc.id)?.get(r.page) ?? "" })),
  };
}

const letters = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").length;

/**
 * Each sheet's text laid out in blocks (lib/sheet-blocks): from Project files when it was laid out before, else laid out
 * here from the page and kept, to be saved for everyone when the pass ends. A sheet that can't be laid out (no text layer,
 * a page that won't open, words the layout would lose) is read as its page text, as before.
 */
function sheetLayout(docs: StoredDocument[]) {
  const stored = new Map<string, Promise<Map<number, string>>>();
  const made = new Map<string, PageText[]>();
  const docOf = (id: string) => docs.find(d => d.id === id);
  async function one(sheet: SheetText): Promise<SheetText> {
    const doc = docOf(sheet.docId);
    if (!doc || sheet.text.trim().length < SCANNED_PAGE_TEXT) return sheet;
    if (!stored.has(doc.id)) stored.set(doc.id, readStoredBlocks(doc).catch(() => new Map<number, string>()));
    const kept = (await stored.get(doc.id)!).get(sheet.page);
    if (kept !== undefined) return kept.trim() ? { ...sheet, text: kept } : sheet;
    try {
      const { boxes, aspect } = await readPageLayout(doc, sheet.page);
      const text = renameForProject(doc.projectId, sheetBlocks(boxes, aspect));
      // Kept only when it holds the page's words: a scanned sheet's OCR text stays, and an empty entry says so for next time.
      const ok = letters(text) >= 0.6 * letters(sheet.text);
      made.set(doc.id, [...(made.get(doc.id) ?? []), { page: sheet.page, text: ok ? text : "" }]);
      return ok ? { ...sheet, text } : sheet;
    } catch {
      return sheet;
    }
  }
  return {
    sheets: (batch: SheetText[]) => Promise.all(batch.map(one)),
    /** Saves the pages laid out here; one that fails to save is only laid out again next time. */
    keep: () => Promise.all([...made].map(([id, pages]) => { const doc = docOf(id); return doc ? saveStoredBlocks(doc, pages).catch(() => {}) : null; })),
  };
}

type SettleContext = { packages: { id: string; name: string; code: string }[]; split: string; lessons: string; examples: string[] };

/**
 * Structor AI places the waiting notes it can (lib/multiple-trades), PARALLEL_REFERENCES requests at a time. `onBatch`
 * gets each request's placements and cost as it comes (none for a request that failed). Returns why requests failed:
 * their notes wait for a person, as before.
 */
async function settleWaiting(waiting: MultiMatch[], context: SettleContext, signal: AbortSignal | undefined, onBatch: (placed: Settled[], cost: number) => void): Promise<string[]> {
  const batches = settleBatches(waiting), failed: string[] = [];
  const { packages, split, lessons, examples } = context;
  await Promise.all(Array.from({ length: Math.min(PARALLEL_REFERENCES, batches.length) }, async () => {
    for (let batch = batches.shift(); batch && !signal?.aborted; batch = batches.shift()) {
      try {
        const answer = await inAiPool(() => aiJob<SettleAnswer & { cost?: number | null }>("settle-notes", { packages, notes: batch.notes, ...(split ? { split } : {}), ...(lessons ? { lessons } : {}), ...(examples.length ? { examples } : {}) }, signal));
        onBatch(settledFrom(batch, answer), answer.cost ?? 0);
      } catch (error) {
        if (signal?.aborted) break;
        failed.push(`Placing notes that fit several trades: ${error instanceof Error ? error.message : "the request failed"}. They wait for you in Scopes & bid forms.`);
        onBatch([], 0);
      }
    }
  }));
  return failed;
}

/**
 * Structor AI places the notes waiting under Matched multiple trades that it can, when asked to after the read (a read
 * made before it placed notes itself). A note a person sent back to choose is left to them. Returns its placements, for
 * the caller to save (lib/multiple-trades placeSettled) and add to the bid forms (settledRun), with the cost.
 */
export async function placeWaitingNotes(projectId: string, packages: { id: string; name: string; code: string }[], signal?: AbortSignal): Promise<{ placed: Settled[]; cost: number; failed: string[] }> {
  const saved = readDraft<AiReferences | null>(projectId, AI_REFERENCES_KEY, null);
  const waiting = (saved?.multiple ?? []).filter(m => !m.ai);
  if (!waiting.length) return { placed: [], cost: 0, failed: [] };
  const memory = await memoryForScan(projectId).catch(() => null);
  const split = memory && !memory.error ? planMemory(memory.entries, projectId) : "";
  const lessons = memory && !memory.error ? sortingLessons(memory.entries, projectId, SHEET_REFERENCE_LIMITS.lessons) : "";
  const examples = choiceExamples(saved?.choices ?? [], new Map(packages.map(p => [p.id, p.name])));
  const placed: Settled[] = [];
  let cost = 0;
  const failed = await settleWaiting(waiting, { packages: packages.map(({ id, name, code }) => ({ id, name, code })), split, lessons, examples }, signal, (batch, spent) => { placed.push(...batch); cost += spent; });
  return { placed, cost, failed };
}

/** Reads every sheet with printed text and saves what the AI found; `key` names this set of sheets. */
export async function findReferencesWithAi(projectId: string, key: string, sheets: SheetText[], packages: Pkg[]): Promise<void> {
  if (snapshot.running || !packages.length) return;
  controller = new AbortController();
  const signal = controller.signal;
  const readable = sheets.filter(s => s.text.trim().length >= SCANNED_PAGE_TEXT);
  const queue = referenceBatches(readable);
  set({ running: true, projectId, done: 0, total: queue.length, failed: [], cost: 0 });
  const found = new Map<string, DrawingReference[]>(packages.map(p => [p.id, []]));
  const multiple: MultiMatch[] = [];
  const read = new Set<string>();
  const failed: string[] = [];
  let model = "", inARow = 0, lastSave = Date.now();
  const previous = readDraft<AiReferences | null>(projectId, AI_REFERENCES_KEY, null);
  const chosen: TradeChoices = { ...previous?.chosen };
  const layout = sheetLayout(storedDocuments(projectId) ?? await loadIndex(projectId).then(i => i.documents).catch(() => [] as StoredDocument[]));
  // The contractor's own trade split guides which trade each note goes to (lib/memory planMemory); read without it if
  // the memory can't be reached, as before it existed.
  // And the AI's lessons from its earlier runs (lib/lessons), most repeated first.
  const memory = await memoryForScan(projectId).catch(() => null);
  const split = memory && !memory.error ? planMemory(memory.entries, projectId) : "";
  const lessons = memory && !memory.error ? sortingLessons(memory.entries, projectId, SHEET_REFERENCE_LIMITS.lessons) : "";
  const input = { packages: packages.map(p => ({ id: p.id, name: p.name, code: p.code, sections: p.sections })), ...(split ? { split } : {}), ...(lessons ? { lessons } : {}) };
  const order = new Map(sheets.map((s, i) => [`${s.docId}:${s.page}`, i]));
  const byOrder = (a: { docId: string; page: number }, b: { docId: string; page: number }) => (order.get(`${a.docId}:${a.page}`) ?? 0) - (order.get(`${b.docId}:${b.page}`) ?? 0);
  /** A waiting note placed in a trade: one of its lines on the note's sheet. */
  const addTo = (id: string, m: MultiMatch) => {
    const list = found.get(id), there = list?.find(r => r.docId === m.docId && r.page === m.page);
    if (there) { if (!there.lines.includes(m.line)) there.lines = [...there.lines, m.line]; }
    else list?.push({ docId: m.docId, page: m.page, sheet: m.sheet, title: m.title, discipline: m.discipline, lines: [m.line] });
  };
  /**
   * Trades people chose while this pass read: for waiting notes (Scopes & bid forms), and for notes moved to another trade
   * (Drawing Flip, lib/multiple-trades moveNotes, which can change an earlier choice). Followed, never saved over.
   */
  const adoptChoices = (latest: AiReferences | null) => {
    for (const [k, ids] of Object.entries(latest?.chosen ?? {})) {
      const had = chosen[k];
      if (had && had.length === ids.length && had.every(id => ids.includes(id))) continue;
      chosen[k] = ids;
      for (const m of multiple.filter(m => matchKey(m) === k)) {
        multiple.splice(multiple.indexOf(m), 1);
        for (const id of ids) addTo(id, m);
      }
      // A note Structor AI had just placed: the person's choice replaces its placement.
      for (const s of settled.filter(s => matchKey(s) === k)) {
        settled.splice(settled.indexOf(s), 1);
        for (const id of s.trades) { const there = found.get(id)?.find(r => r.docId === s.docId && r.page === s.page); if (there) there.lines = there.lines.filter(l => l !== s.line); }
        for (const id of ids) addTo(id, s);
      }
      // A note this pass gave one trade and a person moved: out of that trade's lines, into theirs.
      for (const [id, list] of found) {
        if (ids.includes(id)) continue;
        for (const r of list) {
          const line = r.lines.find(l => matchKey({ docId: r.docId, page: r.page, line: l }) === k);
          if (!line) continue;
          r.lines = r.lines.filter(l => l !== line);
          for (const to of ids) addTo(to, { docId: r.docId, page: r.page, sheet: r.sheet, title: r.title, discipline: r.discipline, line, ids: [] });
        }
      }
    }
  };
  /** Notes that fit several trades and Structor AI placed itself, this pass. */
  const settled: Settled[] = [];
  /**
   * The pass as saved: while it reads, the sheets it hasn't read yet keep what the saved copy has for them (the last
   * pass's lines, with any trade chosen since), so Drawing Flip shows the new lines as they come and loses nothing.
   */
  const result = (partial: boolean): AiReferences => {
    const latest = readDraft<AiReferences | null>(projectId, AI_REFERENCES_KEY, null);
    adoptChoices(latest);
    const last = partial && latest?.key === key ? latest : null;
    const unread = (r: { docId: string; page: number }) => !read.has(`${r.docId}:${r.page}`);
    const refs = Object.fromEntries(packages.map(p => [p.id, [...(found.get(p.id) ?? []), ...(last?.refs[p.id] ?? []).filter(unread)].filter(r => r.lines.length).sort(byOrder)]));
    const waiting = [...multiple, ...(last?.multiple ?? []).filter(m => unread(m) && !chosen[matchKey(m)])].sort(byOrder);
    const placed = [...settled, ...(last?.settled ?? []).filter(unread)].filter(s => !chosen[matchKey(s)]).sort(byOrder);
    const choices = latest?.choices ?? previous?.choices;
    return { key, model, at: new Date().toISOString(), packages: packages.map(p => p.id), refs, multiple: waiting, settled: placed, chosen, ...(choices ? { choices } : {}), read: read.size, failed: [...failed], cost: snapshot.cost, ...(partial ? { partial: true } : {}) };
  };
  const save = (partial: boolean): boolean => {
    try { writeDraft<AiReferences>(projectId, AI_REFERENCES_KEY, result(partial)); lastSave = Date.now(); return true; } catch { return false; }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_REFERENCES, queue.length) }, async () => {
    for (let batch = queue.shift(); batch && !signal.aborted; batch = queue.shift()) {
      try {
        // Laid out, a sheet can run a little longer than its page text: a batch that grew past a request's size goes in two.
        for (const part of referenceBatches(await layout.sheets(batch))) {
          if (signal.aborted) break;
          // In a slot of the tab's pool (lib/ai-pool): after an upload this runs alongside the trades' readings.
          const answer = await inAiPool(() => post({ ...input, sheets: part.map(s => ({ sheet: s.sheet, title: s.title, discipline: s.discipline, text: s.text })) }, signal));
          model = answer.model; inARow = 0;
          set({ cost: snapshot.cost + (answer.cost ?? 0) });
          for (const s of answer.sheets) {
            const sheet = part.find(b => b.sheet === s.sheet);
            if (!sheet) continue;
            const at = { docId: sheet.docId, page: sheet.page, sheet: sheet.sheet, title: sheet.title, discipline: sheet.discipline };
            const sorted = splitMultiple(at, s.packages, chosen);
            for (const p of sorted.packages) found.get(p.id)?.push({ ...at, lines: p.lines });
            multiple.push(...sorted.multiple);
          }
          for (const s of part) read.add(`${s.docId}:${s.page}`);
        }
      } catch (error) {
        if (signal.aborted) break;
        inARow++;
        failed.push(`${batch.map(s => s.sheet).join(", ")}: ${error instanceof Error ? error.message : "could not be read"}`);
        // A missing key or a service that keeps failing stops the run instead of failing every sheet.
        if (inARow >= 3 || /isn't set up|API key|401|402/i.test(failed.at(-1)!)) queue.length = 0;
      }
      set({ done: snapshot.done + 1, failed: [...failed] });
      if (model && !signal.aborted && Date.now() - lastSave > SAVE_EVERY_MS) save(true);
    }
  }));
  await layout.keep();
  // Structor AI places the notes that fit several trades when it is sure of their trade (lib/multiple-trades); the others
  // wait for a person. A request that fails leaves its notes waiting, as before.
  if (model && !signal.aborted && multiple.length) {
    const examples = choiceExamples(readDraft<AiReferences | null>(projectId, AI_REFERENCES_KEY, null)?.choices ?? previous?.choices ?? [], new Map(packages.map(p => [p.id, p.name])));
    set({ total: snapshot.total + settleBatches(multiple).length });
    failed.push(...await settleWaiting(multiple, { packages: input.packages.map(({ id, name, code }) => ({ id, name, code })), split, lessons, examples }, signal, (placed, cost) => {
      const sure = placed.filter(s => !chosen[matchKey(s)]), keys = new Set(sure.map(matchKey));
      for (let i = multiple.length - 1; i >= 0; i--) if (keys.has(matchKey(multiple[i]))) multiple.splice(i, 1);
      for (const s of sure) for (const id of s.trades) addTo(id, s);
      settled.push(...sure);
      set({ cost: snapshot.cost + cost, done: snapshot.done + 1 });
    }));
    set({ failed: [...failed] });
  }
  // A stopped pass keeps what it read, marked partial; the sheets it didn't reach keep the last pass's lines.
  if (model && !save(signal.aborted)) failed.push("The results could not be saved in this browser (storage is full).");
  controller = null;
  set({ running: false, failed: [...failed] });
}

/**
 * After one trade is combined into another (lib/scope-review combineTrades), the saved sheets of the trade removed join
 * the other's, one entry per sheet with both trades' lines. A package the AI pass didn't look for keeps the CSI rules.
 * A waiting note that could be either trade now has one trade left, and goes to it.
 */
export function combineReferences(saved: AiReferences, fromId: string, toId: string): AiReferences {
  if (!saved.packages.includes(fromId)) return saved;
  const { [fromId]: moved = [], ...refs } = saved.refs;
  const packages = saved.packages.filter(id => id !== fromId);
  if (!packages.includes(toId)) return { ...saved, packages, refs };
  const bySheet = new Map<string, DrawingReference>();
  for (const ref of [...(refs[toId] ?? []), ...moved]) {
    const key = `${ref.docId}:${ref.page}`, there = bySheet.get(key);
    bySheet.set(key, there ? { ...there, lines: [...new Set([...there.lines, ...ref.lines])] } : ref);
  }
  const docs = [...new Set([...bySheet.values()].map(r => r.docId))];
  const sheets = [...bySheet.values()].sort((a, b) => docs.indexOf(a.docId) - docs.indexOf(b.docId) || a.page - b.page);
  const swap = (ids: string[]) => [...new Set(ids.map(id => id === fromId ? toId : id))];
  let next: AiReferences = { ...saved, packages, refs: { ...refs, [toId]: sheets }, multiple: (saved.multiple ?? []).map(m => m.ids.includes(fromId) ? { ...m, ids: swap(m.ids) } : m),
    ...(saved.settled ? { settled: saved.settled.map(s => ({ ...s, ids: swap(s.ids), trades: swap(s.trades) })) } : {}) };
  for (const m of (next.multiple ?? []).filter(m => m.ids.length < 2)) next = chooseTrades(next, matchKey(m), m.ids);
  return next;
}

export function combineAiReferences(projectId: string, fromId: string, toId: string): void {
  const saved = readDraft<AiReferences | null>(projectId, AI_REFERENCES_KEY, null);
  if (!saved?.packages.includes(fromId)) return;
  try { writeDraft<AiReferences>(projectId, AI_REFERENCES_KEY, combineReferences(saved, fromId, toId)); } catch { /* storage full: the references stay as they were */ }
}

/** Stops the run: what it read so far stays, marked partial. */
export const stopReferences = () => controller?.abort();

export const useReferenceRun = (): ReferenceRun => useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
/** The drawing search in this tab right now, for the automatic run's time left. */
export const referenceRunNow = (): ReferenceRun => snapshot;

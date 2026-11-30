// Notes the read of every sheet gives to more than one trade (Danial, 27 Nov: "show it up in a new section create it
// name it matched multiple trades ... please choose where it belongs and we as humans can choose that then"). Such a
// note isn't listed under each trade: it waits once, with its sheet and the trades it could be, in Scopes & bid forms
// under "Matched multiple trades", until a person chooses. The choice is kept by the note's words and sheet, so the next
// read of that sheet puts the note straight where the person said. Pure; lib/sheet-reference-client saves the matches
// with the read (AiReferences) and app/ui/matched-multiple-trades lets a person choose.

import type { DrawingReference } from "./drawing-references";
import type { DraftInput, RunInput } from "./extraction";

/** A note on a sheet that fits several trades (`ids`), waiting for a person. */
export type MultiMatch = { docId: string; page: number; sheet: string; title: string; discipline: string; line: string; ids: string[] };
/** What a person chose, by matchKey: the trades the note belongs to; none means it is nobody's work. */
export type TradeChoices = Record<string, string[]>;
/** A choice as it happened, newest last: what the AI's reviews of its next runs learn from (lib/lessons). */
export type Choice = { line: string; ids: string[]; chosen: string[]; at: string };
/** The choices kept for the reviews: the newest. */
export const CHOICES_KEPT = 500;
type Sheet = Omit<DrawingReference, "lines">;

const squeeze = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const matchKey = (m: { docId: string; page: number; line: string }) => `${m.docId}:${m.page}:${squeeze(m.line)}`;

/**
 * One sheet's lines per trade, as the AI sorted them, with each line it gave to two or more trades taken out: a line
 * a person already placed goes to the trades they chose (or nowhere), any other waits as a MultiMatch.
 */
export function splitMultiple(sheet: Sheet, packages: { id: string; lines: string[] }[], chosen: TradeChoices = {}): { packages: { id: string; lines: string[] }[]; multiple: MultiMatch[] } {
  const owners = new Map<string, { line: string; ids: string[] }>();
  for (const p of packages) for (const line of p.lines) {
    const key = squeeze(line);
    if (!key) continue;
    const there = owners.get(key) ?? (owners.set(key, { line, ids: [] }), owners.get(key)!);
    if (!there.ids.includes(p.id)) there.ids.push(p.id);
  }
  const multiple: MultiMatch[] = [], placed = new Map<string, string[]>();
  for (const { line, ids } of owners.values()) {
    if (ids.length < 2) continue;
    const choice = chosen[matchKey({ ...sheet, line })];
    if (choice) for (const id of choice) placed.set(id, [...(placed.get(id) ?? []), line]);
    else multiple.push({ ...sheet, line, ids });
  }
  const shared = new Set([...owners].filter(([, o]) => o.ids.length >= 2).map(([key]) => key));
  const ids = [...new Set([...packages.map(p => p.id), ...placed.keys()])];
  const kept = ids.map(id => ({ id, lines: [...(packages.find(p => p.id === id)?.lines.filter(l => !shared.has(squeeze(l))) ?? []), ...(placed.get(id) ?? [])] })).filter(p => p.lines.length);
  return { packages: kept, multiple };
}

/** The saved read after a person places a waiting note: it leaves the waiting list and joins each chosen trade's lines on its sheet. */
export function chooseTrades<R extends { refs: Record<string, DrawingReference[]>; multiple?: MultiMatch[]; chosen?: TradeChoices; choices?: Choice[] }>(saved: R, key: string, ids: string[], at = new Date().toISOString()): R {
  const match = saved.multiple?.find(m => matchKey(m) === key);
  if (!match) return saved;
  const refs = { ...saved.refs };
  for (const id of new Set(ids)) {
    const list = [...(refs[id] ?? [])];
    const at = list.findIndex(r => r.docId === match.docId && r.page === match.page);
    if (at >= 0) list[at] = { ...list[at], lines: list[at].lines.some(l => squeeze(l) === squeeze(match.line)) ? list[at].lines : [...list[at].lines, match.line] };
    else {
      const entry: DrawingReference = { docId: match.docId, page: match.page, sheet: match.sheet, title: match.title, discipline: match.discipline, lines: [match.line] };
      const after = list.findIndex(r => r.docId === match.docId && r.page > match.page);
      list.splice(after >= 0 ? after : list.length, 0, entry);
    }
    refs[id] = list;
  }
  const choice: Choice = { line: match.line, ids: match.ids, chosen: [...new Set(ids)], at };
  return { ...saved, refs, multiple: saved.multiple!.filter(m => m !== match), chosen: { ...saved.chosen, [key]: [...new Set(ids)] }, choices: [...(saved.choices ?? []), choice].slice(-CHOICES_KEPT) };
}

/**
 * Capitals kept in a line's title: the trade's abbreviations, and words without a vowel (GWB, FRT, VCT, MTL, X). Every
 * other word is a word ("SUMP PIT" is "Sump pit", 30 Nov: it read "Sump PIT").
 */
const ACRONYMS = new Set(["ACT", "ACP", "ADA", "AFF", "AHU", "AV", "CMU", "EIFS", "EPDM", "EPS", "FEC", "FRP", "GFCI", "HM", "HVAC", "IAQ", "LED", "MDF", "MEP", "MR", "NIC", "OSB", "PT", "PVC", "RCP", "RTU", "SS", "STC", "TPO", "UL", "UNO", "VAV", "VOC", "WD", "XPS"]);
const keepCapitals = (word: string) => ACRONYMS.has(word) || !/[AEIOUY]/.test(word);
/** A printed note as a bid-form line: its keynote number left off, capitals made readable ("D.6 REMOVE ALL GWB" → "Remove all GWB"). */
export function noteTitle(line: string): string {
  const text = line.replace(/^\s*(\d{2} ?\d{2} ?\d{2}(\.[A-Z0-9]{1,4})*|\(?([A-Z]{1,3}[.-]?)?\d{1,3}(\.\d{1,3}){0,3}[A-Z]?[.):]?\)?)\s+(?=\S)/i, "").trim();
  if (/[a-z]/.test(text)) return text;
  const words = text.replace(/\b[A-Z]+\b/g, w => keepCapitals(w) ? w : w.toLowerCase());
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The waiting notes as a person chooses them: the same words between the same trades are one choice, whatever sheets
 * they are printed on (2626, 30 Nov: 171 waiting notes were 119 different ones; "FUTURE GAS FIREPLACE, SEE PLUMBING" was
 * on 11 sheets). In the order they first wait.
 */
export function sameNotes(waiting: MultiMatch[]): MultiMatch[][] {
  const groups = new Map<string, MultiMatch[]>();
  for (const m of waiting) {
    const key = `${squeeze(m.line)}|${[...m.ids].sort().join(",")}`;
    const group = groups.get(key);
    if (group) group.push(m); else groups.set(key, [m]);
  }
  return [...groups.values()];
}

/** The saved read after a person places a note printed on several sheets: each copy placed as chooseTrades places one. */
export const chooseAll = <R extends Parameters<typeof chooseTrades>[0]>(saved: R, matches: MultiMatch[], ids: string[]): R =>
  matches.reduce((next, m) => chooseTrades(next, matchKey(m), ids), saved);

/**
 * The bid-form lines a person's choice adds: the note in each chosen trade, citing every sheet it is printed on (lib/extraction
 * recordRun; addRunToBidForms joins the copies of one trade into one line with each sheet as its source). `documentOf`: the
 * file a sheet is in; a note whose file is gone adds nothing.
 */
export function choiceRun(matches: MultiMatch[], ids: string[], documentOf: (docId: string) => { name: string; pages: number } | undefined, at = new Date().toISOString()): RunInput | null {
  const placed = matches.flatMap(m => { const document = documentOf(m.docId); return document ? [{ m, document }] : []; });
  if (!ids.length || !placed.length) return null;
  const drafts: DraftInput[] = ids.flatMap(id => placed.map(({ m, document }): DraftInput => ({ kind: "scope", key: `chosen-${id}-${m.docId}-${m.page}`, packageId: id, title: noteTitle(m.line).slice(0, 300), detail: "", source: m.sheet, citations: [{ document: document.name, page: m.page, sheet: m.sheet, quote: m.line }] })));
  const documents = [...new Map(placed.map(p => [p.document.name, p.document])).values()];
  return { packageIds: [...new Set(ids)], engine: { mode: "live", model: "Read of every sheet, trade chosen by a person" }, documents, startedAt: at, finishedAt: at, drafts };
}

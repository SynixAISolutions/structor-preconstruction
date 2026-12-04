// Possible repeats, flagged by the automatic run (Danial, 27 Nov, on repeated scope lines: lines that are exactly the same
// work join one line by themselves, keeping every sheet and highlight, "yeah just do this then"; "the ones that are still
// similar but don't READ EXACTLY SAME leave them for humans to check"). After the run adds lines to a trade (lib/auto-scopes),
// its new lines are compared with the trade's others: first for free, by their words (nearRepeats), then, for the new lines
// the words left alone, by the AI's repeated-lines job (lib/repeated-lines), its cost counted in the run's. The groups wait in
// the trade's detailed scope as "Possible repeats" for a person to merge (lib/repeated-lines mergeLines) or dismiss: nothing
// is merged here. They are kept in the project draft "possible-repeats", so everyone sees them; a group a person dismissed or
// merged isn't flagged again, and a later run adds only groups holding lines it added. Pure: lib/possible-repeats-client runs
// it in the browser, app/ui/possible-repeats shows it.

import { AI_ACTOR, ExtractionRuleError, type ExtractionState } from "./extraction";
import type { ScopeItem } from "./procurement";
import { mergeable, repeatBatches, type RepeatGroup, type RepeatLine } from "./repeated-lines";
import { sourceSection, workConflict, workParts } from "./same-work";

export const POSSIBLE_REPEATS_KEY = "possible-repeats";

/** "words": the free pass found it; "ai": the AI's repeated-lines job did. */
export type RepeatFinder = "words" | "ai";
/**
 * Lines of one trade that may be the same work: `same` would merge into `keep`. It waits until a person merges it (the lines
 * they merged in `merged`, the others left apart) or dismisses it. `run`: the scope run whose new lines it holds.
 */
export type PossibleRepeat = {
  id: string; packageId: string; keep: string; same: string[]; how: RepeatFinder; found: string; run?: string;
  status: "waiting" | "dismissed" | "merged"; by?: string; at?: string; merged?: string[];
};
export type PossibleRepeats = { groups: PossibleRepeat[] };
export const NO_POSSIBLE_REPEATS: PossibleRepeats = { groups: [] };
/** What a run's checks left for people: the groups waiting, and what the AI's part cost in dollars (0 on DeepSeek). */
export type RunRepeats = { waiting: number; cost: number };
export const addRunRepeats = (total: RunRepeats | undefined, more: RunRepeats): RunRepeats => ({ waiting: (total?.waiting ?? 0) + more.waiting, cost: (total?.cost ?? 0) + more.cost });

type Line = Pick<ScopeItem, "id" | "title" | "source">;
const groupsOf = (state: PossibleRepeats | null | undefined): PossibleRepeat[] => Array.isArray(state?.groups) ? state.groups : [];
const holds = (g: Pick<PossibleRepeat, "keep" | "same">, id: string) => g.keep === id || g.same.includes(id);

/** The lines scope run `runId` added to the bid forms as new (lib/extraction addRunToBidForms), not those it joined to a line already there. */
export const addedLines = (extraction: ExtractionState, runId: string): Set<string> => new Set(extraction.drafts.flatMap(d =>
  d.kind === "scope" && d.runId === runId && d.acceptedId && d.history.at(-1)?.kind === "accepted" && d.history.at(-1)?.by === AI_ACTOR ? [d.acceptedId] : []));

/**
 * Whether two lines read alike without reading the same: every word of the shorter line's work is in the longer one, which
 * has at most half again as many (more is other work, for the AI to judge), and nothing sets them apart: other numbers or
 * tags, one leaving something out, furnish against install (lib/same-work workConflict), one furnishing or installing what
 * the other demolishes, patches or protects, two different places or conditions (the north and the south elevation), or a
 * short line of two specification sections (each section's submittals). "Demolish existing walls and windows" and "... at
 * the north elevation" read alike; "Verify existing foundations ..." and "Verify existing perimeter columns ..." don't.
 */
export function readsAlike(a: Line, b: Line): boolean {
  const x = workParts(a.title), y = workParts(b.title);
  const [small, large] = x.core.size <= y.core.size ? [x.core, y.core] : [y.core, x.core];
  if (small.size < 2 || small.size * 3 < large.size * 2 || ![...small].every(w => large.has(w))) return false;
  if ((x.supply || x.install) !== (y.supply || y.install)) return false;
  if ((x.places && y.places && x.places !== y.places) || (x.conditions && y.conditions && x.conditions !== y.conditions)) return false;
  const sa = sourceSection(a.source), sb = sourceSection(b.source);
  if (small.size < 5 && sa && sb && sa !== sb) return false;
  return !workConflict(a.title, b.title);
}

/** Where a line's work is, "at the canopy", "in the lobby": what follows narrows it, as a place does. */
const WHERE = /\b(?:at|in|on|along|within|throughout|near|around|above|below|under|over|between|beneath|behind)\b/i;
/** What narrows a line's work: its numbers and tags, places, conditions and words of where, and furnishing or installing only. */
function narrowing(title: string): number {
  const p = workParts(title), count = (s: string) => s ? s.split(" ").length : 0, where = WHERE.exec(title);
  return count(p.numbers) + count(p.places) + count(p.conditions) + (where ? workParts(title.slice(where.index + where[0].length)).core.size : 0) + (!/\bprovide/i.test(title) && p.supply !== p.install ? 1 : 0);
}

/**
 * The free first pass over a trade's lines: lines that read alike (readsAlike), each group around the line kept if they are
 * merged. Only a line the AI wrote and no one has touched can merge away (lib/repeated-lines mergeable), so a line someone
 * approved, edited or priced is kept; among the others, the one that says the work most fully and generally: the least
 * narrowed, then the most words of work, then a line that was there before over a new one, then the longest. Every pair
 * holds a line in `added`; a line is in one group at most.
 */
export function nearRepeats(lines: ScopeItem[], added: ReadonlySet<string>): RepeatGroup[] {
  const order = lines.map((line, i) => ({ line, i, merges: mergeable(line) ? 1 : 0, narrow: narrowing(line.title), words: workParts(line.title).core.size, isNew: added.has(line.id) ? 1 : 0 }))
    .sort((a, b) => a.merges - b.merges || a.narrow - b.narrow || b.words - a.words || a.isNew - b.isNew || b.line.title.length - a.line.title.length || a.i - b.i).map(x => x.line);
  const used = new Set<string>(), groups: RepeatGroup[] = [];
  for (const keep of order) {
    if (used.has(keep.id)) continue;
    const same = order.filter(l => l.id !== keep.id && !used.has(l.id) && mergeable(l) && (added.has(keep.id) || added.has(l.id)) && readsAlike(keep, l)).map(l => l.id);
    if (!same.length) continue;
    for (const id of [keep.id, ...same]) used.add(id);
    groups.push({ keep: keep.id, same });
  }
  return groups;
}

/**
 * The AI's part, after the free pass: the new lines it left alone (`left`), sent with the trade's lines that share a telling
 * word with one of them (a word in no more than half the trade's lines, once it has 8), so a revision's few new lines don't
 * send a whole bid form. In requests of up to 200 lines, the alike ones together (repeatBatches), leaving out a request with
 * no line from `left`. None when nothing is left.
 */
export function aiBatches(items: ScopeItem[], left: ReadonlySet<string>): RepeatLine[][] {
  if (!items.some(i => left.has(i.id))) return [];
  const words = new Map(items.map(i => [i.id, [...workParts(i.title).core]]));
  const uses = new Map<string, number>();
  for (const list of words.values()) for (const w of list) uses.set(w, (uses.get(w) ?? 0) + 1);
  const telling = (w: string) => items.length < 8 || (uses.get(w) ?? 0) * 2 <= items.length;
  const wanted = new Set(items.filter(i => left.has(i.id)).flatMap(i => words.get(i.id)!.filter(telling)));
  const sent = items.filter(i => left.has(i.id) || words.get(i.id)!.some(w => wanted.has(w)));
  return repeatBatches(sent).filter(batch => batch.some(l => left.has(l.id)));
}

/** The repeated-lines job (lib/ai-more-client findRepeatedLines): its screened groups and what it cost. */
export type RepeatsAsk = (batches: RepeatLine[][]) => Promise<{ groups: RepeatGroup[]; cost?: number }>;
export type FoundRepeats = { how: RepeatFinder; groups: RepeatGroup[] }[];

/**
 * The repeated-lines check of one trade after a run added lines to it (`added`): the free pass by words, then the AI (`ask`)
 * only when a new line is left that the words didn't group. The words compare the new lines with every line of the trade (a
 * revision's new line may repeat one already approved, which is then kept); the AI, as Find repeated lines does, sees only
 * lines no one has touched. Resolves to the groups found, the words' first, what the AI cost and how many requests it was
 * sent. Nothing is merged or saved here.
 */
export async function findPossibleRepeats(scopes: ScopeItem[], packageId: string, added: ReadonlySet<string>, ask: RepeatsAsk): Promise<{ found: FoundRepeats; cost: number; requests: number }> {
  const lines = scopes.filter(s => s.packageId === packageId && !s.allTrades);
  const fresh = new Set(lines.flatMap(l => added.has(l.id) && mergeable(l) ? [l.id] : []));
  if (!fresh.size || lines.length < 2) return { found: [], cost: 0, requests: 0 };
  const words = nearRepeats(lines, fresh);
  const grouped = new Set(words.flatMap(g => [g.keep, ...g.same]));
  const batches = aiBatches(lines.filter(mergeable), new Set([...fresh].filter(id => !grouped.has(id))));
  const answer = batches.length ? await ask(batches) : { groups: [], cost: 0 };
  return { found: [{ how: "words", groups: words }, { how: "ai", groups: answer.groups.filter(g => [g.keep, ...g.same].some(id => fresh.has(id))) }], cost: answer.cost ?? 0, requests: batches.length };
}

/**
 * Adds the groups a run found in one trade to those waiting, on the rules people are owed: a kept line still in the trade
 * and repeats no one has touched, no pair a person has already judged (a group they dismissed or merged holds both lines),
 * and only groups holding a line the run added (`added`), so a later run adds only new groups. A group sharing a line with
 * one already waiting adds its other lines to it rather than showing twice. Groups whose lines are gone are let go. The bid
 * form is never touched. `flagged`: the groups made or added to.
 */
export function flagRepeats(state: PossibleRepeats, scopes: ScopeItem[], packageId: string, found: FoundRepeats, added: ReadonlySet<string>, meta: { at: string; run?: string; newId?: () => string }): { state: PossibleRepeats; flagged: number } {
  const before = groupsOf(state), lines = new Map(scopes.map(s => [s.id, s]));
  const inTrade = (id: string) => { const s = lines.get(id); return !!s && s.packageId === packageId && !s.allTrades; };
  const open = (id: string) => inTrade(id) && mergeable(lines.get(id)!);
  const settled = before.filter(g => g.status !== "waiting");
  const judged = (a: string, b: string) => settled.some(g => holds(g, a) && holds(g, b));
  const groups = before.map(g => g.status === "waiting" ? { ...g, same: [...g.same] } : g);
  const waiting = () => groups.filter(g => g.status === "waiting" && lines.get(g.keep)?.packageId === packageId);
  // A waiting group's lines as they stand: its kept line, and the repeats that can still merge.
  const live = (w: PossibleRepeat, id: string) => w.keep === id || (w.same.includes(id) && open(id));
  const touched = new Set<string>();
  for (const { how, groups: list } of found) for (const g of list) {
    if (!inTrade(g.keep)) continue;
    const same = [...new Set(g.same)].filter(id => id !== g.keep && open(id) && !judged(g.keep, id)), members = [g.keep, ...same];
    if (!same.length || !members.some(id => added.has(id))) continue;
    const into = waiting().find(w => members.some(id => live(w, id)));
    if (into) {
      const join = members.filter(id => open(id) && !waiting().some(w => live(w, id)) && !judged(into.keep, id));
      if (join.length) { into.same.push(...join); touched.add(into.id); }
      continue;
    }
    const id = meta.newId?.() ?? crypto.randomUUID();
    groups.push({ id, packageId, keep: g.keep, same, how, found: meta.at, ...(meta.run ? { run: meta.run } : {}), status: "waiting" });
    touched.add(id);
  }
  const kept = groups.filter(g => g.status === "waiting" ? lines.has(g.keep) && g.same.some(id => lines.has(id)) : [g.keep, ...g.same].filter(id => lines.has(id)).length > 1);
  return { state: touched.size || kept.length !== before.length ? { ...state, groups: kept } : state, flagged: touched.size };
}

/** The project's saved records the check reads, each read when needed, and the one it writes: the bid forms are only read. */
export type RepeatsStore = { extraction: () => ExtractionState; scopes: () => ScopeItem[]; saved: () => PossibleRepeats; save: (state: PossibleRepeats) => void };

/**
 * The check the automatic run makes after adding lines to a trade (lib/possible-repeats-client): the lines scope run `runId`
 * added, the repeated-lines check, then its groups added to the latest saved ones, against the latest bid form (someone may
 * have merged, approved or dismissed while the AI read), and saved. Resolves to the groups it left waiting and what the AI
 * cost; it never throws, so a failed check never fails the trade's reading.
 */
export async function flagTrade(store: RepeatsStore, packageId: string, runId: string, ask: RepeatsAsk, at = new Date().toISOString()): Promise<RunRepeats> {
  let cost = 0;
  try {
    const added = addedLines(store.extraction(), runId);
    const check = await findPossibleRepeats(store.scopes(), packageId, added, ask);
    cost = check.cost;
    const saved = store.saved(), { state, flagged } = flagRepeats(saved, store.scopes(), packageId, check.found, added, { at, run: runId });
    if (state !== saved) store.save(state);
    return { waiting: flagged, cost };
  } catch { return { waiting: 0, cost }; }
}

/** A person's decision on a waiting group: merged (the lines they merged in `merged`) or dismissed. A group already decided stays as it is. */
export function settleRepeat(state: PossibleRepeats, id: string, status: "dismissed" | "merged", by: string, merged: string[] = [], at = new Date().toISOString()): PossibleRepeats {
  if (!by.trim()) throw new ExtractionRuleError("Say who decided.");
  const group = groupsOf(state).find(g => g.id === id);
  if (!group || group.status !== "waiting") return state;
  return { ...state, groups: groupsOf(state).map(g => g.id === id ? { ...g, status, by: by.trim(), at, ...(status === "merged" ? { merged: merged.filter(m => g.same.includes(m)) } : {}) } : g) };
}

export type WaitingRepeat = { id: string; how: RepeatFinder; keep: ScopeItem; same: ScopeItem[] };
/**
 * One trade's groups still waiting, with their lines as they are now: a line merged, approved, edited, moved or deleted since
 * drops out, and so does a group left without a repeat.
 */
export function waitingRepeats(state: PossibleRepeats, scopes: ScopeItem[], packageId: string): WaitingRepeat[] {
  const lines = new Map(scopes.map(s => [s.id, s]));
  return groupsOf(state).flatMap(g => {
    const keep = lines.get(g.keep);
    if (g.status !== "waiting" || !keep || keep.allTrades || keep.packageId !== packageId) return [];
    const same = g.same.flatMap(id => { const s = lines.get(id); return s && s.packageId === packageId && mergeable(s) ? [s] : []; });
    return same.length ? [{ id: g.id, how: g.how, keep, same }] : [];
  });
}

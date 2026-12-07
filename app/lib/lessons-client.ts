"use client";

// After each trade's reading, the AI reviews its run and keeps what it learns (lib/lessons; Danial, 30 Nov). The evidence is
// gathered here, from the run and from what estimators did since the trade was last reviewed; a short AI request turns it
// into at most three brief lessons, or names the lessons it broke again; the AI memory keeps them, a lesson broken again
// counted rather than added twice. Never throws: a failed review never fails the reading.

import { aiJob } from "./ai-more-client";
import { sampleExtraction } from "./data/extraction";
import { sampleProcurement } from "./data/procurement";
import type { DraftInput, ExtractionState } from "./extraction";
import { hasSignals, tradeSignals, LESSON_LIMITS, type KnownLesson, type LessonsAnswer } from "./lessons";
import { tradeTags, type MemoryEntry, type MemoryInput } from "./memory";
import { learnMemory, memoryForScan } from "./memory-client";
import type { Procurement } from "./procurement";
import { AI_REFERENCES_KEY, type AiReferences } from "./sheet-reference-client";
import { readDraft, writeDraft } from "./use-local-draft";

/** When each trade was last reviewed, by package id: estimators' decisions after it are the next review's evidence. */
export const LESSON_REVIEWS_KEY = "lesson-reviews";

/** Lessons that apply to a trade: its own and every trade's, most repeated first. */
export const lessonsFor = (entries: MemoryEntry[], pkg: { code: string; name: string }): MemoryEntry[] => {
  const tags = tradeTags(pkg).map(t => t.toLowerCase());
  return entries.filter(e => e.kind === "lesson" && e.status === "approved" && (!e.trades.length || e.trades.some(t => tags.includes(t.toLowerCase()))))
    .sort((a, b) => b.seen - a.seen).slice(0, LESSON_LIMITS.existing);
};

/**
 * Reviews one trade's reading and keeps its lessons. `outcome`: the reading's findings and what its checks dropped
 * (lib/scope-reading ScopeRunResult); `notes`: the notes the read of every sheet gave the trade for it.
 */
export async function learnFromRun(args: {
  projectId: string; pkg: { id: string; name: string; code: string };
  outcome: { input: { drafts: DraftInput[] }; dropped: { what: string; reason: string }[] };
  notes?: { lines: string[] }[]; signal?: AbortSignal;
}): Promise<{ added: number; repeated: number; cost: number }> {
  const { projectId, pkg } = args;
  const none = { added: 0, repeated: 0, cost: 0 };
  try {
    const reviews = readDraft<Record<string, string>>(projectId, LESSON_REVIEWS_KEY, {});
    const procurement = readDraft<Procurement>(projectId, "procurement", sampleProcurement);
    const read = readDraft<AiReferences | null>(projectId, AI_REFERENCES_KEY, null);
    const signals = tradeSignals({
      pkg, drafts: args.outcome.input.drafts, dropped: args.outcome.dropped, notes: (args.notes ?? []).flatMap(n => n.lines),
      reviewed: readDraft<ExtractionState>(projectId, "extraction", sampleExtraction).drafts, since: reviews[pkg.id] ?? "",
      trades: new Map(procurement.packages.map(p => [p.id, p.name])),
      // Notes placed under Matched multiple trades since the last review (lib/multiple-trades chooseTrades keeps each choice).
      choices: (read?.choices ?? []).filter(c => !reviews[pkg.id] || c.at > reviews[pkg.id]),
    });
    const stamp = new Date().toISOString();
    const mark = () => { try { writeDraft(projectId, LESSON_REVIEWS_KEY, { ...readDraft<Record<string, string>>(projectId, LESSON_REVIEWS_KEY, {}), [pkg.id]: stamp }); } catch { /* storage full: reviewed again next time */ } };
    if (!hasSignals(signals)) { mark(); return none; }
    const memory = await memoryForScan(projectId);
    const known = lessonsFor(memory.entries, pkg);
    const existing: KnownLesson[] = known.map((e, i) => ({ id: `L${i + 1}`, text: e.text, seen: e.seen }));
    const answer = await aiJob<LessonsAnswer & { cost?: number | null }>("run-lessons", { trade: pkg.name, signals, existing }, args.signal);
    const run = stamp.replace(/\D/g, "").slice(0, 14);
    const inputs: MemoryInput[] = [
      ...answer.lessons.map((l, i): MemoryInput => ({ kind: "lesson", origin: "review", text: l.text, trades: l.allTrades ? [] : tradeTags(pkg), projectId: null, source: { project: projectId, trade: l.allTrades ? "" : pkg.name }, events: [`lesson:${pkg.id}:${run}:${i}`] })),
      // Broken again: the same lesson sent with a new event, so the memory counts it (seen) rather than adding it twice.
      ...answer.repeated.flatMap(id => { const e = known[Number(id.slice(1)) - 1]; return e ? [{ kind: "lesson" as const, origin: "review" as const, text: e.text, trades: e.trades, projectId: e.projectId, events: [`lesson-again:${pkg.id}:${run}:${e.id}`] }] : []; }),
    ];
    const kept = inputs.length ? await learnMemory(inputs) : { added: 0, seenAgain: 0 };
    mark();
    return { added: kept.added, repeated: kept.seenAgain, cost: answer.cost ?? 0 };
  } catch {
    return none;
  }
}

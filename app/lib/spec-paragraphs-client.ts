"use client";

// A trade's specification sections read paragraph by paragraph (lib/spec-paragraphs): each section's paragraphs go to the
// AI a request at a time, side by side in the tab's pool, and every paragraph gets a decision. A paragraph an answer left
// undecided is asked once more; what is still undecided after that is reported, never guessed.

import type { Dropped } from "./ai-jobs";
import type { ScopeRunResult } from "./ai-client";
import type { DraftInput } from "./extraction";
import { aiJob } from "./ai-more-client";
import { AI_REQUESTS_AT_ONCE, inAiPool } from "./ai-pool";
import { paragraphBatches, type ParagraphAnswer, type SentParagraph, type SpecParagraph } from "./spec-paragraphs";

type Request = { at: number; section: { section: string; title: string }; paragraphs: SentParagraph[] };
const numbered = (paragraphs: SpecParagraph[]): SentParagraph[] => paragraphs.map((x, i) => ({ ...x, p: `P${i + 1}` }));

/**
 * Reads `sections` (each with its paragraphs, lib/spec-paragraphs specParagraphs) for the trade, citing `document`.
 * Resolves to the run, lines in section and paragraph order. `onProgress` counts requests; a second ask adds to the total.
 */
export async function readSpecParagraphs(args: {
  pkg: { id: string; name: string; code: string }; document: { name: string; pages: number };
  sections: { section: string; title: string; paragraphs: SpecParagraph[] }[];
  brief?: string; memory?: string; signal?: AbortSignal; onProgress?: (done: number, total: number) => void;
}): Promise<ScopeRunResult> {
  const startedAt = new Date().toISOString();
  const first: Request[] = [];
  for (const s of args.sections) for (const batch of paragraphBatches(s.paragraphs)) first.push({ at: first.length, section: { section: s.section, title: s.title }, paragraphs: numbered(batch) });
  const answers: { at: number; drafts: DraftInput[] }[] = [], dropped: Dropped[] = [], failures: ScopeRunResult["failures"] = [];
  let model = "", done = 0, total = first.length, inARow = 0, stop = false, undecided = 0;
  args.onProgress?.(0, total);

  async function ask(queue: Request[], again: Request[] | null): Promise<void> {
    await Promise.all(Array.from({ length: Math.min(AI_REQUESTS_AT_ONCE, queue.length) }, async () => {
      for (let request = queue.shift(); request && !stop; request = queue.shift()) await inAiPool(async () => {
        if (stop || args.signal?.aborted) { stop = true; return; }
        try {
          const answer = await aiJob<ParagraphAnswer>("spec-paragraphs", { pkg: args.pkg, document: args.document.name, section: request.section, paragraphs: request.paragraphs, ...(args.brief ? { brief: args.brief } : {}), ...(args.memory ? { memory: args.memory } : {}) }, args.signal);
          model = answer.model || model; inARow = 0;
          answers.push({ at: request.at, drafts: answer.drafts.map(d => ({ ...d, key: `${d.key}@${request.at}` })) });
          dropped.push(...answer.dropped);
          const left = request.paragraphs.filter(x => answer.undecided.includes(x.p));
          if (left.length && again) { again.push({ at: request.at + 0.5, section: request.section, paragraphs: numbered(left) }); total++; }
          else undecided += left.length;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          failures.push({ section: request.section.section, pages: `${request.paragraphs[0].page}–${request.paragraphs.at(-1)!.page}`, error: message });
          // A missing key or a service that keeps failing stops the reading instead of failing every section.
          if (++inARow >= 3 || /missing|401|402|not configured/i.test(message)) stop = true;
        }
        args.onProgress?.(++done, total);
      });
    }));
  }
  const again: Request[] = [];
  await ask(first, again);
  if (again.length && !stop) await ask(again, null);
  if (undecided) dropped.push({ what: `${undecided} specification paragraph${undecided === 1 ? "" : "s"}`, reason: "The AI didn't decide them after being asked twice: read them in the section yourself." });

  const drafts = answers.sort((a, b) => a.at - b.at).flatMap(a => a.drafts);
  const base = { packageIds: [args.pkg.id], engine: { mode: "live" as const, model: model || "unknown" }, documents: [{ name: args.document.name, pages: args.document.pages }], startedAt, finishedAt: new Date().toISOString() };
  if (!drafts.length) return { input: { ...base, drafts: [], error: failures[0]?.error ?? "The AI found no scope items it could cite." }, dropped, failures };
  return { input: { ...base, drafts }, dropped, failures };
}

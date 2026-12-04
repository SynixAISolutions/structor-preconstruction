"use client";

// The automatic run's possible repeats in the browser (lib/possible-repeats; Danial, 27 Nov): after the run adds lines to a
// trade, its new lines are compared, for free by their words and then by the AI's repeated-lines job for those left, and the
// groups wait in the trade's detailed scope, saved for everyone in the project's "possible-repeats" draft. Nothing is merged
// here: a person merges or dismisses each group (app/ui/possible-repeats).

import { findRepeatedLines } from "./ai-more-client";
import { sampleExtraction } from "./data/extraction";
import { sampleProcurement } from "./data/procurement";
import type { ExtractionState } from "./extraction";
import { flagTrade, NO_POSSIBLE_REPEATS, POSSIBLE_REPEATS_KEY, type PossibleRepeats, type RunRepeats } from "./possible-repeats";
import type { Procurement } from "./procurement";
import { readDraft, writeDraft } from "./use-local-draft";

export { addRunRepeats } from "./possible-repeats";

/**
 * Flags one trade's possible repeats after scope run `runId` added lines to it. Resolves to the groups it left waiting and
 * what the AI cost; it never throws, so a failed check never fails the trade's reading.
 */
export const flagPossibleRepeats = (projectId: string, pkg: { id: string; name: string; code: string }, runId: string, signal?: AbortSignal): Promise<RunRepeats> => flagTrade({
  extraction: () => readDraft<ExtractionState>(projectId, "extraction", sampleExtraction),
  scopes: () => readDraft<Procurement>(projectId, "procurement", sampleProcurement).scopes,
  saved: () => readDraft<PossibleRepeats>(projectId, POSSIBLE_REPEATS_KEY, NO_POSSIBLE_REPEATS),
  save: state => writeDraft<PossibleRepeats>(projectId, POSSIBLE_REPEATS_KEY, state),
}, pkg.id, runId, batches => findRepeatedLines(pkg, batches, signal));

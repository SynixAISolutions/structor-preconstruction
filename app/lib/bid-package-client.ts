"use client";

// Asks the AI for a project's bid packages (lib/bid-package-ai) from its stored files: the sections of every
// current specification volume, each with what its own Summary article says it includes, and the current drawing index.

import { isGeneral, type BidPackagePlan } from "./bid-package-ai";
import { drawingRegister, specificationSections, type StoredDocument, type VolumeSection } from "./project-files";
import { readStoredText } from "./project-files-client";
import type { TradePackage } from "./procurement";
import { pageFurniture, sectionSummary, SUMMARY_LIMITS } from "./spec-paragraphs";
import { timed } from "./ai-pool";

/**
 * What each section includes, by section number (lib/spec-paragraphs sectionSummary), from the first pages of each.
 * A volume whose text can't be read gives none: its sections go by their titles, as before.
 */
export async function sectionSummaries(sections: VolumeSection[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const end = (s: VolumeSection) => Math.min(s.last, s.first + SUMMARY_LIMITS.pages - 1);
  await Promise.all([...Map.groupBy(sections, s => s.doc.id).values()].map(async group => {
    try {
      const text = await readStoredText(group[0].doc, { first: Math.min(...group.map(s => s.first)), last: Math.max(...group.map(end)) });
      // The lines every page of the volume prints (the architect, the project, the issue) aren't a section's words.
      const furniture = pageFurniture(text.filter(p => p.text.trim()));
      const byPage = new Map(text.map(p => [p.page, p]));
      for (const s of group) {
        const pages = Array.from({ length: end(s) - s.first + 1 }, (_, i) => byPage.get(s.first + i)).filter(p => !!p?.text.trim()) as { page: number; text: string }[];
        const summary = pages.length ? sectionSummary(pages, s.section, furniture) : "";
        if (summary) out.set(s.section, summary);
      }
    } catch { /* this volume's sections go by their titles */ }
  }));
  return out;
}

/** `memory`: the contractor's approved trade split and exclusions (lib/memory planMemory with PLAN_CHARS), when there are any. */
export const planBidPackages = (documents: StoredDocument[], packages: Pick<TradePackage, "id" | "name" | "code">[], signal?: AbortSignal, memory?: string): Promise<BidPackagePlan & { model: string }> => timed("bid-packages", async () => {
  const sections = specificationSections(documents);
  const summaries = await sectionSummaries(sections.filter(s => !isGeneral(s.section))).catch(() => new Map<string, string>());
  signal?.throwIfAborted();
  const input = {
    sections: sections.map(s => ({ section: s.section, title: s.title, ...(summaries.get(s.section) ? { includes: summaries.get(s.section) } : {}) })),
    sheets: drawingRegister(documents).map(r => ({ sheet: r.sheet, title: r.title, discipline: r.discipline })),
    packages: packages.map(p => ({ id: p.id, name: p.name, code: p.code })),
    ...(memory ? { memory } : {}),
  };
  const response = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job: "bid-packages", input }), signal });
  const body = await response.json().catch(() => ({ error: `The AI request failed (${response.status}).` }));
  if (!response.ok) throw new Error(body.error ?? `The AI request failed (${response.status}).`);
  return body;
});

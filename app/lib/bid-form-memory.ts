// A finished bid form teaches the AI memory (roadmap: "Every awarded job teaches the memory: each finished bid form imported
// into the AI memory, so the next job starts from everything the last one settled"). Once a trade's subcontract is
// executed, its approved bid-form lines go to the memory as the contractor's playbook, as Marcel's past bid sheets did
// (lib/bid-sheet-import): each line an example of how the contractor words the trade's work, and each specification section
// the lines cite an assignment ("<trade> carries <section>"). Everything arrives proposed, for an estimator to approve on
// the AI memory screen, company-wide; each entry's id comes from the project, trade and line, so sending the same form again
// adds nothing (the memory counts it seen again). Pure.

import { tradeName, tradeTags, type MemoryInput } from "./memory";
import { matchTradeByName } from "./bid-sheet-import";
import { STANDARD_TRADES, type Procurement, type TradePackage } from "./procurement";

/** A specification section a line's source names ("09 29 00 · §2.1.A", "07 21 00.13 · your bid forms"). */
const SECTION = /^\s*(\d{2} \d{2} \d{2}(?:\.\d{1,2})?)\b/;

/** The memory entries a trade's finished bid form teaches: its approved lines and the sections they cite. */
export function bidFormEntries(state: Pick<Procurement, "scopes">, pkg: Pick<TradePackage, "id" | "name" | "code">, project: { id: string; name: string }): MemoryInput[] {
  const lines = state.scopes.filter(s => s.packageId === pkg.id && !s.allTrades && s.status === "approved");
  const standard = STANDARD_TRADES.find(t => t.id === matchTradeByName(pkg.name)) ?? null;
  const trades = [...new Set([...tradeTags(pkg), ...(standard ? tradeTags(standard) : [])])];
  const source = { trade: pkg.name, project: project.name.slice(0, 120), form: "Executed subcontract's bid form" };
  const id = (kind: string, key: string) => `form:${project.id}:${pkg.id}:${kind}:${key}`;
  const sections = [...new Set(lines.flatMap(l => SECTION.exec(l.source)?.[1] ?? []))].sort();
  return [
    ...sections.map((section): MemoryInput => ({ kind: "assignment", origin: "import", section, trades, source, events: [id("section", section)], text: `${pkg.name} carries ${section}.` })),
    ...lines.map((line): MemoryInput => ({ kind: "example", origin: "import", trades, source, events: [id("line", line.id)], text: line.title, detail: line.detail.slice(0, 600) })),
  ];
}

/** The entries in requests the memory takes (200 at a time). */
export const memoryBatches = (entries: MemoryInput[], size = 200): MemoryInput[][] =>
  Array.from({ length: Math.ceil(entries.length / size) }, (_, i) => entries.slice(i * size, (i + 1) * size));

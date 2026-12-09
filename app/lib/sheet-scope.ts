// Drawing Flip's right panel, trade by trade (Marcel, 4 Dec review, item 3: "Yellow – Aluminum & Glazing, Green – Steel &
// Misc Metals", then that colour's items, then an item's detail), and what every mark on a sheet stands for.
//
// A sheet carries two kinds of marks. Drawing Flip regions (lib/drawing-flip) keep the ids of the bid-form lines they show.
// The read of every sheet (lib/sheet-reference-client) gives each trade its printed lines on the sheet, boxed in the trade's
// colour, and keeps nothing else: no line id, only the words. Marcel, 4 Dec: "only the yellow ones show their scope when I
// click; the green and the dark yellow, the precast panel connections, show nothing". The viewer only knew a region's links,
// so a printed line was a trade filter and nothing more: a trade showed scope only where its own reading had also placed
// regions there (Aluminum & Glazing read those sheets whole), and every line a trade got from the read of every sheet, or
// from Matched multiple trades (lib/multiple-trades choiceRun and settledRun write lines without highlights), pointed at
// nothing. A region placed from a finding set aside as a duplicate (lib/extraction addRunToBidForms) was linked to nothing
// too: the finding names no line. So every mark is matched to its bid-form lines here, by what the line's findings quote on
// this sheet, the same way for every trade. Pure.

import type { FlipRegion } from "./drawing-flip";
import type { Draft, ScopeDraft } from "./extraction";
import { noteTitle } from "./multiple-trades";
import type { Procurement, ScopeItem } from "./procurement";
import { sheetKey } from "./project-files";
import { sameWork } from "./same-work";

export type SheetPage = { sheet: string; documentName: string; pageNumber: number };
/** A mark on the sheet: a Drawing Flip region, or a printed line the read of every sheet gave a trade there. */
export type MarkRegion = Pick<FlipRegion, "id" | "packageId" | "scopeIds" | "label" | "evidence">;
export type SheetMark = { kind: "region"; region: MarkRegion } | { kind: "line"; packageId: string; line: string };
/**
 * One of a trade's items on a sheet: a bid-form line (`scopeId`) with its marks here, or a mark no bid-form line stands
 * behind yet (`scopeId` null: a region linked to nothing, a printed line no line quotes). `elsewhere`: for a printed line
 * with no line here, the trade's lines that say it for other sheets (Marcel, 9 Dec: AC110B, Level U1, has the wood slat
 * ceiling note; Carpentry's lines say it at Levels 01, 02 and 03).
 */
export type SheetItem = { key: string; packageId: string; scopeId: string | null; title: string; regionIds: string[]; lines: string[]; elsewhere: string[] };
/** A trade with scope on the sheet: its items, and how many marks it has there. */
export type SheetTrade = { packageId: string; items: SheetItem[]; marks: number };

const squeeze = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** A region's label for one of several places a quote is printed: "Title (2 of 3)" (lib/text-anchor pinFindings). */
const bareLabel = (label: string) => label.replace(/\s*\(\d+ of \d+\)$/, "");

/**
 * Whether a finding's quote is a printed line: the same letters and digits, or one holding the other (a quote of part of a
 * note, a line read with its keynote number). A short code must be the whole line, so "ACP-1" is never found in "ACP-10".
 */
export function quotesLine(quote: string, line: string): boolean {
  const q = squeeze(quote), l = squeeze(line);
  if (!q || !l) return false;
  return q === l || (q.length >= 8 && l.includes(q)) || (l.length >= 8 && q.includes(l));
}

/** The words a region's evidence quotes: “…” (lib/extraction placeHighlights writes `A1.1 p.4: “QUOTE”`). */
const evidenceQuotes = (evidence: string) => [...evidence.matchAll(/“([^”]+)”/g)].map(m => m[1]);

type Cited = { draft: ScopeDraft; quotes: string[] };

/** What a sheet's marks are matched against: the bid form, and the findings that quote this sheet. Built once per sheet. */
export type SheetIndex = {
  page: SheetPage;
  scopes: Map<string, ScopeItem>;
  /** The bid-form lines of each trade, all-trades lines included, in bid-form order. */
  byTrade: Map<string, ScopeItem[]>;
  /** The scope findings with a citation on this sheet, and their quotes here. */
  cited: Cited[];
  /** Region findings by the Drawing Flip region they became. */
  regionDrafts: Map<string, Extract<Draft, { kind: "region" }>>;
  drafts: Map<string, Draft>;
  /** Each line's place in the bid form, and the lines already looked up by their words. */
  order: Map<string, number>;
  twins: Map<string, ScopeItem | null>;
};

const onPage = (page: SheetPage) => {
  const key = sheetKey(page.sheet);
  return (c: { document: string; page: number; sheet: string | null }) => (!!c.sheet && sheetKey(c.sheet) === key) || (c.document === page.documentName && c.page === page.pageNumber);
};

export function sheetIndex(page: SheetPage, procurement: Pick<Procurement, "packages" | "scopes">, drafts: readonly Draft[]): SheetIndex {
  const scopes = new Map(procurement.scopes.map(s => [s.id, s]));
  const byTrade = new Map(procurement.packages.map(p => [p.id, procurement.scopes.filter(s => s.packageId === p.id || s.allTrades)]));
  const here = onPage(page), cited: Cited[] = [], regionDrafts: SheetIndex["regionDrafts"] = new Map();
  for (const d of drafts) {
    if (d.kind === "scope") { const quotes = d.citations.filter(here).map(c => c.quote); if (quotes.length) cited.push({ draft: d, quotes }); }
    else if (d.kind === "region" && d.acceptedId) regionDrafts.set(d.acceptedId, d);
  }
  return { page, scopes, byTrade, cited, regionDrafts, drafts: new Map(drafts.map(d => [d.id, d])), order: new Map(procurement.scopes.map((s, i) => [s.id, i])), twins: new Map() };
}

/** A trade's bid-form line saying `title`: the same words, else the same work (lib/same-work), as the bid form joins them. */
function twin(index: SheetIndex, packageId: string, title: string, source = ""): ScopeItem | null {
  const lines = index.byTrade.get(packageId) ?? [], words = squeeze(title), key = `${packageId}|${words}|${source}`;
  if (!words) return null;
  if (!index.twins.has(key)) index.twins.set(key, lines.find(s => squeeze(s.title) === words) ?? lines.find(s => sameWork(s.title, title, s.source, source)) ?? null);
  return index.twins.get(key)!;
}

/**
 * The bid-form line a scope finding became: the line it was accepted as or merged into, or, for a finding set aside because
 * the bid form already had it ("Already in the bid form", which names no line), that line by its words.
 */
function lineOf(index: SheetIndex, draft: ScopeDraft): ScopeItem | null {
  if (draft.acceptedId) return index.scopes.get(draft.acceptedId) ?? null;
  if (draft.status === "rejected" && draft.rejection?.reason === "duplicate") return twin(index, draft.packageId, draft.title, draft.source);
  return null;
}

/** Lines first in the mark's trade (or every trade's), then a line since moved to another trade; each once, in bid-form order. */
function inTradeFirst(index: SheetIndex, packageId: string, found: ScopeItem[]): ScopeItem[] {
  const unique = [...new Map(found.map(s => [s.id, s])).values()];
  const own = unique.filter(s => s.packageId === packageId || s.allTrades);
  return (own.length ? own : unique).sort((a, b) => (index.order.get(a.id) ?? 0) - (index.order.get(b.id) ?? 0));
}

/** The bid-form lines whose findings quote these words on this sheet, else the trade's line that says them. */
function linesQuoting(index: SheetIndex, packageId: string, words: string[]): ScopeItem[] {
  const found = index.cited.filter(c => c.quotes.some(q => words.some(w => quotesLine(q, w)))).flatMap(c => lineOf(index, c.draft) ?? []);
  if (found.length) return inTradeFirst(index, packageId, found);
  // A line written from a note keeps the note's words as its title (lib/multiple-trades noteTitle).
  for (const w of words) { const same = twin(index, packageId, noteTitle(w)) ?? twin(index, packageId, w); if (same) return [same]; }
  return [];
}

/** Letters a printed line needs before it is found inside a bid-form line's words: a code like "WDC-1" never is. */
export const SAYS_LETTERS = 8;

/** The drawing sheets a bid-form line's source names ("AC111B", "A-506 · your bid forms"); none for a spec section. */
const sourceSheets = (source: string) => source.split(" · ")[0].split(/[,;]\s*/).map(s => s.trim()).filter(s => /^[A-Z]{1,5}[-.]?\d/i.test(s)).map(sheetKey);

/**
 * The trade's bid-form lines that say a printed line in their own words (its letters and digits, keynote number left off,
 * inside the line's title), by where they come from: `here`, lines from this sheet or from no sheet (a spec section), which
 * stand for the note here; `elsewhere`, lines from other sheets only. Marcel, 9 Dec: the legend's "WOOD SLAT CEILING
 * SYSTEM" showed "Not in the bid form yet" beside Carpentry's "Furnish and install wood slat ceiling system at Level 01 Area
 * B" (from AC111B), which no finding on the sheet quotes; on AC110B, Level U1, no line is that sheet's.
 */
export function linesSaying(index: SheetIndex, packageId: string, line: string): { here: ScopeItem[]; elsewhere: ScopeItem[] } {
  const words = squeeze(noteTitle(line)), here: ScopeItem[] = [], elsewhere: ScopeItem[] = [];
  if (words.length < SAYS_LETTERS) return { here, elsewhere };
  const sheet = sheetKey(index.page.sheet);
  for (const s of index.byTrade.get(packageId) ?? []) {
    if (!squeeze(s.title).includes(words)) continue;
    const from = sourceSheets(s.source);
    (from.length && !from.includes(sheet) ? elsewhere : here).push(s);
  }
  return { here, elsewhere };
}

/**
 * The bid-form lines a mark stands for. A region: the lines it is linked to; one linked to nothing (placed from a duplicate
 * finding, or linked before its line was accepted) by its finding's lines, the words its evidence quotes, or its label. A
 * printed line: the lines whose findings quote it here, else the trade's lines from this sheet that say it in their own words.
 */
export function scopesForMark(index: SheetIndex, mark: SheetMark): ScopeItem[] {
  if (mark.kind === "line") {
    const quoted = linesQuoting(index, mark.packageId, [mark.line]);
    return quoted.length ? quoted : linesSaying(index, mark.packageId, mark.line).here;
  }
  const { region } = mark;
  const linked = region.scopeIds.flatMap(id => index.scopes.get(id) ?? []);
  if (linked.length) return linked;
  const finding = index.regionDrafts.get(region.id);
  const fromFinding = (finding?.scopeDraftIds ?? []).flatMap(id => { const d = index.drafts.get(id); return d?.kind === "scope" ? lineOf(index, d) ?? [] : []; });
  if (fromFinding.length) return inTradeFirst(index, region.packageId, fromFinding);
  const quoted = linesQuoting(index, region.packageId, [...(finding?.citations.map(c => c.quote) ?? []), ...evidenceQuotes(region.evidence)]);
  if (quoted.length) return quoted;
  const same = twin(index, region.packageId, bareLabel(region.label));
  return same ? [same] : [];
}

/**
 * Every trade with scope on a sheet, in the bid packages' order, each with its items: the bid-form lines its marks stand for
 * (in bid-form order), then the marks no line stands behind. `regions` are the sheet's regions as shown; `lines` each
 * trade's printed lines from the read of every sheet. `marks` counts a trade's own marks.
 */
export function sheetTrades(index: SheetIndex, regions: readonly MarkRegion[], lines: ReadonlyMap<string, readonly string[]> | undefined, packageOrder: readonly string[]): SheetTrade[] {
  const trades = new Map<string, { items: Map<string, SheetItem>; marks: number }>();
  // A line is listed in the trade it is in now (moved since it was read); an all-trades line under the trade whose mark it is.
  const owner = (s: ScopeItem, markTrade: string) => s.allTrades ? markTrade : s.packageId;
  const trade = (id: string) => trades.get(id) ?? (trades.set(id, { items: new Map(), marks: 0 }), trades.get(id)!);
  const item = (packageId: string, key: string, scopeId: string | null, title: string) => {
    const items = trade(packageId).items;
    return items.get(key) ?? (items.set(key, { key, packageId, scopeId, title, regionIds: [], lines: [], elsewhere: [] }), items.get(key)!);
  };
  for (const region of regions) {
    trade(region.packageId).marks++;
    const scopes = scopesForMark(index, { kind: "region", region });
    if (!scopes.length) item(region.packageId, `region:${region.id}`, null, bareLabel(region.label)).regionIds.push(region.id);
    for (const s of scopes) item(owner(s, region.packageId), s.id, s.id, s.title).regionIds.push(region.id);
  }
  for (const [packageId, printed] of lines ?? []) for (const line of printed) {
    trade(packageId).marks++;
    const scopes = scopesForMark(index, { kind: "line", packageId, line });
    if (!scopes.length) {
      const it = item(packageId, `line:${squeeze(line)}`, null, noteTitle(line));
      it.lines.push(line);
      for (const s of linesSaying(index, packageId, line).elsewhere) if (!it.elsewhere.includes(s.id)) it.elsewhere.push(s.id);
    }
    for (const s of scopes) { const it = item(owner(s, packageId), s.id, s.id, s.title); if (!it.lines.includes(line)) it.lines.push(line); }
  }
  const rank = (i: SheetItem) => i.scopeId ? index.order.get(i.scopeId) ?? 0 : index.order.size;
  return [...trades].sort(([a], [b]) => packageOrder.indexOf(a) - packageOrder.indexOf(b))
    .map(([packageId, t]) => ({ packageId, marks: t.marks, items: [...t.items.values()].sort((a, b) => rank(a) - rank(b)) }));
}

/**
 * Each trade's colour, as a slot in a palette of `size`: its place in the package list, so a trade keeps its colour from sheet
 * to sheet and screen to screen; but two trades on one sheet never share a colour there (the later takes the next free slot),
 * so "Yellow" names one trade on the sheet. Trades not on the sheet keep their own slot.
 */
export function colourSlots(packageIds: readonly string[], onSheet: readonly string[], size: number): Map<string, number> {
  const slots = new Map(packageIds.map((id, i) => [id, i % size]));
  const here = new Set(onSheet), taken = new Set<number>();
  for (const id of packageIds) {
    if (!here.has(id)) continue;
    let slot = slots.get(id)!;
    if (taken.has(slot) && taken.size < size) { while (taken.has(slot)) slot = (slot + 1) % size; slots.set(id, slot); }
    taken.add(slot);
  }
  return slots;
}

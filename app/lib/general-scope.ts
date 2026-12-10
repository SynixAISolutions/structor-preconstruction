// A trade's general scope (Marcel, 18 Nov meeting): "we need to have tabs here, one called detailed scope tab ... and one
// other tab called general scope", written the way his bid forms are: "very general, summarized" — his Whittier demolition
// form reads "asbestos abatement, historic building selective demolition, 1930s building full raze including foundation,
// trench cutting, removing windows ... site demolition", where the app lists "remove aluminum windows, frames, and sashes"
// again and again. The detailed items stay (he wants them for the subcontractors and for quantities); the AI lumps them
// into a few general lines, each saying which detailed items it covers, so nothing is lost and nothing invented.
// Kept on the trade package (TradePackage.general). Pure; the AI job is "general-scope" (lib/ai-jobs-more).

import { moveScope, type Procurement, type ScopeItem, type TradePackage } from "./procurement";

export type GeneralLine = { id: string; text: string; /** The detailed scope items (ids) this line covers. */ members: string[]; /** Changed by hand since the AI wrote it. */ edited?: boolean };
export type GeneralScope = { lines: GeneralLine[]; /** The detailed items it was written from (generalBasis), to tell when it's out of date. */ basis: string; at: string; by: string; model: string };

/**
 * The AI's input: the trade and its detailed items, numbered from 0 (the answer refers to them by number). `lines`: the
 * general lines already written, when the items are the ones the first answer left out (leftoverInput).
 */
export type GeneralScopeInput = { trade: string; code: string; items: { title: string; detail: string }[]; lines?: string[] };
// 19 Nov, tried live on Whittier's selective demolition (62 items): asked only to "stay general", the AI wrote 15 long
// sentences ("... the flagged door and frame at D.4.1, which must be measured and documented and held for architect
// approval before removal"). The prompt now asks for headings of at most 10 words and at most 10 lines; 12 is the hard cap.
// 19 Nov, the whole Whittier project read at once: Concrete has 567 items, Waterproofing 797, Electrical 898. With 400 at
// most, Concrete's general scope never saw its mixes, footings and slabs (items 401 to 567) and was mostly meetings and
// submittals. Every item goes now; above GENERAL_DETAIL_UNDER items only their titles, which is what the lines group by.
export const GENERAL_MAX_ITEMS = 1500, GENERAL_MAX_LINES = 12, GENERAL_DETAIL_UNDER = 300;

/** The detailed items a general scope is written from: the trade's own (not the all-trades ones, which are the General section). */
export const generalItems = (state: Pick<Procurement, "scopes">, packageId: string): ScopeItem[] =>
  state.scopes.filter(s => s.packageId === packageId && !s.allTrades);

/** A short fingerprint of the items, by id and words: a general scope written from other items is out of date. */
export function generalBasis(items: Pick<ScopeItem, "id" | "title">[]): string {
  let h = 2166136261;
  for (const ch of items.map(i => `${i.id}:${i.title}`).sort().join("|")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return `${items.length}:${h.toString(36)}`;
}

export function generalScopeInput(pkg: Pick<TradePackage, "name" | "code">, items: Pick<ScopeItem, "title" | "detail">[]): GeneralScopeInput {
  const sent = items.slice(0, GENERAL_MAX_ITEMS), detail = sent.length <= GENERAL_DETAIL_UNDER;
  return { trade: pkg.name, code: pkg.code, items: sent.map(i => ({ title: i.title, detail: detail ? i.detail : "" })) };
}

type AnswerLine = { text: string; members: number[] };
/**
 * The items the AI's lines left out, asked again with the lines it wrote (a long list can lose a few numbers): `index`
 * maps the second answer's numbers back to the first input's. Null when every item is in a line.
 */
export function leftoverInput(input: GeneralScopeInput, lines: AnswerLine[]): { input: GeneralScopeInput; index: number[] } | null {
  const covered = new Set(lines.flatMap(l => l.members));
  const index = input.items.map((_, n) => n).filter(n => !covered.has(n));
  if (!index.length || !lines.length) return null;
  return { input: { trade: input.trade, code: input.code, items: index.map(n => input.items[n]), lines: lines.map(l => l.text) }, index };
}

const sameLine = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();
/**
 * The second answer joined to the first: an item put in a line of the same words joins that line; a new line is added
 * while there is room (GENERAL_MAX_LINES). Numbers are the first input's again.
 */
export function mergeLeftovers(lines: AnswerLine[], more: AnswerLine[], index: number[]): AnswerLine[] {
  const out = lines.map(l => ({ text: l.text, members: [...l.members] }));
  for (const line of more) {
    const members = line.members.filter(m => Number.isInteger(m) && m >= 0 && m < index.length).map(m => index[m]);
    if (!members.length) continue;
    const same = out.find(l => sameLine(l.text, line.text));
    if (same) same.members.push(...members);
    else if (out.length < GENERAL_MAX_LINES) out.push({ text: line.text, members });
  }
  return out;
}

const newId = () => Math.random().toString(36).slice(2, 10);
const clean = (text: string) => text.trim().replace(/\s+/g, " ").slice(0, 400);

/**
 * The AI's lines on the package: each line's members (item numbers) become item ids; lines with no words or no item are
 * left out, and an item claimed twice stays with the first line. Replaces the package's general scope.
 */
export function applyGeneralScope(state: Procurement, packageId: string, lines: { text: string; members: number[] }[], model: string, by: string, at = new Date().toISOString()): Procurement {
  const items = generalItems(state, packageId).slice(0, GENERAL_MAX_ITEMS), used = new Set<number>();
  const out: GeneralLine[] = [];
  for (const line of lines.slice(0, GENERAL_MAX_LINES)) {
    const text = clean(line.text ?? "");
    const members = (line.members ?? []).filter(m => Number.isInteger(m) && m >= 0 && m < items.length && !used.has(m));
    if (!text || !members.length) continue;
    members.forEach(m => used.add(m));
    out.push({ id: newId(), text, members: members.map(m => items[m].id) });
  }
  if (!out.length) throw new Error("The AI's answer had no general lines that cover this trade's items.");
  const general: GeneralScope = { lines: out, basis: generalBasis(items), at, by, model };
  return { ...state, packages: state.packages.map(p => p.id === packageId ? { ...p, general } : p) };
}

/** Whether the package's general scope was written from different detailed items than it has now. */
export const generalStale = (state: Procurement, pkg: TradePackage): boolean =>
  !!pkg.general && pkg.general.basis !== generalBasis(generalItems(state, pkg.id));

/**
 * Keeps a trade's headings as they are for its detailed scope as it is now, without asking the AI (Test 25, 7 Dec: after
 * repeats were merged every trade said its scope had changed, though every line was still under a heading). Lines no
 * longer on the bid form leave the headings.
 */
export function keepGeneral(state: Procurement, packageId: string, by: string, at = new Date().toISOString()): Procurement {
  const items = generalItems(state, packageId), here = new Set(items.map(i => i.id));
  return change(state, packageId, g => ({ ...g, basis: generalBasis(items), at, by: by.trim() || g.by, lines: g.lines.map(l => ({ ...l, members: l.members.filter(m => here.has(m)) })) }));
}

/** Detailed items no general line covers (added since, or left out by the AI). */
export const uncovered = (state: Procurement, pkg: TradePackage): ScopeItem[] => {
  const covered = new Set(pkg.general?.lines.flatMap(l => l.members) ?? []);
  return generalItems(state, pkg.id).filter(i => !covered.has(i.id));
};

function change(state: Procurement, packageId: string, apply: (g: GeneralScope) => GeneralScope): Procurement {
  const pkg = state.packages.find(p => p.id === packageId);
  if (!pkg?.general) throw new Error("This trade has no general scope yet.");
  return { ...state, packages: state.packages.map(p => p.id === packageId ? { ...p, general: apply(pkg.general!) } : p) };
}
/** Rewords a line by hand; it keeps the items it covers. */
export const editGeneralLine = (state: Procurement, packageId: string, lineId: string, text: string): Procurement => {
  const t = clean(text);
  if (!t) throw new Error("Write the line, or remove it.");
  return change(state, packageId, g => ({ ...g, lines: g.lines.map(l => l.id === lineId ? { ...l, text: t, edited: true } : l) }));
};
export const removeGeneralLine = (state: Procurement, packageId: string, lineId: string): Procurement =>
  change(state, packageId, g => ({ ...g, lines: g.lines.filter(l => l.id !== lineId) }));
/** Adds a line of the estimator's own, covering no detailed item. */
export const addGeneralLine = (state: Procurement, packageId: string, text: string): Procurement => {
  const t = clean(text);
  if (!t) throw new Error("Write the line.");
  return change(state, packageId, g => ({ ...g, lines: [...g.lines, { id: newId(), text: t, members: [], edited: true }] }));
};

/**
 * Puts bid-form lines under one of their trade's headings, or under none (`lineId` null): they leave whichever heading
 * held them (Marcel, 7 Dec: "I created a header ... now if I want to move this to under this header, I can't").
 */
export function placeUnderHeading(state: Procurement, packageId: string, ids: string[], lineId: string | null): Procurement {
  if (!ids.length) throw new Error("Tick the lines to place.");
  const moving = new Set(ids);
  return change(state, packageId, g => {
    if (lineId && !g.lines.some(l => l.id === lineId)) throw new Error("That heading is no longer in this trade.");
    return { ...g, lines: g.lines.map(l => ({ ...l, members: [...l.members.filter(m => !moving.has(m)), ...(l.id === lineId ? ids : [])] })) };
  });
}

/**
 * Moves bid-form lines to another trade together (Marcel, 7 Dec: "I want to move this whole group to another trade ... I
 * can't do that", and ticking two lines moved only one). Each line moves as Move does (lib/procurement moveScope: a draft
 * there, its estimator told). A heading all of whose lines move goes with them, worded as it was; the other lines go
 * under `under`, a heading of the receiving trade, or under none.
 */
export function moveLinesToTrade(state: Procurement, ids: string[], toPackageId: string, by: string, under: string | null = null, at = new Date().toISOString()): { state: Procurement; headings: string[] } {
  if (!ids.length) throw new Error("Tick the lines to move.");
  const moving = new Set(ids);
  const source = state.packages.find(p => p.id === state.scopes.find(s => s.id === ids[0])?.packageId);
  const carried = (source?.general?.lines ?? []).filter(l => l.members.length && l.members.every(m => moving.has(m)));
  let next = ids.reduce((s, id) => moveScope(s, id, toPackageId, by, at), state);
  // The trade they leave lets go of them, and of the headings that went with them.
  if (source?.general && source.id !== toPackageId) next = change(next, source.id, g => ({ ...g, lines: g.lines.filter(l => !carried.includes(l)).map(l => ({ ...l, members: l.members.filter(m => !moving.has(m)) })) }));
  const inCarried = new Set(carried.flatMap(l => l.members)), loose = ids.filter(id => !inCarried.has(id));
  const dest = next.packages.find(p => p.id === toPackageId)!;
  if (!carried.length && !(under && dest.general)) return { state: next, headings: [] };
  const general: GeneralScope = dest.general ?? { lines: [], basis: generalBasis(generalItems(next, dest.id)), at, by, model: "estimator" };
  const lines = [
    ...general.lines.map(l => l.id === under ? { ...l, members: [...l.members.filter(m => !moving.has(m)), ...loose] } : l),
    ...carried.map(l => ({ id: newId(), text: l.text, members: l.members, edited: true })),
  ];
  return { state: { ...next, packages: next.packages.map(p => p.id === dest.id ? { ...p, general: { ...general, lines } } : p) }, headings: carried.map(l => l.text) };
}

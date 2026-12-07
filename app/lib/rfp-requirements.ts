// Everything the RFP asks for, as one list (Marcel's process doc: "Area to upload RFP, divides list of requirements
// into one comprehensive list of items that are required on the job. Includes all major items as well such as saivings
// clause, subcontractor qualifications, even items to be submitted before winning the contract."). The AI lists them
// from the RFP and its addenda, each with the page and words it comes from (lib/ai-jobs-more "rfp-requirements").
// A later reading keeps what people recorded and flags what it no longer finds. Pure.
//
// Marcel, 4 Dec (his change list, item 5, "RFP requirements: group them"): pre-award, everything needed to win the job,
// each with the department whose ball is in court (Marketing for the company portfolio and personnel resumes,
// Pre-construction for the budget, Operations for the schedule, Contracts & Compliance); post-award, by phase (Concept
// design, Schematic design, DD, GMP, Post-GMP) with the submissions each phase requires. A reading since then says where
// each line goes; lines read before, or where the AI didn't say, are placed by fixed rules over their words and category
// (placementOf), so every saved list is grouped without reading the RFP again. A person can move any line.

import { normalizeFact } from "./rfp";

/** What the AI files each line under when it reads the RFP: the kind of requirement. */
export const REQUIREMENT_GROUPS = ["Proposal submission", "Contract & legal", "Subcontractors & participation", "Costs to include", "Schedule & deadlines", "Job requirements"] as const;
export type RequirementGroup = (typeof REQUIREMENT_GROUPS)[number];
export const REQUIREMENT_STATUSES = [{ value: "open", label: "Open" }, { value: "done", label: "Done" }, { value: "na", label: "Not applicable" }] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number]["value"];

/** When a line is needed: to win the job, after award, or neither (it stays on the list under Other). */
export const REQUIREMENT_STAGES = ["pre-award", "post-award", "other"] as const;
export type RequirementStage = (typeof REQUIREMENT_STAGES)[number];
export const STAGE_LABELS: Record<RequirementStage, string> = { "pre-award": "Pre-award", "post-award": "Post-award", other: "Other" };
/** Whose ball is in court for a pre-award line (Marcel, 4 Dec). */
export const DEPARTMENTS = ["Marketing", "Pre-construction", "Operations", "Contracts & Compliance"] as const;
export type Department = (typeof DEPARTMENTS)[number];
/** The post-award phases, in the order the job goes through them (Marcel, 4 Dec: "Concept design → Schematic design → DD → GMP → Post-GMP"). */
export const PHASES = ["Concept design", "Schematic design", "Design development", "GMP", "Post-GMP"] as const;
export type Phase = (typeof PHASES)[number];
/** Where a line sits: a pre-award line always has a department, a post-award line always has a phase. */
export type Placement = { stage: RequirementStage; department: Department | null; phase: Phase | null };
const OTHER: Placement = { stage: "other", department: null, phase: null };

/** The department a pre-award line of each category goes to when its words don't say. */
export const DEPARTMENT_FOR_GROUP: Record<RequirementGroup, Department> = {
  "Proposal submission": "Marketing", "Contract & legal": "Contracts & Compliance", "Subcontractors & participation": "Contracts & Compliance",
  "Costs to include": "Pre-construction", "Schedule & deadlines": "Operations", "Job requirements": "Operations",
};
/**
 * Before 4 Dec each line had a team (Contracts, Marketing or Preconstruction) that started as its category's. A team a
 * person changed is read as that line's department, so a hand-over made then still holds.
 */
const LEGACY_TEAM_FOR_GROUP: Record<RequirementGroup, string> = {
  "Proposal submission": "Marketing", "Contract & legal": "Contracts", "Subcontractors & participation": "Contracts",
  "Costs to include": "Preconstruction", "Schedule & deadlines": "Preconstruction", "Job requirements": "Preconstruction",
};
const LEGACY_TEAMS: Record<string, Department> = { Contracts: "Contracts & Compliance", Marketing: "Marketing", Preconstruction: "Pre-construction" };

/** `stage`, `department` and `phase` as the AI gave them; absent on lines read before 4 Dec. */
export type FoundRequirement = { text: string; group: RequirementGroup; due: string | null; page: number; quote: string; stage?: RequirementStage; department?: Department | null; phase?: Phase | null };
export type RfpRequirement = FoundRequirement & {
  id: string; status: RequirementStatus; note: string; origin: "ai" | "manual";
  /** The file it was read from, and the revisions of that file; empty for a line added by hand. */
  docId: string; docName: string; series: string;
  /** The latest full reading of its file no longer finds it. */
  missing: boolean;
  /** Lines saved before 4 Dec: their team (see LEGACY_TEAM_FOR_GROUP). */
  team?: string;
};
/**
 * One reading of a file. `failedPages` were not read, so that reading flagged nothing as missing. `upTo`: the most pages it
 * could read (MAX_REQUIREMENT_PAGES then); readings before 7 Dec stopped at 150 and have none.
 */
export type RequirementReading = { docId: string; docName: string; model: string; at: string; pages: number; failedPages: number; capped: boolean; upTo?: number; cost: number | null };
export type RequirementsState = { items: RfpRequirement[]; readings: RequirementReading[] };
export const EMPTY_REQUIREMENTS: RequirementsState = { items: [], readings: [] };
export const REQUIREMENTS_KEY = "rfp-requirements";

/**
 * How much of a file is read, and how many pages go in one request, so one answer has room for every line on them. The
 * whole RFP (Danial, 7 Dec: "why does it say only first 150 pages are read"): 150 pages cost about $0.07 with Haiku.
 */
export const MAX_REQUIREMENT_PAGES = 1000, REQUIREMENT_BATCH_PAGES = 8;
/** The most pages a reading saved before 7 Dec read. */
export const EARLIER_REQUIREMENT_PAGES = 150;
/** The most pages a reading could read. */
export const readingLimit = (reading: Pick<RequirementReading, "upTo">) => reading.upTo ?? EARLIER_REQUIREMENT_PAGES;

const squeeze = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const clean = (value: unknown, max: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
/** The same wording gets the same id in every browser, so two readings merge in the shared copy instead of doubling. */
const idOf = (text: string) => {
  let hash = 2166136261;
  for (const c of squeeze(text)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return `req-${(hash >>> 0).toString(36)}`;
};
const named = <T extends string>(list: readonly T[], value: unknown): T | undefined =>
  typeof value === "string" ? list.find(v => v.toLowerCase() === value.trim().toLowerCase()) : undefined;

// ── Placing a line by its words ─────────────────────────────────────────────
// The rules read the line's own sentence (not the quote, which carries the words around it) and its category.
// 1. Words that tie it to the proposal itself ("with the proposal", "proposals are due", bid bond, interview, resumes)
//    make it pre-award, whatever else it names: "include the GMP approach in the proposal" is still for winning the job.
// 2. Else a phase it names makes it post-award: "after the GMP" is Post-GMP; otherwise the earliest phase it names
//    (estimates "at SD, DD and GMP" are first due at SD); construction documents are what the GMP is priced on;
//    construction, closeout and warranty work is Post-GMP.
// 3. Else its category: proposal, contract, participation and cost lines are what the proposal commits to (pre-award);
//    a dated deadline is before award; anything else is Other.

const PRE_AWARD_WORDS = new RegExp([
  String.raw`\b(with|in|within|as part of) (the|its|your|their|each|a|this) (proposal|response|submission|bid|SOQ|statement of qualifications|qualifications package)\b`,
  String.raw`(?<!\b(GMP|subcontractors?|trade) )\b(proposals?|responses?|submissions?|bids?|SOQs?)\b.{0,24}\b(due|submitted|received|delivered|opened|valid|firm)\b`,
  String.raw`\b(prior to|before) (the )?(contract )?(award|selection|interviews?)\b`,
  String.raw`\b(bid|proposal) (bond|security|guarantee)\b`,
  String.raw`\b(interviews?|short-?list\w*|oral presentations?|selection committee)\b`,
  String.raw`\bpre-?(bid|proposal|submission)\b`,
  String.raw`\b(questions|RFIs|inquiries)\b.{0,30}\b(due|submitted|received|deadline|no later than|by)\b`,
  String.raw`\bdeadline for (questions|RFIs|inquiries|submissions|proposals|responses)\b`,
  String.raw`\b(fee|cost|price|technical|management) proposal\b|\b(CM|CMAR|construction manager'?s?|contractor'?s?|proposed|preconstruction( services)?) fees?\b`,
  String.raw`\b(statement of qualifications|portfolio|r[eé]sum[eé]s?)\b`,
].join("|"), "i");
const POST_GMP_EXPLICIT = /\bpost[- ]?GMP\b|\b(after|following|upon) (the )?((acceptance|approval|execution) of (the )?)?GMP\b/i;
// The abbreviations only in capitals ("SD", "DD", "CD"), the words in any case.
const PHASE_WORDS: [Phase, RegExp[]][] = [
  ["Concept design", [/\bconcept(ual)?[- ](design|phase|stage|estimates?|budgets?|documents?|drawings|plans?|submissions?|costs?)\b|\bpre-?design\b|\bprogramming phase\b/i]],
  ["Schematic design", [/\bschematic\b/i, /\bSDs?\b/]],
  ["Design development", [/\bdesign development\b/i, /\bDDs?\b/]],
  ["GMP", [/\bGMP\b|\bguaranteed maximum price\b|\bconstruction documents?\b/i, /\bCDs?\b/]],
];
const CONSTRUCTION_WORDS = new RegExp([
  String.raw`\b(during|throughout) construction\b|\bconstruction (phase|period)\b|\bbuy-?out\b|\bnotice to proceed\b|\bNTP\b|\bmobiliz\w*`,
  String.raw`\bclose-?out\b|\bas-?builts?\b|\bwarrant(y|ies)\b|\bO&M\b|\boperations? and maintenance\b|\b(substantial|final) completion\b|\bpunch ?list\b`,
  String.raw`\bcertified payrolls?\b|\bpay(ment)? (applications?|requisitions?)\b|\brequisitions?\b|\b(monthly|weekly|daily|quarterly) (\w+ ){0,2}(reports?|updates?)\b`,
  String.raw`\bsubmittals?\b|\bshop drawings?\b|\bcommissioning\b|\bbaseline schedule\b|\bschedule updates?\b|\blook-?ahead\b|\bchange orders?\b|\blien (waivers?|releases?)\b`,
  String.raw`\bsite[- ]specific safety plan\b|\bcomplete (the )?(work|project|construction)\b|\battic stock\b|\bspare parts\b`,
].join("|"), "i");
const DEADLINE_WORDS = /\b(due|deadline|no later than)\b/i;

/** The post-award phase a line's words name, or null. */
export function phaseFor(text: string): Phase | null {
  if (POST_GMP_EXPLICIT.test(text)) return "Post-GMP";
  const earliest = PHASE_WORDS.find(([, words]) => words.some(w => w.test(text)));
  if (earliest) return earliest[0];
  return CONSTRUCTION_WORDS.test(text) ? "Post-GMP" : null;
}

/** Each department's words. The one naming most of its words takes a pre-award line. */
const DEPARTMENT_WORDS: Record<Department, RegExp> = {
  "Marketing": /\b(portfolio|r[eé]sum[eé]s?|personnel|key staff|staff|team members?|project team|organi[sz]ation(al)? chart|org chart|experience|references?|past performance|similar projects?|project examples?|case stud\w+|qualifications|statement of qualifications|SOQ|firm (history|profile|overview)|company (profile|history|overview|information)|interviews?|presentations?|narrative|write-?ups?|cover letter|executive summary|page limits?|pages|font|format|copies|binders?|tabs|USB|flash drive|electronic copy|project (manager|executive)|superintendent|marketing)\b/gi,
  "Pre-construction": /\b(budgets?|costs?|pric(e|es|ing)|fees?|general conditions|general requirements|allowances?|unit prices?|alternates?|estimates?|estimating|escalation|contingenc(y|ies)|mark-?ups?|rates?|bid form|value engineering|cost model|quantit(y|ies)|take-?offs?|pre-?bid|pre-?proposal|site visit|job walk|walk-?through|questions|RFIs?|inquiries|bid opening|lump sum|GMP|guaranteed maximum price)\b/gi,
  "Operations": /\b(schedul(e|es|ing)|timeline|durations?|phasing|sequenc\w+|milestones?|logistics|safety|EMR|experience modification( rate)?|quality (control|assurance)|QA\/QC|staffing plan|mobiliz\w+|means and methods|construction (approach|methodology|management plan)|site (plan|utilization)|work(ing)? hours|completion|CPM|critical path|look-?ahead|BIM|coordination)\b/gi,
  "Contracts & Compliance": /\b(bonds?|bonding|surety|insurance|insured|indemnif\w+|liquidated damages|retainage|savings clause|contracts?|agreements?|terms and conditions|exceptions?|licen[cs]\w*|certif\w+|CBE|MBE|WBE|SBE|DBE|LSDBE|SDVOSB|HUBZone|minority|women[- ]owned|disadvantaged|small business|first source|participation|utilization|wages?|Davis[- ]Bacon|prevailing|payrolls?|affidavits?|EEO|equal employment|compliance|laws?|ordinances?|regulations?|tax(es)?|W-9|debar\w+|conflicts? of interest|lobbying|collusion|subcontract\w*|prequalif\w+|financial|audited|legal)\b/gi,
};
/** Words that only say it goes in the response: Marketing puts the response together, when no department's own words show. */
const RESPONSE_WORDS = /\b(proposals?|responses?|submissions?|submit\w*|RFP|SOQ)\b/i;
const DEPARTMENT_ORDER: Department[] = ["Contracts & Compliance", "Pre-construction", "Operations", "Marketing"];

/** The department a pre-award line goes to by its words, else by its category. */
export function departmentFor(item: { text: string; group: RequirementGroup }): Department {
  const score = (d: Department) => new Set((item.text.match(DEPARTMENT_WORDS[d]) ?? []).map(w => w.toLowerCase())).size;
  const best = Math.max(...DEPARTMENTS.map(score));
  if (best > 0) {
    const tied = DEPARTMENTS.filter(d => score(d) === best), own = DEPARTMENT_FOR_GROUP[item.group];
    return tied.includes(own) ? own : DEPARTMENT_ORDER.find(d => tied.includes(d))!;
  }
  return RESPONSE_WORDS.test(item.text) ? "Marketing" : DEPARTMENT_FOR_GROUP[item.group];
}

/** Where the rules put a line, from its words and category alone. */
export function suggestPlacement(item: { text: string; group: RequirementGroup; due?: string | null }): Placement {
  if (PRE_AWARD_WORDS.test(item.text)) return { stage: "pre-award", department: departmentFor(item), phase: null };
  const phase = phaseFor(item.text);
  if (phase) return { stage: "post-award", department: null, phase };
  const preAward = item.group === "Proposal submission" || item.group === "Contract & legal" || item.group === "Subcontractors & participation" || item.group === "Costs to include"
    || (item.group === "Schedule & deadlines" && (!!item.due || DEADLINE_WORDS.test(item.text)));
  return preAward ? { stage: "pre-award", department: departmentFor(item), phase: null } : OTHER;
}

/**
 * Where a line sits: what a person or the AI set on it, the rest from the rules. A pre-award line without a department
 * takes the one its words give; a post-award line whose phase can't be told goes to Other rather than disappearing.
 */
export function placementOf(item: Pick<RfpRequirement, "text" | "group" | "due" | "stage" | "department" | "phase" | "team">): Placement {
  const stage = named(REQUIREMENT_STAGES, item.stage) ?? suggestPlacement(item).stage;
  if (stage === "pre-award") {
    const handed = item.team && item.team !== LEGACY_TEAM_FOR_GROUP[item.group] ? LEGACY_TEAMS[item.team] : undefined;
    return { stage, department: named(DEPARTMENTS, item.department) ?? handed ?? departmentFor(item), phase: null };
  }
  if (stage === "post-award") {
    const phase = named(PHASES, item.phase) ?? phaseFor(item.text);
    return phase ? { stage, department: null, phase } : OTHER;
  }
  return OTHER;
}

/** A placement as one value, for a single choice of department or phase: "pre-award:Marketing", "post-award:GMP", "other". */
export const placementKey = (p: Placement): string => p.stage === "pre-award" ? `pre-award:${p.department}` : p.stage === "post-award" ? `post-award:${p.phase}` : "other";
export function parsePlacementKey(key: string): Placement | null {
  const [stage, rest = ""] = key.split(/:(.*)/s);
  if (stage === "other" && !rest) return OTHER;
  if (stage === "pre-award") { const department = named(DEPARTMENTS, rest); return department ? { stage, department, phase: null } : null; }
  if (stage === "post-award") { const phase = named(PHASES, rest); return phase ? { stage, department: null, phase } : null; }
  return null;
}
/** The choices, by stage, for a select with option groups. */
export const PLACEMENT_CHOICES: { stage: RequirementStage; label: string; options: { key: string; label: string }[] }[] = [
  { stage: "pre-award", label: "Pre-award · ball in court", options: DEPARTMENTS.map(department => ({ key: `pre-award:${department}`, label: department })) },
  { stage: "post-award", label: "Post-award · phase", options: PHASES.map(phase => ({ key: `post-award:${phase}`, label: phase })) },
  { stage: "other", label: "Other", options: [{ key: "other", label: "Other" }] },
];
/** "Marketing", "GMP" or "Other": what a line's placement is called on its own. */
export const placementLabel = (p: Placement): string => p.department ?? p.phase ?? "Other";

export const requirementBatches = <T,>(pages: T[], size = REQUIREMENT_BATCH_PAGES): T[][] =>
  Array.from({ length: Math.ceil(pages.length / size) }, (_, i) => pages.slice(i * size, (i + 1) * size));

/** What survives of the AI's answer: a known group, once each, with its quote on the page it cites. A due date stays
 * only when the quote holds its day; the requirement stands without it. A stage, department or phase it doesn't know,
 * or that doesn't fit the stage, is dropped and the rules place the line instead. */
export function screenRequirements(output: unknown, pages: { page: number; text: string }[]): FoundRequirement[] {
  const list = (output as { requirements?: unknown })?.requirements, seen = new Set<string>();
  return (Array.isArray(list) ? list : []).slice(0, 200).flatMap(entry => {
    const o = (entry ?? {}) as Record<string, unknown>;
    const text = clean(o.text, 300), quote = clean(o.quote, 500), page = Number(o.page);
    const group = REQUIREMENT_GROUPS.find(g => g === o.group), source = pages.find(p => p.page === page);
    if (!text || !group || !source || squeeze(quote).length < 6 || !squeeze(source.text).includes(squeeze(quote)) || seen.has(squeeze(text))) return [];
    seen.add(squeeze(text));
    const date = o.due === null || o.due === undefined ? null : normalizeFact("due", o.due);
    const due = typeof date === "string" && new RegExp(`(^|\\D)0?${Number(date.slice(8))}(\\D|$)`).test(quote) ? date : null;
    const stage = named(REQUIREMENT_STAGES, o.stage);
    const department = stage === "pre-award" ? named(DEPARTMENTS, o.department) : undefined;
    const phase = stage === "post-award" ? named(PHASES, o.phase) : undefined;
    return [{ text, group, due, page, quote, ...(stage && { stage }), ...(department && { department }), ...(phase && { phase }) }];
  });
}

const placementFields = (p: Partial<Placement>): Pick<FoundRequirement, "stage" | "department" | "phase"> =>
  p.stage ? { stage: p.stage, department: p.department ?? null, phase: p.phase ?? null } : {};

/** Puts one reading of a file in the list. A line found again keeps its status, note and placement and takes its new
 * page (a line read before 4 Dec takes the new reading's placement, having none of its own); a new one starts open.
 * After a full reading, lines of that file it didn't find are flagged (a dropped requirement, or the AI missing it: a
 * person decides), never removed. */
export function mergeReading(state: RequirementsState, doc: { id: string; name: string; series: string }, found: FoundRequirement[], reading: Pick<RequirementReading, "model" | "at" | "pages" | "failedPages" | "capped" | "upTo" | "cost">): { state: RequirementsState; added: number; kept: number; missing: number } {
  const items = [...state.items], taken = new Set<string>();
  let added = 0, kept = 0;
  for (const line of found) {
    const text = squeeze(line.text), quote = squeeze(line.quote);
    const match = items.find(i => !taken.has(i.id) && squeeze(i.text) === text)
      ?? items.find(i => !taken.has(i.id) && i.origin === "ai" && i.series === doc.series && squeeze(i.quote) === quote);
    if (match) {
      // The same wording seen twice in this reading, or repeated by another file, stays one line where it first came from.
      taken.add(match.id);
      kept++;
      if (match.series === doc.series) items[items.indexOf(match)] = { ...match, ...(match.stage ? {} : placementFields(line)), docId: doc.id, docName: doc.name, page: line.page, quote: line.quote, due: line.due ?? match.due, missing: false };
      continue;
    }
    if (items.some(i => squeeze(i.text) === text)) continue;
    const item: RfpRequirement = { ...line, id: idOf(line.text), status: "open", note: "", origin: "ai", docId: doc.id, docName: doc.name, series: doc.series, missing: false };
    items.push(item);
    taken.add(item.id);
    added++;
  }
  let missing = 0;
  const flagged = items.map(i => {
    if (reading.failedPages > 0 || i.origin !== "ai" || i.series !== doc.series || taken.has(i.id) || i.status === "na") return i;
    missing++;
    return { ...i, missing: true };
  });
  return { state: { items: flagged, readings: [...state.readings.filter(r => r.docId !== doc.id), { docId: doc.id, docName: doc.name, ...reading }] }, added, kept, missing };
}

/**
 * The newest revisions not read yet, oldest upload first. A file whose reading stopped at a lower page limit than today's
 * is read again (the lines found before keep their status, note and placement: mergeReading).
 */
export const unreadFiles = <T extends { id: string; uploadedAt: string }>(files: T[], state: RequirementsState): T[] =>
  files.filter(f => !state.readings.some(r => r.docId === f.id && !(r.capped && readingLimit(r) < MAX_REQUIREMENT_PAGES))).sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));

/** Adds a line by hand; throws when it has no words or is already on the list. Without a placement the rules place it. */
export function addRequirement(state: RequirementsState, input: { text: string; group: RequirementGroup; placement?: Placement | null; due?: string | null }): RequirementsState {
  const text = clean(input.text, 300);
  if (!text) throw new Error("Write the requirement.");
  if (state.items.some(i => squeeze(i.text) === squeeze(text))) throw new Error("That requirement is already on the list.");
  return { ...state, items: [...state.items, { text, group: input.group, due: input.due || null, page: 0, quote: "", ...placementFields(input.placement ?? {}), id: idOf(text), status: "open", note: "", origin: "manual", docId: "", docName: "", series: "", missing: false }] };
}

export function updateRequirement(state: RequirementsState, id: string, patch: Partial<Pick<RfpRequirement, "status" | "note" | "due">>): RequirementsState {
  return { ...state, items: state.items.map(i => i.id === id ? { ...i, ...patch } : i) };
}

/** Moves a line to a department (pre-award), a phase (post-award) or Other. It stays there through later readings. */
export function placeRequirement(state: RequirementsState, id: string, placement: Placement): RequirementsState {
  const valid = parsePlacementKey(placementKey(placement));
  if (!valid) throw new Error("Choose a department for a pre-award line, or a phase for a post-award one.");
  return { ...state, items: state.items.map(i => i.id === id ? { ...i, ...placementFields(valid) } : i) };
}

/** Only a line added by hand, or one its file no longer holds: the AI's lines are marked Not applicable, so the record stays. */
export const canRemove = (item: RfpRequirement) => item.origin === "manual" || item.missing;
export function removeRequirement(state: RequirementsState, id: string): RequirementsState {
  return { ...state, items: state.items.filter(i => i.id !== id || !canRemove(i)) };
}

/** `place`: a stage ("pre-award"), a department or phase ("pre-award:Marketing", "post-award:GMP"), or "other". */
export type RequirementFilter = { query?: string; place?: string; status?: RequirementStatus | "missing" | "" };
export function filterRequirements(items: RfpRequirement[], { query = "", place = "", status = "" }: RequirementFilter): RfpRequirement[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(i => {
    if (place) { const p = placementOf(i); if (place !== p.stage && place !== placementKey(p)) return false; }
    return (!status || (status === "missing" ? i.missing : i.status === status))
      && words.every(w => `${i.text} ${i.quote} ${i.note} ${i.docName}`.toLowerCase().includes(w));
  });
}

export type RequirementSection = { key: string; stage: RequirementStage; title: string; items: RfpRequirement[]; open: number };
const byFile = (a: RfpRequirement, b: RfpRequirement) => Number(!a.docId) - Number(!b.docId) || a.docName.localeCompare(b.docName) || a.page - b.page;
/**
 * The list as Marcel groups it: Pre-award first, by department (the department shows on each line); then one section
 * per post-award phase, in the job's order; then Other. Within each, by file and page, hand-added lines last. Empty
 * sections are left out.
 */
export function requirementSections(items: RfpRequirement[]): RequirementSection[] {
  const placed = items.map(item => ({ item, p: placementOf(item) }));
  const section = (key: string, stage: RequirementStage, title: string, lines: RfpRequirement[]): RequirementSection =>
    ({ key, stage, title, items: lines, open: lines.filter(i => i.status === "open").length });
  const pre = placed.filter(x => x.p.stage === "pre-award").sort((a, b) => DEPARTMENTS.indexOf(a.p.department!) - DEPARTMENTS.indexOf(b.p.department!) || byFile(a.item, b.item)).map(x => x.item);
  return [
    section("pre-award", "pre-award", "Pre-award", pre),
    ...PHASES.map(phase => section(`post-award:${phase}`, "post-award", phase, placed.filter(x => x.p.phase === phase).map(x => x.item).sort(byFile))),
    section("other", "other", "Other", placed.filter(x => x.p.stage === "other").map(x => x.item).sort(byFile)),
  ].filter(s => s.items.length);
}

/** The project's own deadlines, which a pre-award line without a date of its own takes (projectDue). */
export type ProjectDates = { due: string; rfi: string };
const QUESTION_WORDS = /\b(questions?|RFIs?|inquiries|requests? for (information|clarification))\b/i;
const AFTER_PROPOSAL_WORDS = /\b(interviews?|short-?list\w*|oral presentations?|selection committee)\b/i;

/**
 * When a line is due if its own words give no date (Marcel, 7 Dec: "it's still not setting the dates"; the reader keeps a
 * date only when the line's quote states it, and most proposal items, "Provide an executive summary ...", don't). What is
 * needed to win the job comes with the proposal, so a pre-award line is due by the project's bid deadline, a question or
 * RFI by the pre-bid RFI deadline. Interviews come after the proposal, and post-award and Other lines have no project date
 * to take: null.
 */
export function projectDue(item: Pick<RfpRequirement, "text" | "group" | "due" | "stage" | "department" | "phase" | "team">, dates: ProjectDates): string | null {
  if (item.due || placementOf(item).stage !== "pre-award" || AFTER_PROPOSAL_WORDS.test(item.text)) return null;
  return (QUESTION_WORDS.test(item.text) ? dates.rfi : "") || dates.due || null;
}
/** A line's date: its own, or the project's (projectDue). */
export const dueOf = (item: RfpRequirement, dates?: ProjectDates) => item.due ?? (dates ? projectDue(item, dates) : null);

export function requirementSummary(items: RfpRequirement[], today: string, dates?: ProjectDates) {
  const count = (test: (i: RfpRequirement) => boolean) => items.filter(test).length;
  const placed = items.map(item => ({ item, p: placementOf(item) }));
  const tally = (test: (x: (typeof placed)[number]) => boolean) => ({ open: placed.filter(x => test(x) && x.item.status === "open").length, total: placed.filter(test).length });
  return {
    total: items.length, open: count(i => i.status === "open"), done: count(i => i.status === "done"), na: count(i => i.status === "na"), missing: count(i => i.missing),
    overdue: count(i => { const due = dueOf(i, dates); return i.status === "open" && !!due && due < today; }),
    stages: REQUIREMENT_STAGES.map(stage => ({ stage, ...tally(x => x.p.stage === stage) })),
    /** Pre-award lines per department: whose ball is in court. */
    departments: DEPARTMENTS.map(department => ({ department, ...tally(x => x.p.department === department) })),
    phases: PHASES.map(phase => ({ phase, ...tally(x => x.p.phase === phase) })),
  };
}

export function requirementRows(items: RfpRequirement[], dates?: ProjectDates): (string | number)[][] {
  const status = (i: RfpRequirement) => REQUIREMENT_STATUSES.find(s => s.value === i.status)?.label ?? i.status;
  return [["Stage", "Ball in court / phase", "Requirement", "Category", "Due", "Status", "Note", "File", "Page", "Quote"],
    ...requirementSections(items).flatMap(s => s.items.map(i => {
      const p = placementOf(i);
      return [STAGE_LABELS[p.stage], placementLabel(p), i.text, i.group, dueOf(i, dates) ?? "", i.missing ? `${status(i)} (not in the latest reading)` : status(i), i.note, i.docName || "Added by hand", i.page || "", i.quote];
    }))];
}

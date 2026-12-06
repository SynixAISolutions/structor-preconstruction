// Scope review & buyout (Marcel, 22 Oct, Bid packages): "after we finish bid leveling … we set up scope
// review meetings … I need to take meeting minutes … they send me their best and final offer … we choose …
// I send out the Exhibit A and the subcontract … we need something that shows contract sent out, ball in
// court … to track every single trade, buying it out." Columns follow the tracker he pointed to, MCN's
// "Whittier Subcontractor_Buyout_Tracker" (Trade, Subcontractor, Contract amount, Precon recommendation,
// Contract sent, Contract executed, BIC, Notes, GMP contract amount, Purchasing contingency, Welcome email
// sent; totals of contract amount and executed contracts), and the Owner Buyout Log (target subs,
// anticipated and drop-dead award dates).
//
// Stored per project under "buyout": the plan, the scope review, its minutes and the best and final
// offers. Everything after the award (Exhibit A, subcontract, signatures) is read from lib/award, never
// stored twice.

import { activeAward, awardStage, type AwardState } from "./award";
import { tradeBids, tradeBudgets } from "./budget-comparison";
import type { BudgetState, LevelingCandidate } from "./budget";
import type { Procurement } from "./procurement";
import type { Submission } from "./submissions";

export type Minute = { id: string; text: string; at: string; by: string };
/** `source` "proposal": pulled from the subcontractor's revised proposal in the portal (proposalBafos), at `revision`. */
export type Bafo = { id: string; bidderId: string | null; company: string; amount: number; note: string; receivedAt: string; by: string; source?: "typed" | "proposal"; revision?: number };
export type ScopeReview = { date: string; attendees: string; held: { at: string; by: string } | null; minutes: Minute[] };
export type BuyoutEntry = {
  packageId: string;
  /** Recommended subcontractor for award and the other companies still in the running (directory ids or names). */
  recommended: string; targets: string[];
  anticipatedAward: string; dropDeadAward: string;
  /**
   * When the trade should be bought out (subcontract executed), as the team sets it (Marcel's features list, item 7:
   * "add a section for target buy out date that would be user inputed"). "" until set; absent on older entries.
   */
  targetBuyout?: string;
  notes: string;
  /** The welcome email to the awarded subcontractor has gone out (Whittier tracker column). */
  welcomeSent: boolean;
  scopeReview: ScopeReview | null;
  bafos: Bafo[];
  updatedAt: string; updatedBy: string;
};
export type BuyoutState = { entries: BuyoutEntry[] };
export const EMPTY_BUYOUT: BuyoutState = { entries: [] };

export type BuyoutStatus = "awaiting-bids" | "ready-for-review" | "review-scheduled" | "negotiating" | "awarded" | "contract-out" | "executed";
// Marcel, 4 Dec (item 2): "Execute subcontract … marks the trade as Awarded" here, so an executed trade reads Awarded, and one
// chosen but not yet out is "Sub selected" (Executed stays its own column).
export const BUYOUT_STATUS_LABEL: Record<BuyoutStatus, string> = {
  "awaiting-bids": "Awaiting bids", "ready-for-review": "Ready for scope review", "review-scheduled": "Scope review scheduled",
  negotiating: "Negotiating", awarded: "Sub selected", "contract-out": "Contract out", executed: "Awarded",
};
/** Whose move it is: ours, the subcontractor's, or nobody's yet. */
export type BallInCourt = "contractor" | "subcontractor" | null;

export type BuyoutRow = {
  packageId: string; trade: string; code: string; owner: string;
  status: BuyoutStatus; ballInCourt: BallInCourt;
  /** What the ball-in-court is waiting for, in words. */
  next: string;
  /** BIC as the tracker writes it: the company that has to act, "Our team", or "Closed" once executed. */
  bic: string | null;
  contractSent: boolean; executed: boolean;
  bids: number; low: { name: string; value: number } | null;
  bestAndFinal: Bafo | null;
  /** Every company's current best and final, typed or from its revised proposal, lowest first. */
  bafos: Bafo[];
  award: { company: string; amount: number; at: string } | null;
  /** The target buyout date ("" when not set), and whether it has passed with the trade not yet executed. */
  targetBuyout: string; buyoutLate: boolean;
  /** The trade's in-house budget (its own budget lines; the GMP amount) minus the award, else the best and final, else the low bid: the purchasing contingency. Positive = under budget. */
  budget: number | null; delta: number | null;
  entry: BuyoutEntry | null;
};

export class BuyoutRuleError extends Error {
  constructor(message: string) { super(message); this.name = "BuyoutRuleError"; }
}
const fail = (message: string): never => { throw new BuyoutRuleError(message); };
const isDate = (v: string) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v);
const newId = () => Math.random().toString(36).slice(2, 10);
const cents = (v: number) => Math.round(v * 100) / 100;

const blank = (packageId: string, by: string, at: string): BuyoutEntry =>
  ({ packageId, recommended: "", targets: [], anticipatedAward: "", dropDeadAward: "", targetBuyout: "", notes: "", welcomeSent: false, scopeReview: null, bafos: [], updatedAt: at, updatedBy: by });

function change(state: BuyoutState, procurement: Procurement, packageId: string, by: string, at: string, apply: (entry: BuyoutEntry) => BuyoutEntry): BuyoutState {
  if (!procurement.packages.some(p => p.id === packageId)) fail("Choose a trade package.");
  const current = state.entries.find(e => e.packageId === packageId) ?? blank(packageId, by, at);
  const next = { ...apply(current), updatedAt: at, updatedBy: by };
  return { entries: [...state.entries.filter(e => e.packageId !== packageId), next] };
}

/** The buyout plan for a trade: recommended sub, other targets, award dates and notes. */
export function setBuyoutPlan(state: BuyoutState, procurement: Procurement, packageId: string, plan: Partial<Pick<BuyoutEntry, "recommended" | "targets" | "anticipatedAward" | "dropDeadAward" | "targetBuyout" | "notes" | "welcomeSent">>, by: string, at = new Date().toISOString()): BuyoutState {
  if (plan.anticipatedAward !== undefined && !isDate(plan.anticipatedAward)) fail("Use a date for the anticipated award.");
  if (plan.dropDeadAward !== undefined && !isDate(plan.dropDeadAward)) fail("Use a date for the drop-dead award.");
  if (plan.targetBuyout !== undefined && !isDate(plan.targetBuyout)) fail("Use a date for the target buyout.");
  if (plan.notes !== undefined && plan.notes.length > 4000) fail("Keep the notes under 4,000 characters.");
  return change(state, procurement, packageId, by, at, e => ({
    ...e, ...plan,
    recommended: plan.recommended?.trim() ?? e.recommended,
    targets: plan.targets ? [...new Set(plan.targets.map(t => t.trim()).filter(Boolean))] : e.targets,
    notes: plan.notes?.trim() ?? e.notes,
  }));
}

/** Schedules (or moves) the scope review meeting. Minutes already taken stay. */
export function scheduleScopeReview(state: BuyoutState, procurement: Procurement, packageId: string, input: { date: string; attendees?: string }, by: string, at = new Date().toISOString()): BuyoutState {
  if (!input.date || !isDate(input.date)) fail("Choose the scope review date.");
  return change(state, procurement, packageId, by, at, e => ({ ...e, scopeReview: { date: input.date, attendees: input.attendees?.trim() ?? e.scopeReview?.attendees ?? "", held: e.scopeReview?.held ?? null, minutes: e.scopeReview?.minutes ?? [] } }));
}

/** Adds a note to the scope review's minutes. */
export function addMinutes(state: BuyoutState, procurement: Procurement, packageId: string, text: string, by: string, at = new Date().toISOString()): BuyoutState {
  const body = text.trim();
  if (!body) fail("Write the minute before adding it.");
  if (body.length > 4000) fail("Keep each minute under 4,000 characters.");
  return change(state, procurement, packageId, by, at, e => {
    if (!e.scopeReview) fail("Schedule the scope review first.");
    return { ...e, scopeReview: { ...e.scopeReview!, minutes: [...e.scopeReview!.minutes, { id: newId(), text: body, at, by }] } };
  });
}

/** Records that the scope review took place; the ball moves to the subcontractor's best and final. */
export function markScopeReviewHeld(state: BuyoutState, procurement: Procurement, packageId: string, by: string, at = new Date().toISOString()): BuyoutState {
  return change(state, procurement, packageId, by, at, e => {
    if (!e.scopeReview) fail("Schedule the scope review first.");
    return { ...e, scopeReview: { ...e.scopeReview!, held: { at, by } } };
  });
}

/** Records a company's best and final offer. A later offer from the same company replaces its earlier one. */
export function recordBafo(state: BuyoutState, procurement: Procurement, packageId: string, input: { bidderId?: string | null; company: string; amount: number; note?: string }, by: string, at = new Date().toISOString()): BuyoutState {
  const company = input.company.trim() || fail("Name the company.");
  if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount > 1e10 || Math.abs(input.amount * 100 - Math.round(input.amount * 100)) > 1e-6) fail("Enter the best and final amount in dollars and cents.");
  const bafo: Bafo = { id: newId(), bidderId: input.bidderId ?? null, company, amount: input.amount, note: input.note?.trim() ?? "", receivedAt: at, by };
  const same = (b: Bafo) => (bafo.bidderId && b.bidderId === bafo.bidderId) || b.company.toLowerCase() === company.toLowerCase();
  return change(state, procurement, packageId, by, at, e => ({ ...e, bafos: [...e.bafos.filter(b => !same(b)), bafo] }));
}

export type BuyoutInput = {
  procurement: Procurement; submissions: Submission[]; candidates: LevelingCandidate[]; directory: { id: string; company: string }[];
  budget: BudgetState; awards: AwardState; buyout: BuyoutState;
};

/**
 * Best and final offers pulled from the subcontractors' revised proposals (Marcel, 24 Oct: "the BAFO number is
 * pulled in from the sub's revised proposal"): a proposal resubmitted in the portal (V2, V3…) after the scope review
 * was held is that company's best and final, at its latest revision's base bid. Before a review is held, any
 * resubmission counts.
 */
export function proposalBafos(submissions: Submission[], packageId: string, review: ScopeReview | null, directory: { id: string; company: string }[]): Bafo[] {
  const since = review?.held?.at ?? "";
  return submissions.filter(s => s.packageId === packageId && s.revisions.length > 1).flatMap((s): Bafo[] => {
    const latest = s.revisions.at(-1)!;
    if (latest.baseBid === null || latest.submittedAt < since) return [];
    const company = directory.find(d => d.id === s.bidderId)?.company ?? s.bidderId;
    return [{ id: `proposal:${s.id}:${latest.number}`, bidderId: s.bidderId, company, amount: latest.baseBid, note: `Revised proposal V${latest.number}, submitted in the portal`, receivedAt: latest.submittedAt, by: latest.submitter.name || company, source: "proposal", revision: latest.number }];
  });
}

/** Each company's latest best and final, typed or from its proposal, lowest first. */
export function currentBafos(typed: Bafo[], fromProposals: Bafo[]): Bafo[] {
  const key = (b: Bafo) => b.bidderId ?? b.company.toLowerCase();
  const latest = new Map<string, Bafo>();
  for (const b of [...typed, ...fromProposals]) { const there = latest.get(key(b)); if (!there || b.receivedAt > there.receivedAt) latest.set(key(b), b); }
  return [...latest.values()].sort((a, b) => a.amount - b.amount);
}

/** A company's latest best and final on a trade, typed or from its proposal: what its contract amount should be. */
export function bestAndFinalFor(buyout: BuyoutState, submissions: Submission[], packageId: string, directory: { id: string; company: string }[], bidder: { bidderId: string | null; company: string }): Bafo | null {
  const entry = buyout.entries.find(e => e.packageId === packageId);
  const company = bidder.company.trim().toLowerCase();
  // A typed offer may carry only the company's name, so it's matched on either, and the latest of them stands.
  const mine = [...(entry?.bafos ?? []), ...proposalBafos(submissions, packageId, entry?.scopeReview ?? null, directory)]
    .filter(b => (bidder.bidderId && b.bidderId === bidder.bidderId) || b.company.trim().toLowerCase() === company);
  return mine.reduce<Bafo | null>((latest, b) => !latest || b.receivedAt > latest.receivedAt ? b : latest, null);
}

/** One row per trade, in procurement order: where its buyout stands and whose move it is. `today` (yyyy-mm-dd) decides late. */
export function buyoutRows(input: BuyoutInput, today = new Date().toISOString().slice(0, 10)): BuyoutRow[] {
  const { procurement, budget } = input;
  const budgets = tradeBudgets(budget, procurement);
  return procurement.packages.map(pkg => {
    const entry = input.buyout.entries.find(e => e.packageId === pkg.id) ?? null;
    const bids = tradeBids(procurement, input.submissions, pkg.id, input.candidates, input.directory);
    const award = activeAward(input.awards, pkg.id);
    const stage = award ? awardStage(award) : null;
    const review = entry?.scopeReview ?? null;
    const bafos = currentBafos(entry?.bafos ?? [], proposalBafos(input.submissions, pkg.id, review, input.directory));
    const bestAndFinal = bafos[0] ?? null;
    let status: BuyoutStatus, ballInCourt: BallInCourt, next: string;
    if (stage === "executed") [status, ballInCourt, next] = ["executed", null, "Bought out"];
    else if (stage && stage !== "exhibit-draft" && stage !== "exhibit-agreed" && stage !== "cancelled") {
      const theirs = stage === "exhibit-shared" || stage === "signature-pending" || stage === "agreement-subcontractor";
      [status, ballInCourt, next] = ["contract-out", theirs ? "subcontractor" : "contractor", {
        "agreement-subcontractor": "Subcontractor reviewing the agreement", "agreement-contractor": "Answer the subcontractor's comments", "agreement-agreed": "Execute the subcontract",
        "exhibit-shared": "Subcontractor reviewing Exhibit A", "exhibit-changes-requested": "Answer the Exhibit A comments",
        "subcontract-draft": "Send the subcontract for signature", "signature-pending": "Subcontractor to sign",
        "subcontractor-signed": "Countersign the subcontract", countersigned: "Execute the subcontract",
      }[stage as string] ?? "Contract in progress"];
    } else if (award && stage !== "cancelled") [status, ballInCourt, next] = ["awarded", "contractor", stage === "exhibit-agreed" ? "Generate the subcontract" : "Send Exhibit A"];
    else if (!bids.length) [status, ballInCourt, next] = ["awaiting-bids", "subcontractor", "Bids due"];
    else if (!review) [status, ballInCourt, next] = ["ready-for-review", "contractor", "Schedule the scope review"];
    else if (!review.held) [status, ballInCourt, next] = ["review-scheduled", "contractor", `Scope review ${review.date}`];
    else if (!bestAndFinal) [status, ballInCourt, next] = ["negotiating", "subcontractor", "Waiting for best and final"];
    else [status, ballInCourt, next] = ["negotiating", "contractor", "Choose the subcontractor"];
    const own = budgets.get(pkg.id) ?? null;
    const awarded = award && stage !== "cancelled" ? { company: award.snapshot.company.name, amount: award.amount, at: award.createdAt } : null;
    const basis = awarded?.amount ?? bestAndFinal?.amount ?? bids[0]?.value ?? null;
    const executed = stage === "executed";
    const contractSent = executed || stage === "signature-pending" || stage === "subcontractor-signed" || stage === "countersigned";
    const bic = executed ? "Closed" : ballInCourt === "contractor" ? "Our team"
      : ballInCourt === "subcontractor" ? awarded?.company ?? (entry?.recommended || bestAndFinal?.company || bids[0]?.name || "Bidders") : null;
    const targetBuyout = entry?.targetBuyout ?? "";
    return {
      packageId: pkg.id, trade: pkg.name, code: pkg.code, owner: pkg.owner, status, ballInCourt, next, bic, contractSent, executed,
      bids: bids.length, low: bids[0] ? { name: bids[0].name, value: bids[0].value } : null, bestAndFinal, bafos, award: awarded,
      targetBuyout, buyoutLate: !!targetBuyout && !executed && targetBuyout < today,
      budget: own, delta: own !== null && basis !== null ? cents(own - basis) : null, entry,
    };
  });
}

/** The tracker's summary: total awarded contract amount, executed contracts, and trades still to buy out. */
export function buyoutSummary(rows: BuyoutRow[]): { contracts: number; awarded: number; executed: number; open: number } {
  const awarded = rows.filter(r => r.award);
  return { contracts: cents(awarded.reduce((s, r) => s + r.award!.amount, 0)), awarded: awarded.length, executed: rows.filter(r => r.executed).length, open: rows.length - awarded.length };
}

/**
 * Who to invite to a trade's scope review (Marcel, 24 Oct: "attendees come from the sub directory"): the lowest
 * bidder's contact first, then the other bidders on the trade, then other directory companies for the trade, then
 * the trade's owner on our team. Each once, as "Name, Company".
 */
export function reviewAttendees(input: { directory: { id: string; company: string; name: string; trade: string }[]; bids: { bidderId: string | null; name: string }[]; trade: string; owner: string }): { label: string; why: string }[] {
  const out: { label: string; why: string }[] = [], seen = new Set<string>();
  const add = (label: string, why: string) => { const key = label.toLowerCase(); if (label.trim() && !seen.has(key)) { seen.add(key); out.push({ label, why }); } };
  const contact = (d: { company: string; name: string }) => d.name ? `${d.name}, ${d.company}` : d.company;
  const words = (t: string) => t.toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 4);
  for (const [i, bid] of input.bids.entries()) {
    const entry = input.directory.find(d => d.id === bid.bidderId) ?? input.directory.find(d => d.company.toLowerCase() === bid.name.toLowerCase());
    add(entry ? contact(entry) : bid.name, i === 0 ? "Lowest bidder" : "Bidder");
  }
  const trade = words(input.trade);
  for (const d of input.directory) if (words(d.trade).some(w => trade.includes(w))) add(contact(d), "Directory · " + d.trade);
  if (input.owner.trim()) add(input.owner.trim(), "Our team · trade owner");
  return out;
}

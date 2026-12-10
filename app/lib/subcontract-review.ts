// The subcontract agreement's back and forth with the subcontractor (Marcel's 4 Dec review, item 2). Under Contracts, a
// trade's Subcontract agreement has an Award subcontract button: pick one of the subs from the trade's scope review (Scope
// review & buyout), enter the amount, and the agreement goes to that sub's portal: "Ball in court – Subcontractor". They
// send it back with comments and the team is told ("Concrete sub has reviewed, your turn"); the team accepts, rejects or
// replies to each comment and sends it back, until both sides agree. Execute subcontract then puts the final copy in the
// sub's portal, and Scope review & buyout shows the trade as Awarded.
//
// The sub sees each round in their portal and the team is told in Contracts and under the bell; Email them (lib/bid-emails,
// 11 Dec) tells the sub it's their turn, or that the executed copy is there, sent by Structor or from one's own email. With DocuSign connected, an agreed subcontract can go out for
// signature there instead, and it is executed when DocuSign completes it (lib/award applyEnvelope).
//
// The records are lib/award's: an Award with `review` (AgreementReview), whose `subcontract` is the agreement as last sent.
// Pure functions; rule violations throw AwardRuleError with field-level errors.

import {
  AwardRuleError, DEFAULT_EXHIBIT_TEMPLATE, DEFAULT_SUBCONTRACT_TEMPLATE, activeAward, applyEnvelope, awardLinks, awardSnapshot, awardStage,
  completePackage, findAward, generateSampleExhibit, latestExhibit, live, recordEnvelope, renderDocumentText, replace, subcontractDraft,
  toBidder, toTeam, validContent,
  type AgreementReview, type Award, type AwardBestAndFinal, type AwardContext, type AwardErrors, type AwardNotification, type AwardState,
  type DocumentContent, type DocumentTemplate, type ExhibitGenerator, type ExhibitRevision, type Party, type ReviewComment, type ReviewEntry,
  type ReviewStatus, type SubcontractGenerator,
} from "./award";
import { bestAndFinalFor, type Bafo, type BuyoutState } from "./buyout";
import { EXHIBITS } from "./contract-files";
import type { Envelope, EnvelopeSigners } from "./docusign";
import type { Procurement } from "./procurement";
import type { Submission } from "./submissions";

const now = () => new Date().toISOString();
const newId = () => crypto.randomUUID();
const fail = (errors: AwardErrors): never => { throw new AwardRuleError(errors); };
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const other = (party: Party): Party => party === "contractor" ? "subcontractor" : "contractor";
const MAX_TEXT = 4000, MAX_COMMENTS = 400;

export const PARTY_LABEL: Record<Party, string> = { contractor: "General contractor", subcontractor: "Subcontractor" };
/** Marcel's words: "Ball in court – Subcontractor". */
export const ballLabel = (party: Party | null) => party ? `Ball in court – ${PARTY_LABEL[party]}` : "Closed";

// ── Reading ─────────────────────────────────────────────────────────────────

/** Who has to answer a comment next: the other side from whoever wrote last. Null once it is settled. */
export function waitingOn(comment: ReviewComment): Party | null {
  if (comment.decision) return null;
  return other(comment.replies.at(-1)?.party ?? comment.party);
}
export const openComments = (review: AgreementReview) => review.comments.filter(c => !c.decision);
/** The open comments `party` has to answer on their turn. */
export const commentsFor = (review: AgreementReview, party: Party) => review.comments.filter(c => waitingOn(c) === party);

export type Ball = { party: Party | null; label: string; next: string };

/** Whose move it is on an award, in words: "Ball in court – Subcontractor", and what they are to do. */
export function ballInCourt(award: Award): Ball {
  const company = award.snapshot.company.name;
  const ball = (party: Party | null, next: string): Ball => ({ party, label: ballLabel(party), next });
  if (award.cancelled) return { party: null, label: "Cancelled", next: "The award was cancelled." };
  const review = award.review;
  switch (awardStage(award)) {
    case "executed": return { party: null, label: "Executed", next: "Awarded. The final copy is in the subcontractor's portal." };
    case "agreement-subcontractor": return ball("subcontractor", `${company} is reviewing round ${review!.round}.`);
    case "agreement-contractor": {
      const open = commentsFor(review!, "contractor").length;
      return ball("contractor", open ? `Answer ${company}'s ${plural(open, "comment")} and send it back.` : `Send it back to ${company}.`);
    }
    case "agreement-agreed": return ball("contractor", `${company} agreed. Execute the subcontract.`);
    case "signature-pending": return ball("subcontractor", `${company} to sign the subcontract.`);
    case "subcontractor-signed": return ball("contractor", "Countersign the subcontract.");
    case "countersigned": return ball("contractor", "Execute the subcontract.");
    case "exhibit-shared": return ball("subcontractor", `${company} is reviewing Exhibit A.`);
    case "exhibit-changes-requested": return ball("contractor", `Answer ${company}'s Exhibit A comments.`);
    case "exhibit-agreed": return ball("contractor", "Generate the subcontract.");
    case "subcontract-draft": return ball("contractor", "Send the subcontract for signature.");
    default: return ball("contractor", "Share Exhibit A.");
  }
}

/** The team's unread notifications across the project's contracts, newest first: what the bell shows. */
export const unreadContractNotices = (state: AwardState, limit = 6): AwardNotification[] =>
  state.notifications.filter(n => n.recipientType === "team" && !n.read).slice(-limit).reverse();

// ── Who can be awarded ──────────────────────────────────────────────────────

type Company = { id: string; company: string; name: string; email?: string };
export type AwardChoice = {
  invitationId: string; bidderId: string; company: string; contact: string; email: string;
  /** Was in the trade's scope review: named among its attendees, or gave a best and final. */
  reviewed: boolean;
  /** Why they are listed, in words: "At the scope review on 2026-10-27 · best and final $501,000 · bid $508,750 (V1)". */
  why: string;
  /** The amount to suggest: their best and final, else their latest bid. */
  amount: number | null;
  offer: Bafo | null;
};
/** A company's name for matching typed attendees: lower case, without "(sample)" and the like. */
const plain = (name: string) => name.toLowerCase().replace(/\(.*?\)/g, " ").replace(/\s+/g, " ").trim();

/**
 * The companies a trade can be awarded to with Award subcontract (Marcel, 4 Dec: "pick from the subs you did scope reviews
 * with"): its invited companies that haven't declined, those from the scope review first, cheapest first. Only an invited
 * company has a portal for the agreement to go to.
 */
export function awardChoices(input: { packageId: string; procurement: Procurement; submissions: Submission[]; directory: Company[]; buyout: BuyoutState }): AwardChoice[] {
  const entry = input.buyout.entries.find(e => e.packageId === input.packageId);
  const review = entry?.scopeReview ?? null;
  const attendees = plain(review?.attendees ?? "");
  return input.procurement.invitations.filter(i => i.packageId === input.packageId && i.status !== "declined").map((invitation): AwardChoice => {
    const known = input.directory.find(d => d.id === invitation.bidderId);
    const company = known?.company ?? invitation.bidderId;
    const bid = input.submissions.find(s => s.invitationId === invitation.id)?.revisions.at(-1) ?? null;
    const offer = bestAndFinalFor(input.buyout, input.submissions, input.packageId, input.directory, { bidderId: invitation.bidderId, company });
    const atReview = !!review && !!plain(company) && attendees.includes(plain(company));
    const recommended = !!entry?.recommended && plain(entry.recommended) === plain(company);
    const why = [
      atReview ? `At the scope review${review!.date ? ` on ${review!.date}` : ""}` : "",
      offer ? `best and final ${usd(offer.amount)}` : "",
      bid?.baseBid ? `bid ${usd(bid.baseBid)} (V${bid.number})` : "no bid in the portal",
      recommended ? "recommended" : "",
    ].filter(Boolean).join(" · ");
    return {
      invitationId: invitation.id, bidderId: invitation.bidderId, company, contact: bid?.submitter.name || known?.name || "", email: bid?.submitter.email || known?.email || "",
      reviewed: atReview || !!offer, why, amount: offer?.amount ?? bid?.baseBid ?? null, offer,
    };
  }).sort((a, b) => Number(b.reviewed) - Number(a.reviewed) || (a.amount ?? Infinity) - (b.amount ?? Infinity) || a.company.localeCompare(b.company));
}

// ── Award subcontract ───────────────────────────────────────────────────────

export type AwardSubcontractInput = {
  invitationId: string; amount: number; contractorName: string;
  budgetLineId?: string | null; allowanceIds?: string[];
  /** The best and final the amount comes from, when it is that company's (kept as its source). */
  bestAndFinal?: AwardBestAndFinal | null;
};
export type ReviewTemplates = { exhibit?: DocumentTemplate; subcontract?: DocumentTemplate; generateExhibit?: ExhibitGenerator; generateSubcontract?: SubcontractGenerator };

function validAmount(value: unknown): number {
  const amount = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e10 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) fail({ amount: "Enter the subcontract amount in dollars and cents." });
  return amount;
}
const entry = (party: Party, by: string, words: string, ball: Party | null, at: string): ReviewEntry => ({ id: newId(), at, party, by, text: words, ball });
const withLog = (review: AgreementReview, ...entries: ReviewEntry[]): AgreementReview => ({ ...review, log: [...review.log, ...entries] });

/**
 * Awards the trade to an invited company at the amount entered and sends the agreement to their portal: Exhibit A revision 1
 * from their portal bid when they have one on the current bid form (else from the bid form itself), the subcontract drawn up
 * from it, and the ball in their court. One live award per trade.
 */
export function awardSubcontract(state: AwardState, ctx: AwardContext, input: AwardSubcontractInput, by: string, at = now(), templates: ReviewTemplates = {}): AwardState {
  const invitation = ctx.procurement.invitations.find(i => i.id === input.invitationId) ?? fail({ choice: "Choose the subcontractor from the trade's scope review." });
  if (invitation.status === "declined") fail({ choice: "That company declined this trade." });
  const pkg = ctx.procurement.packages.find(p => p.id === invitation.packageId) ?? fail({ choice: "That trade package no longer exists." });
  const form = pkg.published ?? fail({ choice: `Publish the ${pkg.name} bid form first: Exhibit A is drawn up from it.` });
  if (activeAward(state, pkg.id)) fail({ award: `${pkg.name} is already awarded. Cancel that award first.` });
  const amount = validAmount(input.amount);
  const contractor = text(input.contractorName) || fail({ contractorName: "Enter the general contractor's legal name." });
  const { budgetLineId, allowances } = awardLinks(ctx, input);
  // Their portal bid on the current form, if any: Exhibit A then carries their answers, exclusions and clarifications.
  const submission = ctx.submissions.find(s => s.invitationId === invitation.id && s.projectId === ctx.projectId) ?? null;
  const latest = submission?.revisions.at(-1) ?? null;
  const revision = latest && latest.formVersion === form.version ? latest : null;
  const levelingBidderId = submission ? `submission-${submission.id}` : `invitation-${invitation.id}`;
  const snapshot = awardSnapshot(ctx, pkg, form, { revision, levelingBidderId, bidderId: invitation.bidderId }, allowances);
  const bestAndFinal: AwardBestAndFinal = input.bestAndFinal && input.bestAndFinal.amount === amount ? input.bestAndFinal : { amount, receivedAt: at, source: "typed" };
  const terms = { amount, basis: "base" as const, revisionNumber: revision?.number ?? 0, bestAndFinal };
  const exhibitTemplate = templates.exhibit ?? DEFAULT_EXHIBIT_TEMPLATE;
  const first: ExhibitRevision = {
    number: 1, content: validContent((templates.generateExhibit ?? generateSampleExhibit)(snapshot, terms, exhibitTemplate)), template: exhibitTemplate, createdAt: at, createdBy: by,
    note: revision ? "Generated from the awarded bid." : "Generated from the trade's bid form: there is no portal bid on file.",
  };
  const company = snapshot.company.name;
  const review: AgreementReview = {
    status: "with-subcontractor", round: 1, contractor, sentAt: at, comments: [], agreed: null,
    log: [entry("contractor", by, `${by} awarded the subcontract to ${company} at ${usd(amount)} and sent the agreement to their portal (round 1, Exhibit A Rev 1).`, "subcontractor", at)],
  };
  const award: Award = {
    id: newId(), projectId: ctx.projectId, packageId: pkg.id, invitationId: invitation.id, bidderId: invitation.bidderId, submissionId: submission?.id ?? "",
    budgetLineId, ...terms,
    leveling: { levelingBidderId, bidderName: company, baseBid: latest?.baseBid ?? null, provisionalTotal: null, reviewedTotal: null },
    snapshot, exhibit: { status: "shared", revisions: [first], comments: [], agreement: null },
    subcontract: null, cancelled: null, createdAt: at, createdBy: by, updatedAt: at, review,
  };
  award.subcontract = subcontractDraft(award, first, contractor, by, at, templates.generateSubcontract, templates.subcontract ?? DEFAULT_SUBCONTRACT_TEMPLATE);
  return replace({ ...state, awards: [...state.awards, award] }, award,
    [toBidder(award, "agreement-sent", `You have been awarded ${pkg.name}. The subcontract agreement is ready for your review here in your portal.`, at)]);
}

// ── Turns ───────────────────────────────────────────────────────────────────

/** An answer to an open comment: accept or reject the other side's, reply to either, or withdraw your own. */
export type ReviewAnswer = { commentId: string; kind: "accept" | "reject" | "reply" | "withdraw"; text?: string };
/** One side's turn: who is writing, their answers to open comments and any new comments ("about": Agreement, Exhibit A…). */
export type ReviewTurn = { author: string; answers?: ReviewAnswer[]; comments?: { about?: string; text: string }[] };
type Counts = Record<ReviewAnswer["kind"], number> & { added: number };

function underReview(award: Award): AgreementReview {
  const review = award.review ?? fail({ award: "This award isn't reviewed through the portal." });
  if (award.subcontract && award.subcontract.status !== "draft") fail({ subcontract: "The subcontract went out for signature; the review is closed." });
  return review;
}

/** Applies one side's answers and new comments. Every rule is checked before anything changes. */
function applyTurn(review: AgreementReview, party: Party, turn: ReviewTurn, at: string): { comments: ReviewComment[]; counts: Counts; author: string } {
  const author = text(turn?.author).slice(0, 120) || fail({ name: "Enter your name." });
  const counts: Counts = { accept: 0, reject: 0, reply: 0, withdraw: 0, added: 0 };
  const seen = new Set<string>();
  let comments = review.comments;
  for (const answer of Array.isArray(turn.answers) ? turn.answers : []) {
    const comment = comments.find(c => c.id === answer?.commentId) ?? fail({ comment: "That comment no longer exists." });
    if (seen.has(comment.id)) fail({ comment: "Answer each comment once." });
    seen.add(comment.id);
    if (comment.decision) fail({ comment: "That comment is already settled." });
    const words = text(answer.text);
    if (words.length > MAX_TEXT) fail({ comment: "Keep an answer under 4,000 characters." });
    let next: ReviewComment;
    if (answer.kind === "accept" || answer.kind === "reject") {
      if (comment.party === party) fail({ comment: "The other side accepts or rejects your comment. You can withdraw it." });
      if (waitingOn(comment) !== party) fail({ comment: "That comment is waiting on the other side." });
      next = { ...comment, decision: { kind: answer.kind === "accept" ? "accepted" : "rejected", party, by: author, at, note: words } };
    } else if (answer.kind === "reply") {
      if (waitingOn(comment) !== party) fail({ comment: "That comment is waiting on the other side." });
      if (!words) fail({ comment: "Write the reply." });
      next = { ...comment, replies: [...comment.replies, { id: newId(), party, author, text: words, at, round: review.round }] };
    } else if (answer.kind === "withdraw") {
      if (comment.party !== party) fail({ comment: "Only the side that wrote a comment can withdraw it." });
      next = { ...comment, decision: { kind: "withdrawn", party, by: author, at, note: words } };
    } else return fail({ comment: "Accept, reject, reply to or withdraw each comment." });
    counts[answer.kind]++;
    comments = comments.map(c => c.id === comment.id ? next : c);
  }
  const added = (Array.isArray(turn.comments) ? turn.comments : []).map((c): ReviewComment => {
    const words = text(c?.text);
    if (!words) fail({ comment: "Write the comment." });
    if (words.length > MAX_TEXT) fail({ comment: "Keep a comment under 4,000 characters." });
    return { id: newId(), round: review.round, party, author, about: text(c.about).slice(0, 60) || "Agreement", text: words, at, replies: [], decision: null };
  });
  if (comments.length + added.length > MAX_COMMENTS) fail({ comment: "This agreement has too many comments. Settle some before adding more." });
  counts.added = added.length;
  return { comments: [...comments, ...added], counts, author };
}

/** A turn in words: "1 new comment, 2 accepted and 1 reply". Empty when nothing was done. */
export function turnWords(counts: Counts): string {
  const parts = [
    counts.added ? plural(counts.added, "new comment") : "", counts.accept ? `${counts.accept} accepted` : "", counts.reject ? `${counts.reject} rejected` : "",
    counts.reply ? plural(counts.reply, "reply", "replies") : "", counts.withdraw ? `${counts.withdraw} withdrawn` : "",
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";
}

/** The subcontractor sends the agreement back with comments: the ball is in our court, and the trade's owner is told. */
export function returnAgreement(state: AwardState, id: string, turn: ReviewTurn, at = now()): AwardState {
  const award = live(findAward(state, id));
  const review = underReview(award);
  if (review.status !== "with-subcontractor") fail({ subcontract: "The agreement is with the general contractor now. It will come back to you here." });
  const { comments, counts, author } = applyTurn(review, "subcontractor", turn, at);
  const words = turnWords(counts);
  if (!words) fail({ comment: "Add a comment, or agree to the agreement as it stands." });
  const unanswered = comments.filter(c => waitingOn(c) === "subcontractor").length;
  if (unanswered) fail({ comment: `Answer the general contractor's ${plural(unanswered, "comment")} first.` });
  const { name: company } = award.snapshot.company, trade = award.snapshot.packageName;
  return replace(state, {
    ...award, exhibit: { ...award.exhibit, status: "changes-requested" }, updatedAt: at,
    review: withLog({ ...review, status: "with-contractor", comments }, entry("subcontractor", author, `${author} (${company}) sent the agreement back: ${words}.`, "contractor", at)),
  }, [toTeam(award, "agreement-returned", `${trade} sub has reviewed, your turn. ${company} sent the subcontract agreement back: ${words}.`, at)]);
}

/** The subcontractor agrees to the round they were sent, settling any comments in the same step. The ball is ours: execute. */
export function agreeAgreement(state: AwardState, id: string, turn: Omit<ReviewTurn, "comments">, at = now()): AwardState {
  const award = live(findAward(state, id));
  const review = underReview(award);
  if (review.status !== "with-subcontractor") fail({ subcontract: "The agreement is with the general contractor now. It will come back to you here." });
  const { comments, author } = applyTurn(review, "subcontractor", { author: turn.author, answers: turn.answers }, at);
  const open = comments.filter(c => !c.decision).length;
  if (open) fail({ comment: `${plural(open, "comment is", "comments are")} still open. Settle or withdraw them, or send the agreement back with your replies.` });
  const revision = award.subcontract?.exhibitRevision ?? latestExhibit(award).number;
  const { name: company } = award.snapshot.company, trade = award.snapshot.packageName;
  return replace(state, {
    ...award, updatedAt: at,
    exhibit: { ...award.exhibit, status: "agreed", agreement: { by: author, party: "subcontractor", at, revisionNumber: revision } },
    review: withLog({ ...review, status: "agreed", comments, agreed: { by: author, at, round: review.round, exhibitRevision: revision } },
      entry("subcontractor", author, `${author} (${company}) agreed to round ${review.round} (Exhibit A Rev ${revision}).`, "contractor", at)),
  }, [toTeam(award, "agreement-agreed", `${trade} sub has agreed, your turn. ${company} agreed to the subcontract agreement: execute it to award the trade.`, at)]);
}

/**
 * The team answers every comment waiting on it and sends the agreement back: drawn up again from the latest Exhibit A
 * revision, the amount and the contract package, as the next round. The ball is in the subcontractor's court.
 */
export function sendAgreementBack(state: AwardState, id: string, turn: ReviewTurn, at = now()): AwardState {
  const award = live(findAward(state, id));
  const review = underReview(award);
  if (review.status === "with-subcontractor") fail({ subcontract: `The agreement is with ${award.snapshot.company.name}. Wait for it to come back.` });
  if (review.status === "agreed") fail({ subcontract: `${award.snapshot.company.name} agreed. Execute the subcontract, or reopen the agreement to change it.` });
  const { comments, counts, author } = applyTurn(review, "contractor", turn, at);
  const unanswered = comments.filter(c => waitingOn(c) === "contractor").length;
  if (unanswered) fail({ comment: `Accept, reject or reply to every comment from ${award.snapshot.company.name} first: ${plural(unanswered, "is", "are")} still open.` });
  const exhibit = latestExhibit(award), round = review.round + 1, words = turnWords(counts);
  const { name: company } = award.snapshot.company, trade = award.snapshot.packageName;
  const answered: Award = { ...award, review: { ...review, comments } };
  return replace(state, {
    ...answered, updatedAt: at,
    subcontract: subcontractDraft(answered, exhibit, review.contractor, author, at, undefined, award.subcontract?.template ?? DEFAULT_SUBCONTRACT_TEMPLATE),
    exhibit: { ...award.exhibit, status: "shared", agreement: null },
    review: withLog({ ...review, status: "with-subcontractor", round, sentAt: at, comments, agreed: null },
      entry("contractor", author, `${author} sent round ${round} back to ${company}${words ? ` (${words})` : ""}, with Exhibit A Rev ${exhibit.number}.`, "subcontractor", at)),
  }, [toBidder(award, "agreement-sent", `Round ${round} of the ${trade} subcontract agreement is ready for your review${words ? `: ${words}` : ""}.`, at)]);
}

/** After the subcontractor agreed, the team takes it back to change something; it goes to them again as a new round. */
export function reopenAgreement(state: AwardState, id: string, reason: string, by: string, at = now()): AwardState {
  const award = live(findAward(state, id));
  const review = underReview(award);
  if (review.status !== "agreed") fail({ subcontract: "Only an agreed agreement can be reopened." });
  const why = text(reason) || fail({ reason: "Say what needs to change." });
  return replace(state, {
    ...award, updatedAt: at, exhibit: { ...award.exhibit, status: "draft", agreement: null },
    review: withLog({ ...review, status: "with-contractor", agreed: null }, entry("contractor", by, `${by} reopened the agreement: ${why}`, "contractor", at)),
  }, [toBidder(award, "agreement-reopened", `The general contractor reopened the ${award.snapshot.packageName} subcontract agreement: ${why} A new round will come to you here.`, at)]);
}

/** The final copy: the agreement, the agreed Exhibit A and who agreed and executed it, frozen. */
function agreedCopy(award: Award, by: string, at: string): string {
  const sub = award.subcontract!, review = award.review!, agreed = review.agreed!;
  const exhibit = award.exhibit.revisions.find(r => r.number === sub.exhibitRevision) ?? latestExhibit(award);
  const settled = (kind: string) => review.comments.filter(c => c.decision?.kind === kind).length;
  return [
    renderDocumentText(sub.content), renderDocumentText(exhibit.content), "AGREEMENT",
    `  Agreed for ${award.snapshot.company.name} by ${agreed.by}, ${agreed.at}, in the subcontractor portal (round ${agreed.round}, Exhibit A revision ${agreed.exhibitRevision})`,
    `  Executed for ${review.contractor} by ${by}, ${at}`,
    `  Comments: ${review.comments.length} (${settled("accepted")} accepted, ${settled("rejected")} rejected, ${settled("withdrawn")} withdrawn)`, "",
  ].join("\n");
}

/**
 * Both sides agree: the team executes the subcontract. The final copy is frozen and goes to the subcontractor's portal, and
 * the trade is awarded (Scope review & buyout reads it from here).
 */
export function executeAgreement(state: AwardState, id: string, by: string, at = now()): AwardState {
  const award = live(findAward(state, id));
  const review = underReview(award);
  if (review.status !== "agreed") fail({ subcontract: `Both sides must agree first: ${ballInCourt(award).next}` });
  const sub = award.subcontract ?? fail({ subcontract: "The agreement is missing. Send it back to the subcontractor." });
  completePackage(sub);
  const { name: company } = award.snapshot.company, trade = award.snapshot.packageName;
  return replace(state, {
    ...award, updatedAt: at,
    subcontract: { ...sub, status: "executed", executedAt: at, executedCopy: agreedCopy(award, by, at) },
    review: withLog(review, entry("contractor", by, `${by} executed the subcontract. The final copy is in ${company}'s portal.`, null, at)),
  }, [
    toTeam(award, "subcontract-executed", `The ${trade} subcontract with ${company} is executed: the trade is awarded.`, at),
    toBidder(award, "subcontract-executed", `The ${trade} subcontract is executed. The final copy is here in your portal.`, at),
  ]);
}

// ── DocuSign (when it is connected) ─────────────────────────────────────────

const logOn = (state: AwardState, id: string, entries: ReviewEntry[]): AwardState => entries.length
  ? { ...state, awards: state.awards.map(a => a.id === id && a.review ? { ...a, review: withLog(a.review, ...entries) } : a) } : state;

/** The agreed subcontract went out for signature in DocuSign (lib/award recordEnvelope), in the activity log. */
export function sendAgreementForSignature(state: AwardState, id: string, sent: { envelopeId: string; status: string }, signers: EnvelopeSigners, by: string, at = now()): AwardState {
  const next = recordEnvelope(state, id, sent, signers, by, at);
  return logOn(next, id, [entry("contractor", by, `${by} sent the agreed subcontract for signature in DocuSign: ${signers.subcontractor.name} signs first, then ${signers.contractor.name}.`, "subcontractor", at)]);
}

/** Moves the subcontract to where its envelope stands (lib/award applyEnvelope) and logs what changed. */
export function followEnvelope(state: AwardState, id: string, envelope: Envelope, at = now()): AwardState {
  const before = findAward(state, id).subcontract;
  const next = applyEnvelope(state, id, envelope, at);
  const after = findAward(next, id), sub = after.subcontract;
  if (!after.review || next === state || !sub) return next;
  const entries: ReviewEntry[] = [];
  if (!before?.subcontractorSignature && sub.subcontractorSignature) entries.push(entry("subcontractor", sub.subcontractorSignature.name, `${sub.subcontractorSignature.name} signed in DocuSign.`, "contractor", at));
  if (!before?.contractorSignature && sub.contractorSignature) entries.push(entry("contractor", sub.contractorSignature.name, `${sub.contractorSignature.name} countersigned in DocuSign.`, sub.status === "executed" ? null : "contractor", at));
  if (sub.docusign?.problem && sub.docusign.problem !== before?.docusign?.problem) entries.push(entry("contractor", "DocuSign", `DocuSign: ${sub.docusign.problem}`, "contractor", at));
  if (sub.status === "executed" && before?.status !== "executed") entries.push(entry("contractor", "DocuSign", `The subcontract is executed in DocuSign. The final copy is in ${after.snapshot.company.name}'s portal.`, null, at));
  return logOn(next, id, entries);
}

// ── The subcontractor's view ────────────────────────────────────────────────

/** What a subcontractor sees of their award in their portal: no budget line, leveling values or the team's own notes. */
export type PortalAgreement = {
  awardId: string; trade: string; code: string; company: string; contractor: string; amount: number;
  /** null on an award made before reviews moved to the portal: it shows its executed copy only. */
  status: ReviewStatus | null;
  stage: "review" | "signing" | "executed";
  ball: Ball; round: number; sentAt: string;
  /** Exhibit A as they were sent it. */
  exhibit: { revision: number; content: DocumentContent } | null;
  agreement: DocumentContent | null;
  /** Exhibits B to G as attached to the round they were sent. */
  otherExhibits: { code: string; name: string; attached: boolean }[];
  comments: ReviewComment[]; log: ReviewEntry[];
  executed: { at: string; copy: string } | null;
  notices: { id: string; text: string; at: string }[];
};

/** The active award on an invitation, for its company's portal: one under review, or an executed one with its final copy. */
export function portalAward(state: AwardState, invitationId: string, bidderId?: string): Award | null {
  const award = state.awards.find(a => a.invitationId === invitationId && !a.cancelled && (!bidderId || a.bidderId === bidderId));
  return award && (award.review || award.subcontract?.status === "executed") ? award : null;
}

export function portalAgreement(state: AwardState, invitationId: string, bidderId?: string): PortalAgreement | null {
  const award = portalAward(state, invitationId, bidderId);
  if (!award) return null;
  const sub = award.subcontract, review = award.review ?? null;
  const exhibit = sub ? award.exhibit.revisions.find(r => r.number === sub.exhibitRevision) ?? null : null;
  const files = sub?.attachments;
  const otherExhibits = files ? [
    { code: "B", name: "List of documents", attached: !!files.b?.sections.some(s => s.lines.length) },
    ...(Object.entries(EXHIBITS) as [keyof typeof EXHIBITS, string][]).map(([code, name]) => ({ code, name, attached: !!files.files[code] })),
  ] : [];
  return {
    awardId: award.id, trade: award.snapshot.packageName, code: award.snapshot.packageCode, company: award.snapshot.company.name,
    contractor: review?.contractor ?? sub?.contractorName ?? "General contractor", amount: sub?.amount ?? award.amount,
    status: review?.status ?? null, stage: sub?.status === "executed" ? "executed" : sub && sub.status !== "draft" ? "signing" : "review",
    ball: ballInCourt(award), round: review?.round ?? 0, sentAt: review?.sentAt ?? sub?.sentAt ?? award.createdAt,
    exhibit: exhibit ? { revision: exhibit.number, content: exhibit.content } : null, agreement: sub?.content ?? null, otherExhibits,
    comments: review?.comments ?? [], log: review?.log ?? [],
    executed: sub?.status === "executed" && sub.executedCopy ? { at: sub.executedAt ?? "", copy: sub.executedCopy } : null,
    notices: state.notifications.filter(n => n.awardId === award.id && n.recipientType === "bidder").map(n => ({ id: n.id, text: n.text, at: n.at })).reverse(),
  };
}

// The emails Structor sends subcontractors (roadmap "Email that sends itself": invitations, reminders and award notices,
// and the notice to the bidders not chosen, Marcel 18 Nov). Each is written here once, the same whether Structor sends
// it (lib/email-send, when the workspace has an email service) or the estimator's own email program does (a mailto link).
// Nothing goes out unless a person presses Send; each email sent is logged on the company's outreach history. Pure.

import type { Procurement } from "./procurement";

/** "agreement": the subcontract is in the company's court (lib/subcontract-review), or executed. */
export type BidEmailKind = "invitation" | "reminder" | "award" | "regret" | "agreement";
export type BidEmail = { kind: BidEmailKind; to: string; subject: string; text: string };
/** Who and what an email is about. `due`: the trade's bid due date (yyyy-mm-dd), if set. `link`: the company's private bid page. */
export type BidEmailFacts = { projectName: string; trade: string; company: string; contact: string; to: string; from: string; due?: string; link?: string };

const greeting = (f: BidEmailFacts) => `Hi ${f.contact.trim() || f.company.trim()},`;
const sign = (f: BidEmailFacts) => `\n\nThank you,\n${f.from.trim() || "The estimating team"}`;
/** "Friday, December 18, 2026", from "2026-12-18"; empty when there's no date. */
export function dueLabel(due: string | undefined): string {
  if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return "";
  const [y, m, d] = due.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function invitationEmail(f: BidEmailFacts): BidEmail {
  const due = dueLabel(f.due);
  return { kind: "invitation", to: f.to, subject: `Invitation to bid: ${f.trade}, ${f.projectName}`,
    text: `${greeting(f)}\n\nYou're invited to bid on ${f.trade} for ${f.projectName}.${due ? ` Bids are due ${due}.` : ""} This private page has the bid documents and the bid form, and it's where you submit your price and your proposal and can message me:\n\n${f.link ?? ""}\n\nThe link is for ${f.company} only. Please let me know if you won't be bidding.${sign(f)}` };
}

export function reminderEmail(f: BidEmailFacts): BidEmail {
  const due = dueLabel(f.due);
  return { kind: "reminder", to: f.to, subject: `Reminder: ${f.trade} bid${due ? ` due ${due}` : ""}, ${f.projectName}`,
    text: `${greeting(f)}\n\nA reminder that your bid for ${f.trade} on ${f.projectName} is ${due ? `due ${due}` : "still open"}. Your private bid page has the documents and the bid form:\n\n${f.link ?? ""}\n\nIf you won't be bidding, please let me know there or by reply.${sign(f)}` };
}

export function awardEmail(f: BidEmailFacts): BidEmail {
  return { kind: "award", to: f.to, subject: `Award: ${f.trade}, ${f.projectName}`,
    text: `${greeting(f)}\n\nThank you for your bid on ${f.trade} for ${f.projectName}. I'm glad to tell you we intend to award the ${f.trade} subcontract to ${f.company}. The subcontract agreement will follow for your review.${f.link ? `\n\nYour bid page stays open for messages and documents:\n\n${f.link}` : ""}${sign(f)}` };
}

export function regretEmail(f: BidEmailFacts): BidEmail {
  return { kind: "regret", to: f.to, subject: `${f.trade} bid result, ${f.projectName}`,
    text: `${greeting(f)}\n\nThank you for your bid on ${f.trade} for ${f.projectName} and for the time you put into it. We have awarded this subcontract to another firm. We value your interest and hope to work with ${f.company} on another project.${sign(f)}` };
}

/**
 * The subcontract's rounds (lib/subcontract-review, Marcel's issue 12): "review" when it goes to the company (first sent,
 * or sent back with answers to their comments), "executed" when the final copy is in their portal.
 */
export function agreementEmail(f: BidEmailFacts, stage: "review" | "executed"): BidEmail {
  return stage === "review"
    ? { kind: "agreement", to: f.to, subject: `Subcontract for your review: ${f.trade}, ${f.projectName}`,
      text: `${greeting(f)}\n\nThe ${f.trade} subcontract for ${f.projectName} is ready for your review on your bid page. Please read it there, comment on anything you would change, and send it back, or agree to it:\n\n${f.link ?? ""}${sign(f)}` }
    : { kind: "agreement", to: f.to, subject: `Executed subcontract: ${f.trade}, ${f.projectName}`,
      text: `${greeting(f)}\n\nThe ${f.trade} subcontract for ${f.projectName} is executed. The final copy is on your bid page:\n\n${f.link ?? ""}${sign(f)}` };
}

/** A mailto link for the same email, for the estimator's own email program. */
export const mailto = (email: BidEmail): string =>
  `mailto:${encodeURIComponent(email.to)}?subject=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.text)}`;

/** Invited companies of a trade still to bid: not submitted, not declined. */
export const stillToBid = (state: Pick<Procurement, "invitations">, packageId: string) =>
  state.invitations.filter(i => i.packageId === packageId && (i.status === "invited" || i.status === "bidding"));

/** An email address that can be sent to. */
export const sendable = (email: unknown): email is string => typeof email === "string" && /^[^\s@,;<>]{1,64}@[^\s@,;<>]{1,190}\.[^\s@,;<>]{2,}$/.test(email.trim());

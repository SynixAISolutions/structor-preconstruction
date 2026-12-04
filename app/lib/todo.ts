// Preconstruction to-do: derived, never checked by hand.
//
// Marcel (20 Sep, 25:19–26:16): the old "Project turnover" checklist is really a preconstruction
// to-do / percent-complete list — "stuff that we have to do", e.g. "approve scopes that AI
// generated". So every task here is WORKED OUT from the project's real state: scope reviews,
// published bid forms, invitations, submitted bids, leveling, budget, allowances, awards,
// Exhibit A and the subcontract. Nothing is stored; finishing the work removes the task.
//
// Progress: each trade package has 8 milestones (bidders invited → subcontract executed); the
// project adds setup and budget milestones. Percent complete = milestones done / milestones.
//
// Marcel (22 Oct): "split it up into the modules", step by step as in his precon write-up. The groups
// are those steps, in his order (TODO_GROUPS); every task sits in one.

import { awardStage, activeAward, unresolvedComments, type AwardState } from "./award";
import type { BudgetState } from "./budget";
import { budgetCommitments } from "./commitments";
import { bidderTotals } from "./leveling.mjs";
import type { BidProvenance, LevelingBidder, LevelingScopeItem } from "./leveling-import";
import { bidForm, packageStatus, type Procurement } from "./procurement";
import type { Project } from "./projects";
import { currentBafos, proposalBafos, type BuyoutState } from "./buyout";
import type { StructorCheckState } from "./rfi";
import type { Screen } from "./screens";
import type { SetupSummary } from "./project-setup";
import { lookahead, type ScheduleRow } from "./schedule";
import { isStale, type Submission } from "./submissions";

export type TodoGroup = "setup" | "scopes" | "outreach" | "rfis" | "leveling" | "budget" | "scope-review" | "award" | "schedule";
/** todo: the team must act · waiting: someone else must act (a subcontractor, usually). */
export type TodoStatus = "todo" | "waiting";
export type TodoPriority = "high" | "normal" | "low";

export type TodoTask = {
  /** Stable while the underlying situation lasts, e.g. "publish:demolition". */
  id: string;
  group: TodoGroup;
  title: string;
  detail: string;
  status: TodoStatus;
  priority: TodoPriority;
  /** Where the work is done. */
  screen: Screen;
  packageId: string | null;
  /** Records the task is about, for deep links. */
  refs: { submissionIds?: string[]; invitationIds?: string[]; awardId?: string; budgetLineIds?: string[]; allowanceIds?: string[] };
  /** How many things the task covers (items to approve, bids to load, …). */
  count: number;
  /** Project setup warnings: red for something missing, yellow for information to check. */
  flag?: { tone: "red" | "yellow"; label: string };
};

export type MilestoneKey = "scope-approved" | "bid-form-published" | "bidders-invited" | "bids-received" | "bids-leveled" | "awarded" | "exhibit-agreed" | "subcontract-executed";
export type Milestone = { key: MilestoneKey; label: string; done: boolean };
export type ProjectMilestoneKey = "project-facts" | "project-files" | "budget-approved" | "allowances-decided";
export type ProjectMilestone = { key: ProjectMilestoneKey; label: string; done: boolean };
export type PackageProgress = { packageId: string; name: string; code: string; owner: string; milestones: Milestone[]; done: number; total: number; percent: number };
export type Progress = { done: number; total: number; percent: number };

export type TodoSummary = {
  /** Open work, most urgent first: team actions before waiting, then high → low, then workflow order. */
  tasks: TodoTask[];
  groups: { group: TodoGroup; label: string; screen: Screen; todo: number; waiting: number }[];
  packages: PackageProgress[];
  /** Project-level milestones (setup and budget) that are not tied to one package. */
  project: ProjectMilestone[];
  progress: Progress;
};

/** The current Bid leveling workspace, when one is loaded (its package, grid and portal provenance). */
export type LevelingSnapshot = { packageId: string | null; items: LevelingScopeItem[]; bidders: LevelingBidder[]; provenance?: Record<string, BidProvenance> };

export type TodoInput = {
  project: Project | null;
  /** The project's files (Project files screen). */
  documents: unknown[];
  procurement: Procurement;
  submissions: Submission[];
  /** Company names, for best and final offers pulled from revised proposals (lib/buyout proposalBafos). */
  directory?: { id: string; company: string }[];
  leveling: LevelingSnapshot | null;
  budget: BudgetState;
  awards: AwardState;
  /** Project schedule rows (scheduleRows) and today (yyyy-mm-dd): late and next-3-week activities become tasks. */
  schedule?: { rows: ScheduleRow[]; today: string };
  /** The project setup guide (lib/project-setup): its missing and to-check items become tasks, replacing the basic setup tasks. */
  setup?: SetupSummary | null;
  /** Structor Check issues and RFIs: what still has to reach the architect, and the answers awaited. */
  check?: StructorCheckState;
  /** Scope reviews and best and final offers (lib/buyout). */
  buyout?: BuyoutState;
};

/**
 * Marcel's steps, in order (22 Oct). 24 Oct: invite the subcontractors second, so they can look at the drawings,
 * and approve the AI's scopes third ("it's always approving them"); the bid form goes to the invited companies then.
 */
export const TODO_GROUPS: { group: TodoGroup; label: string; screen: Screen }[] = [
  { group: "setup", label: "Project information & documents", screen: "documents" },
  { group: "outreach", label: "Invite subcontractors", screen: "packages" },
  { group: "scopes", label: "Approve scopes", screen: "scopes" },
  { group: "rfis", label: "RFIs to the architect", screen: "checks" },
  { group: "leveling", label: "Bids & leveling", screen: "leveling" },
  { group: "budget", label: "Budget & allowances", screen: "budget" },
  { group: "scope-review", label: "Scope reviews & best and final", screen: "buyout" },
  { group: "award", label: "Award & contracts", screen: "contracts" },
  { group: "schedule", label: "Project schedule", screen: "schedule" },
];

/** A trade's milestones in the order the work happens (24 Oct: invite first, then approve and publish the scope). */
const MILESTONES: { key: MilestoneKey; label: string }[] = [
  { key: "bidders-invited", label: "Bidders invited" },
  { key: "scope-approved", label: "Scope approved" },
  { key: "bid-form-published", label: "Bid form published" },
  { key: "bids-received", label: "Bids received" },
  { key: "bids-leveled", label: "Bids leveled" },
  { key: "awarded", label: "Subcontractor selected" },
  { key: "exhibit-agreed", label: "Exhibit A agreed" },
  { key: "subcontract-executed", label: "Subcontract executed" },
];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const percent = (done: number, total: number) => (total ? Math.round((done / total) * 100) : 0);

/** Missing project facts Marcel wants on every project (for comparisons later). */
export function missingProjectFacts(project: Project | null): string[] {
  if (!project) return ["project"];
  const missing: string[] = [];
  if (!project.location.trim()) missing.push("location");
  if (!project.type.trim()) missing.push("project type");
  if (!(project.squareFeet > 0)) missing.push("square footage");
  if (!project.workType) missing.push("work type");
  if (!project.taxStatus) missing.push("tax status");
  if (!project.estimateStage) missing.push("estimate stage");
  if (!project.deliveryMethod) missing.push("delivery method");
  if (!project.due) missing.push("bid due date");
  if (!project.rfi) missing.push("RFI deadline");
  return missing;
}

// ── Done tasks ──────────────────────────────────────────────────────────────
// Tasks are derived, so "done" is a task that was open at the last check and is gone now (18 Oct:
// finished tasks show up as done). Checks run when the to-do is open and its data has loaded, and
// on "Scan for task completion".

export type DoneTask = { id: string; title: string; group: TodoGroup; at: string };
export type TodoHistory = { open: Record<string, { title: string; group: TodoGroup }>; done: DoneTask[] };
export const EMPTY_TODO_HISTORY: TodoHistory = { open: {}, done: [] };

/** Moves tasks that disappeared since the last check to done (newest first, last 100). Returns the same history when nothing changed. */
export function reconcileTodo(history: TodoHistory, tasks: TodoTask[], at: string): { history: TodoHistory; completed: DoneTask[] } {
  const current = new Map(tasks.map(task => [task.id, task]));
  const completed = Object.entries(history.open).filter(([id]) => !current.has(id)).map(([id, task]) => ({ id, title: task.title, group: task.group, at }));
  const open = Object.fromEntries(tasks.map(task => [task.id, { title: task.title, group: task.group }]));
  const unchanged = !completed.length && Object.keys(open).length === Object.keys(history.open).length && tasks.every(task => history.open[task.id]?.title === task.title);
  if (unchanged) return { history, completed };
  const done = [...completed, ...history.done.filter(d => !current.has(d.id) && !completed.some(c => c.id === d.id))].slice(0, 100);
  return { history: { open, done }, completed };
}

export function deriveTodo(input: TodoInput): TodoSummary {
  const { procurement, submissions, leveling, budget, awards } = input;
  const tasks: TodoTask[] = [];
  const add = (t: Omit<TodoTask, "refs" | "count"> & Partial<Pick<TodoTask, "refs" | "count">>) => tasks.push({ refs: {}, count: 1, ...t });

  // ── Setup ──
  const missing = missingProjectFacts(input.project);
  if (!input.setup && missing.length) add({ id: "setup:facts", group: "setup", title: "Complete the project information", detail: `Missing: ${missing.join(", ")}.`, status: "todo", priority: "normal", screen: "information", packageId: null, count: missing.length });
  if (!input.setup && !input.documents.length) add({ id: "setup:files", group: "setup", title: "Upload the project files", detail: "Add the drawings, specifications and RFP.", status: "todo", priority: "high", screen: "documents", packageId: null, count: 0 });
  if (!input.setup && !procurement.packages.length) add({ id: "setup:packages", group: "setup", title: "Set up trade packages", detail: "No trade packages exist yet, so there is nothing to scope or bid.", status: "todo", priority: "high", screen: "scopes", packageId: null, count: 0 });

  // The AI drafts scopes from the drawings or the project manual (24 Oct): with neither uploaded, an empty trade
  // waits for them rather than asking for a scope nobody can write yet.
  const documentsIn = input.setup ? input.setup.steps.find(s => s.id === "documents")?.status !== "missing" : input.documents.length > 0;
  const waitingForFiles: string[] = [];

  // ── Per package ── (the kickoff sets when scopes go out and how many bids each trade needs)
  const kickoff = input.project?.kickoff;
  const scopesDue = kickoff?.scopesDue ? ` Scopes due to subs ${kickoff.scopesDue}.` : "";
  const packages: PackageProgress[] = procurement.packages.map(pkg => {
    const form = bidForm(procurement, pkg.id);
    const status = packageStatus(procurement, pkg.id);
    const drafts = form.filter(s => s.status !== "approved");
    const invitations = procurement.invitations.filter(i => i.packageId === pkg.id && i.status !== "declined");
    const submitted = submissions.filter(s => s.packageId === pkg.id && s.revisions.length > 0);
    const award = activeAward(awards, pkg.id);
    const stage = award ? awardStage(award) : null;
    const levelingHere = leveling && leveling.packageId === pkg.id ? leveling : null;
    const leveled = levelingHere ? levelingHere.bidders.map(b => ({ bidder: b, totals: bidderTotals(b, levelingHere.items) })) : [];
    const anyEligible = leveled.some(l => l.totals.eligible);
    const p = { packageId: pkg.id } as const;

    if (form.length && drafts.length) add({ ...p, id: `scopes:approve:${pkg.id}`, group: "scopes", title: `Approve ${plural(drafts.length, "scope item")} in ${pkg.name}`, detail: `${form.length - drafts.length} of ${form.length} approved. Owner: ${pkg.owner || "unassigned"}.${scopesDue}`, status: "todo", priority: "normal", screen: "scopes", count: drafts.length });
    if (!form.length && documentsIn) add({ ...p, id: `scopes:empty:${pkg.id}`, group: "scopes", title: `Draft the ${pkg.name} scope with AI`, detail: `The bid form has no items yet. Write scopes with AI drafts them from the drawings and manual for you to approve.${scopesDue}`, status: "todo", priority: "normal", screen: "scopes", count: 0 });
    if (!form.length && !documentsIn) waitingForFiles.push(pkg.name);
    if (status === "ready") add({ ...p, id: `scopes:publish:${pkg.id}`, group: "scopes", title: `Publish the ${pkg.name} bid form`, detail: "Every item is approved; invited bidders can price it once it is published.", status: "todo", priority: "high", screen: "scopes" });
    if (status === "revised" && !drafts.length) add({ ...p, id: `scopes:republish:${pkg.id}`, group: "scopes", title: `Publish the revised ${pkg.name} bid form`, detail: `Bidders still have version ${pkg.published!.version}.`, status: "todo", priority: "high", screen: "scopes" });

    // Invite before the scope is approved (24 Oct): invited companies look at the drawings and get the bid form when it is published.
    if (!invitations.length && !award) add({ ...p, id: `outreach:invite:${pkg.id}`, group: "outreach", title: `Invite bidders to ${pkg.name}`, detail: pkg.published ? "The bid form is published but nobody is invited." : "Invite them now so they can look at the drawings; they get the bid form when it is published.", status: "todo", priority: pkg.published ? "high" : "normal", screen: "packages", count: 0 });
    const minBidders = kickoff?.minBidders ?? 0;
    if (invitations.length && invitations.length < minBidders && !award) add({ ...p, id: `outreach:more:${pkg.id}`, group: "outreach", title: `Invite ${plural(minBidders - invitations.length, "more company", "more companies")} to ${pkg.name}`, detail: `The kickoff asks for at least ${minBidders} bids per trade; ${invitations.length} invited.`, status: "todo", priority: pkg.published ? "high" : "normal", screen: "packages", count: minBidders - invitations.length });
    if (pkg.published) {
      const pending = invitations.filter(i => !submitted.some(s => s.invitationId === i.id) && i.status !== "submitted");
      const quiet = pending.filter(i => !procurement.outreach.some(o => o.packageId === pkg.id && o.bidderId === i.bidderId));
      if (quiet.length) add({ ...p, id: `outreach:follow-up:${pkg.id}`, group: "outreach", title: `Follow up with ${plural(quiet.length, "invited company", "invited companies")} for ${pkg.name}`, detail: "No call, note or message is logged for them yet.", status: "todo", priority: "normal", screen: "packages", refs: { invitationIds: quiet.map(i => i.id) }, count: quiet.length });
      if (pending.length && !award) add({ ...p, id: `outreach:waiting:${pkg.id}`, group: "outreach", title: `Waiting on ${plural(pending.length, "bid")} for ${pkg.name}`, detail: pkg.due ? `Bids are due ${pkg.due}.` : "No due date is set.", status: "waiting", priority: "low", screen: "packages", refs: { invitationIds: pending.map(i => i.id) }, count: pending.length });
    }

    const stale = submitted.filter(s => isStale(s, procurement));
    if (stale.length) add({ ...p, id: `leveling:stale:${pkg.id}`, group: "leveling", title: `Ask ${plural(stale.length, "bidder")} to resubmit for ${pkg.name}`, detail: "They priced an older bid form; their bids cannot be ranked.", status: "todo", priority: "normal", screen: "packages", refs: { submissionIds: stale.map(s => s.id) }, count: stale.length });
    if (submitted.length && !award) {
      const loaded = new Set(Object.values(levelingHere?.provenance ?? {}).map(pv => pv.submissionId));
      const notLoaded = submitted.filter(s => !loaded.has(s.id));
      if (notLoaded.length) add({ ...p, id: `leveling:load:${pkg.id}`, group: "leveling", title: `Load ${plural(notLoaded.length, "submitted bid")} into leveling for ${pkg.name}`, detail: "Submitted in the portal, not yet in the comparison.", status: "todo", priority: "high", screen: "leveling", refs: { submissionIds: notLoaded.map(s => s.id) }, count: notLoaded.length });
      const open = leveled.reduce((n, l) => n + l.totals.exceptions, 0);
      if (open) add({ ...p, id: `leveling:exceptions:${pkg.id}`, group: "leveling", title: `Resolve ${plural(open, "leveling exception")} for ${pkg.name}`, detail: "Exclusions, partial answers and unanswered rows keep bids out of the ranking.", status: "todo", priority: "high", screen: "leveling", count: open });
      const review = input.buyout?.entries.find(e => e.packageId === pkg.id)?.scopeReview;
      // Typed or pulled from a proposal resubmitted after the review (Marcel, 24 Oct), as Scope review & buyout shows them.
      const bafos = currentBafos(input.buyout?.entries.find(e => e.packageId === pkg.id)?.bafos ?? [], proposalBafos(submissions, pkg.id, review ?? null, input.directory ?? []));
      if (review && !review.held) add({ ...p, id: `buyout:review:${pkg.id}`, group: "scope-review", title: `Hold the ${pkg.name} scope review`, detail: `Scheduled for ${review.date}${review.attendees ? ` with ${review.attendees}` : ""}. Take the minutes in Scope review & buyout.`, status: "todo", priority: "normal", screen: "buyout" });
      else if (review && !bafos.length) add({ ...p, id: `buyout:bafo:${pkg.id}`, group: "scope-review", title: `Waiting for best and final offers on ${pkg.name}`, detail: `Scope review held ${review.held!.at.slice(0, 10)}.`, status: "waiting", priority: "low", screen: "buyout" });
      if (anyEligible || bafos.length) add({ ...p, id: `award:select:${pkg.id}`, group: "scope-review", title: bafos.length ? `Choose the ${pkg.name} subcontractor` : `Hold the ${pkg.name} scope review and choose the subcontractor`, detail: bafos.length ? `Best and final: ${bafos.map(b => `${b.company} $${b.amount.toLocaleString("en-US")}`).join(", ")}.` : "At least one bid is fully leveled. Go through the scope and drawings with the low bidder, take their best and final offer, then award.", status: "todo", priority: "high", screen: bafos.length ? "contracts" : "buyout" });
    }

    if (award && stage) {
      const company = award.snapshot.company.name;
      const r = { refs: { awardId: award.id } };
      const byStage: Partial<Record<typeof stage, Omit<TodoTask, "id" | "group" | "screen" | "packageId" | "refs" | "count">>> = {
        // Awarded with Award subcontract (Marcel, 4 Dec): the agreement goes back and forth through the sub's portal.
        "agreement-subcontractor": { title: `Waiting for ${company} to review the ${pkg.name} subcontract`, detail: `Round ${award.review?.round ?? 1} is in their portal.`, status: "waiting", priority: "low" },
        "agreement-contractor": { title: `Answer ${company}'s comments on the ${pkg.name} subcontract`, detail: "They sent the agreement back. Accept, reject or reply to each comment and send it back.", status: "todo", priority: "high" },
        "agreement-agreed": { title: `Execute the ${pkg.name} subcontract`, detail: `${company} agreed to the agreement.`, status: "todo", priority: "high" },
        "exhibit-draft": { title: `Share Exhibit A with ${company}`, detail: `${pkg.name}: revision ${award.exhibit.revisions.length} is ready to send.`, status: "todo", priority: "high" },
        "exhibit-shared": { title: `Waiting for ${company} to review Exhibit A`, detail: `${pkg.name}: shared, no answer yet.`, status: "waiting", priority: "low" },
        "exhibit-changes-requested": { title: `Answer ${company}'s Exhibit A comments`, detail: `${pkg.name}: ${plural(unresolvedComments(award).length, "comment")} unresolved.`, status: "todo", priority: "high" },
        "exhibit-agreed": { title: `Generate the ${pkg.name} subcontract`, detail: "Exhibit A is agreed.", status: "todo", priority: "high" },
        "subcontract-draft": { title: `Send the ${pkg.name} subcontract for signature`, detail: `To ${company}.`, status: "todo", priority: "normal" },
        "signature-pending": { title: `Waiting for ${company} to sign the subcontract`, detail: pkg.name, status: "waiting", priority: "low" },
        "subcontractor-signed": { title: `Countersign the ${pkg.name} subcontract`, detail: `${company} has signed.`, status: "todo", priority: "high" },
        "countersigned": { title: `Execute the ${pkg.name} subcontract`, detail: "Both parties have signed.", status: "todo", priority: "normal" },
      };
      const task = byStage[stage];
      if (task) add({ ...task, ...p, ...r, id: `award:${stage}:${pkg.id}`, group: "award", screen: "contracts", count: 1 });
    }

    const done: Record<MilestoneKey, boolean> = {
      "scope-approved": form.length > 0 && drafts.length === 0,
      "bid-form-published": !!pkg.published && status === "published",
      "bidders-invited": invitations.length > 0,
      "bids-received": submitted.length > 0,
      "bids-leveled": anyEligible || !!award,
      "awarded": !!award,
      "exhibit-agreed": !!award && award.exhibit.status === "agreed",
      "subcontract-executed": award?.subcontract?.status === "executed",
    };
    const milestones = MILESTONES.map(m => ({ ...m, done: done[m.key] }));
    const count = milestones.filter(m => m.done).length;
    return { packageId: pkg.id, name: pkg.name, code: pkg.code, owner: pkg.owner, milestones, done: count, total: milestones.length, percent: percent(count, milestones.length) };
  });
  // One task for every empty trade, not one each: they all wait for the same files.
  if (waitingForFiles.length) add({ id: "scopes:wait-files", group: "scopes", title: `${plural(waitingForFiles.length, "trade")} wait${waitingForFiles.length === 1 ? "s" : ""} for the drawings`, detail: `${waitingForFiles.join(", ")}. Upload the drawings or the project manual in step 1; the AI drafts their scopes for you to approve.`, status: "waiting", priority: "low", screen: "documents", packageId: null, count: waitingForFiles.length });

  // ── Budget ──
  // Lines carried by the owner (when the budget marks them) are not the team's to approve or forecast.
  const counted = budget.lines.filter(l => !(l as { byOwner?: boolean }).byOwner);
  const draftLines = counted.filter(l => l.status !== "approved");
  const unforecast = counted.filter(l => l.classification === "direct" && l.forecast === null);
  const reviewAllowances = budget.allowances.filter(a => a.status === "review");
  const over = counted.filter(l => l.forecast !== null && l.forecast > l.budget);
  if (!counted.length) add({ id: "budget:empty", group: "budget", title: "Enter the project budget", detail: "No budget lines yet.", status: "todo", priority: "normal", screen: "budget", packageId: null, count: 0 });
  if (draftLines.length) add({ id: "budget:approve", group: "budget", title: `Approve ${plural(draftLines.length, "budget line")}`, detail: "Draft lines are not approved yet.", status: "todo", priority: "normal", screen: "budget", packageId: null, refs: { budgetLineIds: draftLines.map(l => l.id) }, count: draftLines.length });
  if (over.length) add({ id: "budget:over", group: "budget", title: `${plural(over.length, "budget line")} forecast over budget`, detail: over.map(l => `${l.description} (${l.costCenter})`).slice(0, 3).join(", ") + (over.length > 3 ? ", …" : ""), status: "todo", priority: "high", screen: "budget", packageId: null, refs: { budgetLineIds: over.map(l => l.id) }, count: over.length });
  if (unforecast.length) add({ id: "budget:forecast", group: "budget", title: `Set forecasts for ${plural(unforecast.length, "direct line")}`, detail: "No award, leveled bid or fully reviewed in-house estimate yet: level the bids, review the estimate or type the expected cost.", status: "todo", priority: "low", screen: "budget", packageId: null, refs: { budgetLineIds: unforecast.map(l => l.id) }, count: unforecast.length });
  // An award the budget can't place (lib/commitments) commits nothing until a line is linked or the trade is split.
  const unplaced = budgetCommitments(budget, awards, procurement).unplaced;
  if (unplaced.length) add({ id: "budget:awards", group: "budget", title: `Put ${plural(unplaced.length, "award")} in the budget`, detail: unplaced.slice(0, 2).map(u => `${u.company} (${u.trade}): ${u.reason}`).join(" ") + (unplaced.length > 2 ? " …" : ""), status: "todo", priority: "normal", screen: "budget", packageId: null, count: unplaced.length });
  if (reviewAllowances.length) add({ id: "budget:allowances", group: "budget", title: `Decide ${plural(reviewAllowances.length, "allowance")}`, detail: "Include or exclude each one, and link it to the budget line that carries it.", status: "todo", priority: "normal", screen: "allowances", packageId: null, refs: { allowanceIds: reviewAllowances.map(a => a.id) }, count: reviewAllowances.length });

  // ── RFIs ── (22 Oct, step 4: "RFIs due date to the architect")
  if (input.check) {
    const { issues, rfis } = input.check;
    const deadline = input.project?.rfi ? ` RFI deadline: ${input.project.rfi}.` : "";
    const toReview = issues.filter(i => i.status === "pending-review");
    const open = issues.filter(i => i.status === "open");
    const unsent = rfis.filter(r => r.status === "draft" || r.status === "approved");
    const sent = rfis.filter(r => r.status === "sent");
    const answered = rfis.filter(r => r.status === "answered");
    if (toReview.length) add({ id: "rfis:review", group: "rfis", title: `Review ${plural(toReview.length, "issue")} from Ask Structor and subcontractors`, detail: `Keep, combine or dismiss each before it goes to the architect.${deadline}`, status: "todo", priority: "normal", screen: "checks", packageId: null, count: toReview.length });
    if (open.length) add({ id: "rfis:open", group: "rfis", title: `Send or resolve ${plural(open.length, "open issue")}`, detail: `Put them in an RFI to the design team, or resolve them.${deadline}`, status: "todo", priority: "normal", screen: "checks", packageId: null, count: open.length });
    if (unsent.length) add({ id: "rfis:send", group: "rfis", title: `Send ${plural(unsent.length, "RFI")} to the design team`, detail: `${unsent.map(r => r.number).join(", ")}.${deadline}`, status: "todo", priority: "high", screen: "checks", packageId: null, count: unsent.length });
    if (sent.length) add({ id: "rfis:waiting", group: "rfis", title: `Waiting on ${plural(sent.length, "RFI answer")} from the design team`, detail: sent.map(r => r.due ? `${r.number} due ${r.due}` : r.number).join(", ") + "." + (input.project?.kickoff.rfiResponses ? ` Answers expected ${input.project.kickoff.rfiResponses}.` : ""), status: "waiting", priority: "low", screen: "checks", packageId: null, count: sent.length });
    if (answered.length) add({ id: "rfis:answered", group: "rfis", title: `Share or close ${plural(answered.length, "answered RFI")}`, detail: "Share each answer with the bidders it affects, then close it.", status: "todo", priority: "normal", screen: "checks", packageId: null, count: answered.length });
  }

  // ── Project setup ── (18 Oct: missing files in red, information to check in yellow; done work drops off)
  for (const step of input.setup?.steps ?? []) {
    if (step.id === "scopes" || step.id === "budget") continue; // the scope review and budget tasks above cover these
    const entries = step.items.length
      ? step.items.map(i => ({ key: `${step.id}:${i.id}`, label: i.label, status: i.status, note: i.note || i.why, level: i.level, file: !!i.category, reconsider: i.reconsider, decision: i.decision }))
      : [{ key: step.id, label: step.title, status: step.status, note: step.detail, level: step.level, file: false, reconsider: step.reconsider, decision: step.decision }];
    for (const e of entries) {
      const review = e.status === "needs-review" || e.status === "failed" || e.reconsider;
      if (!review && e.status !== "missing" && e.status !== "waiting") continue;
      const flag = review ? { tone: "yellow" as const, label: "Check information" } : { tone: "red" as const, label: e.file ? "Missing file" : "Missing" };
      const title = e.reconsider ? `Reconsider: ${e.label} marked not applicable` : review ? `${e.label} needs checking` : e.status === "waiting" ? `Waiting for: ${e.label}` : e.file ? `${e.label} not uploaded` : `${e.label} missing`;
      const detail = e.reconsider ? `The work type or estimate stage changed since it was marked not applicable (${e.decision?.reason ?? ""}).` : e.status === "waiting" && e.decision ? `${e.decision.responsible}: ${e.decision.reason}${e.decision.followUp ? `. Follow up ${e.decision.followUp}` : ""}.` : e.note;
      add({ id: `setup:${e.key}`, group: "setup", title, detail, status: e.status === "waiting" ? "waiting" : "todo", priority: e.level === "required" ? "high" : "normal", screen: step.screen, packageId: null, flag });
    }
  }

  // ── Schedule ── (15 Oct: unfinished activities of the next 3 weeks belong on the to-do list)
  if (input.schedule) {
    const { rows, today } = input.schedule;
    const soon = new Set(lookahead(rows, today).map(r => r.id));
    for (const r of rows) {
      if (r.status === "complete") continue;
      const who = r.owner ? ` Owner: ${r.owner}.` : "";
      const progress = `${r.progress}% complete.`;
      // Activities following procurement (lib/schedule-procurement) are late or unstarted because no bids are in.
      if (r.late && r.procurement === "bids-due") add({ id: `schedule:late:${r.id}`, group: "schedule", title: `${r.code} ${r.name}: no bids in yet`, detail: `Bids were due ${r.start}. Follow up with the invited companies, or move the due date on Bid packages.${who}`, status: "todo", priority: "high", screen: "packages", packageId: r.packageId });
      else if (r.notStartedOnTime && r.procurement === "buyout" && rows.some(x => x.procurement === "bids-due" && x.packageId === r.packageId && x.late)) continue; // one task per trade: its late bids-due
      else if (r.notStartedOnTime && r.procurement === "buyout") add({ id: `schedule:start:${r.id}`, group: "schedule", title: `${r.code} ${r.name}: no bids in yet`, detail: `Bidding was planned from ${r.start}; progress starts with the first bid.${who}`, status: "todo", priority: "high", screen: "packages", packageId: r.packageId });
      else if (r.late) add({ id: `schedule:late:${r.id}`, group: "schedule", title: `${r.code} ${r.name} is past its finish`, detail: `Planned finish ${r.finish}; ${progress}${who}`, status: "todo", priority: "high", screen: "schedule", packageId: r.packageId });
      else if (r.notStartedOnTime) add({ id: `schedule:start:${r.id}`, group: "schedule", title: `Start ${r.code} ${r.name}`, detail: `Planned to start ${r.start}.${who}`, status: "todo", priority: "high", screen: "schedule", packageId: r.packageId });
      else if (soon.has(r.id)) add({ id: `schedule:soon:${r.id}`, group: "schedule", title: `${r.code} ${r.name}`, detail: `${r.milestone ? `Due ${r.start}` : `${r.start} to ${r.finish}`}; ${progress}${who}`, status: "todo", priority: r.critical ? "normal" : "low", screen: "schedule", packageId: r.packageId });
    }
  }

  const project: ProjectMilestone[] = [
    { key: "project-facts", label: "Project information complete", done: !missing.length },
    { key: "project-files", label: "Project files uploaded", done: input.documents.length > 0 },
    { key: "budget-approved", label: "Budget approved", done: counted.length > 0 && !draftLines.length },
    { key: "allowances-decided", label: "Allowances decided", done: !reviewAllowances.length },
  ];

  const groupRank = new Map(TODO_GROUPS.map((g, i) => [g.group, i]));
  const rank = { high: 0, normal: 1, low: 2 };
  tasks.sort((a, b) => (a.status === b.status ? 0 : a.status === "todo" ? -1 : 1) || rank[a.priority] - rank[b.priority] || groupRank.get(a.group)! - groupRank.get(b.group)!);

  const done = packages.reduce((n, p) => n + p.done, 0) + project.filter(m => m.done).length;
  const total = packages.reduce((n, p) => n + p.total, 0) + project.length;
  return {
    tasks,
    groups: TODO_GROUPS.map(g => ({ ...g, todo: tasks.filter(t => t.group === g.group && t.status === "todo").length, waiting: tasks.filter(t => t.group === g.group && t.status === "waiting").length })),
    packages, project, progress: { done, total, percent: percent(done, total) },
  };
}

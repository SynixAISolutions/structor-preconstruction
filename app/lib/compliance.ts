// Compliance (Marcel's feedback log, 7 Nov): "We will add a section at the end of Subcontractor outreach called
// compliance - this would list every sub awarded the job and whether they are compliant with the wage scale, and any
// other certifications, it would list what their certification % is vs contract value and we would see if we are in
// compliance." His worked example: "this project needs to have 35% CBE participation - that means that 35% of the total
// project budget should be CBE. ... a budget for a project is $100M, then 35% CBE would mean that $35M of the project
// needs to be CBE. So if a sub says they are 100% CBE and their contract awarded value is 1,000,000 that would all count
// towards the CBE% - that means we would still need to have $34M in CBE from other contracts."
//
// What each company is certified for (and at what percent) is kept on the company in the subcontractor directory, so it
// follows the company from project to project. Whether an awarded company meets the wage scale is kept per project
// under "compliance". Pure: the screen renders the report and calls the actions.
//
// Marcel, 4 Dec (his change list, item 6, "Compliance (under Subcontractor outreach)"): the bidders invited from bid
// packages show up here too, before anything is awarded, each marked compliant or not with the RFP's requirements:
// wage scale, certifications, First Source, CBE. The requirements are Project information's plus what the RFP
// requirements reading found (lib/rfp-requirements); each bidder's answer comes from the directory and its bid, or from
// a person who marks it by hand when the data can't tell (kept with the project, under "compliance" too).

import type { Project } from "./projects";

/** A company's share of its work that counts toward a program: 100 for a certified firm, less for a joint venture. */
export type CompanyCertification = { program: string; percent: number };
export type WageScaleStatus = "compliant" | "not-compliant";
export type ComplianceRecord = { awardId: string; wageScale: WageScaleStatus | null; note: string; updatedAt: string; updatedBy: string };
/** A person's answer for one invited company against one requirement (`checkId`, see ComplianceCheck); `id` is "company|check". */
export type BidderMark = { id: string; bidderId: string; checkId: string; status: WageScaleStatus; updatedAt: string; updatedBy: string };
/** `marks`: absent on what was saved before 4 Dec. */
export type ComplianceState = { records: ComplianceRecord[]; marks?: BidderMark[] };
export const EMPTY_COMPLIANCE: ComplianceState = { records: [] };

/** An award as compliance needs it (lib/award's Award has all of these). */
export type AwardedContract = { id: string; packageId: string; bidderId: string; amount: number; cancelled: unknown; submissionId?: string; revisionNumber?: number; snapshot: { packageName: string; packageCode: string; company: { name: string } } };
/** A bid as compliance reads it: the certifications declared on each submitted revision (lib/submissions). */
export type DeclaringSubmission = { id: string; revisions: { number: number; certifications?: CompanyCertification[] }[] };

/**
 * What each awarded company declared about its certifications on the bid it was awarded on (the bid portal asks, Marcel's
 * feedback log 7 Nov), by award id: the awarded revision's, else the latest one's.
 */
export function declaredByAward(awards: AwardedContract[], submissions: DeclaringSubmission[]): Record<string, CompanyCertification[]> {
  const out: Record<string, CompanyCertification[]> = {};
  for (const award of awards) {
    const submission = submissions.find(s => s.id === award.submissionId);
    const revision = submission?.revisions.find(r => r.number === award.revisionNumber) ?? submission?.revisions.at(-1);
    if (revision?.certifications?.length) out[award.id] = revision.certifications;
  }
  return out;
}
export type DirectoryCompany = { id: string; company: string; certifications?: CompanyCertification[] };

/** `source`: where the percent came from — the company in the directory (confirmed), or only its bid (declared). */
export type ProgramShare = { program: string; percent: number | null; counted: number | null; source: "directory" | "bid" | null };
export type ComplianceRow = {
  awardId: string; packageId: string; trade: string; code: string; company: string; companyId: string | null;
  amount: number; wageScale: WageScaleStatus | null; note: string;
  /** One per project program, in the project's order: the company's percent (null when not recorded) and the dollars it counts. */
  programs: ProgramShare[];
};
export type ProgramTotal = {
  program: string;
  /** The share the project requires, in percent; null when none was set in Project information. */
  target: number | null;
  /** Dollars required: the target share of the base. */
  required: number | null;
  /** Dollars counted so far from awarded contracts. */
  counted: number;
  /** Counted dollars as a share of the base, in percent. */
  share: number | null;
  /** Dollars still to find in contracts not yet awarded; 0 once met. */
  shortfall: number | null;
  met: boolean | null;
  /** Awarded companies whose percent for this program isn't recorded: they may count, but nothing is counted yet. */
  unknown: number;
};
export type ComplianceReport = {
  /** What the targets are a share of: the budget summary's total, else the internal project value. */
  base: number | null; baseSource: "budget" | "project value" | null;
  rows: ComplianceRow[]; programs: ProgramTotal[];
  wageScale: { required: boolean | null; type: string; compliant: number; notCompliant: number; unconfirmed: number };
  awarded: number;
};

export class ComplianceRuleError extends Error {
  constructor(message: string) { super(message); this.name = "ComplianceRuleError"; }
}
const fail = (message: string): never => { throw new ComplianceRuleError(message); };
const cents = (v: number) => Math.round(v * 100) / 100;

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The directory company behind an award: by its id, else by name (a company added before ids were kept). */
export const companyFor = (directory: DirectoryCompany[], award: Pick<AwardedContract, "bidderId" | "snapshot">): DirectoryCompany | null =>
  directory.find(c => c.id === award.bidderId) ?? directory.find(c => sameName(c.company, award.snapshot.company.name)) ?? null;

/** A company's percent for a program, or null when not recorded. */
export const certificationPercent = (company: DirectoryCompany | null, program: string): number | null =>
  company?.certifications?.find(c => sameName(c.program, program))?.percent ?? null;

/**
 * Every awarded (not cancelled) contract against the project's wage scale and certification targets. A program's
 * counted dollars are each contract's amount times the company's percent for it; the targets are shares of the budget
 * summary's total when there is one, else of the internal project value.
 */
export function complianceReport(input: { project: Pick<Project, "certifications" | "certificationTargets" | "kickoff" | "value">; budgetTotal: number | null; awards: AwardedContract[]; directory: DirectoryCompany[]; state: ComplianceState; declared?: Record<string, CompanyCertification[]> }): ComplianceReport {
  const { project, awards, directory, state } = input;
  const base = input.budgetTotal && input.budgetTotal > 0 ? input.budgetTotal : project.value > 0 ? project.value : null;
  const baseSource = input.budgetTotal && input.budgetTotal > 0 ? "budget" : project.value > 0 ? "project value" : null;
  const programs = project.certifications;
  const rows: ComplianceRow[] = awards.filter(a => !a.cancelled).map(award => {
    const company = companyFor(directory, award);
    const record = state.records.find(r => r.awardId === award.id);
    return {
      awardId: award.id, packageId: award.packageId, trade: award.snapshot.packageName, code: award.snapshot.packageCode,
      company: company?.company ?? award.snapshot.company.name, companyId: company?.id ?? null, amount: award.amount,
      wageScale: record?.wageScale ?? null, note: record?.note ?? "",
      // The directory's percent is the confirmed one; until there is one, what the company declared on its bid counts.
      programs: programs.map(program => {
        const confirmed = certificationPercent(company, program);
        const declared = input.declared?.[award.id]?.find(c => sameName(c.program, program))?.percent ?? null;
        const percent = confirmed ?? declared;
        return { program, percent, counted: percent === null ? null : cents(award.amount * percent / 100), source: confirmed !== null ? "directory" as const : declared !== null ? "bid" as const : null };
      }),
    };
  }).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }) || a.trade.localeCompare(b.trade));
  const totals: ProgramTotal[] = programs.map((program, i) => {
    const target = project.certificationTargets?.[program] ?? null;
    const counted = cents(rows.reduce((t, r) => t + (r.programs[i].counted ?? 0), 0));
    const required = target === null || base === null ? null : cents(base * target / 100);
    return {
      program, target, required, counted,
      share: base === null ? null : Math.round((counted / base) * 10000) / 100,
      shortfall: required === null ? null : Math.max(0, cents(required - counted)),
      met: required === null ? null : counted >= required,
      unknown: rows.filter(r => r.programs[i].percent === null).length,
    };
  });
  const required = project.kickoff?.wageScale ?? null;
  return {
    base, baseSource, rows, programs: totals, awarded: rows.length,
    wageScale: {
      required, type: project.kickoff?.wageScaleType ?? "",
      compliant: rows.filter(r => r.wageScale === "compliant").length,
      notCompliant: rows.filter(r => r.wageScale === "not-compliant").length,
      unconfirmed: rows.filter(r => r.wageScale === null).length,
    },
  };
}

/** Records whether an awarded company meets the project's wage scale (null: not confirmed yet), with an optional note. */
export function setWageScaleCompliance(state: ComplianceState, awardIds: string[], awardId: string, status: WageScaleStatus | null, note: string | undefined, by: string, at = new Date().toISOString()): ComplianceState {
  if (!awardIds.includes(awardId)) fail("That contract isn't awarded on this project.");
  if (status !== null && status !== "compliant" && status !== "not-compliant") fail("Choose compliant, not compliant, or not confirmed.");
  if (note !== undefined && note.length > 1000) fail("Keep the note under 1,000 characters.");
  const current = state.records.find(r => r.awardId === awardId);
  const next: ComplianceRecord = { awardId, wageScale: status, note: note?.trim() ?? current?.note ?? "", updatedAt: at, updatedBy: by };
  return { ...state, records: [...state.records.filter(r => r.awardId !== awardId), next] };
}

/**
 * Sets (or with null, clears) a directory company's percent for a program, from 0 to 100. Returns the directory with that
 * company changed; every project reads it from there.
 */
export function setCompanyCertification<C extends DirectoryCompany>(directory: C[], companyId: string, program: string, percent: number | null): C[] {
  const name = program.trim();
  if (!name) fail("Name the certification program.");
  if (percent !== null && (!Number.isFinite(percent) || percent < 0 || percent > 100)) fail(`Enter the company's ${name} share as a percent from 0 to 100.`);
  if (!directory.some(c => c.id === companyId)) fail("That company isn't in the subcontractor directory.");
  return directory.map(c => {
    if (c.id !== companyId) return c;
    const others = (c.certifications ?? []).filter(x => !sameName(x.program, name));
    return { ...c, certifications: percent === null ? others : [...others, { program: name, percent }] };
  });
}

/** What a bid declared on one of its revisions (the given one, else the latest). */
export const declaredOn = (submissions: DeclaringSubmission[], submissionId: string | null | undefined, revisionNumber?: number | null): CompanyCertification[] => {
  const submission = submissions.find(s => s.id === submissionId);
  return (submission?.revisions.find(r => r.number === revisionNumber) ?? submission?.revisions.at(-1))?.certifications ?? [];
};

/**
 * A bidder's share for each of the project's programs, for choosing between bidders (Marcel's feedback log, 7 Nov: "when
 * we are choosing subs, I would like the software to say how much % CBE we are getting per the chosen subs"): the
 * directory's confirmed percent, else what its bid declared. `counted` is the dollars at `amount`.
 */
export function bidderCertifications(programs: string[], company: DirectoryCompany | null, declared: CompanyCertification[], amount: number | null): ProgramShare[] {
  return programs.map(program => {
    const confirmed = certificationPercent(company, program);
    const stated = declared.find(c => sameName(c.program, program))?.percent ?? null;
    const percent = confirmed ?? stated;
    return { program, percent, counted: percent === null || amount === null ? null : cents(amount * percent / 100), source: confirmed !== null ? "directory" : stated !== null ? "bid" : null };
  });
}

/** A company's certifications in words: "CBE 100%, First Source 51%". */
export const certificationLabel = (certifications: CompanyCertification[] = []): string =>
  certifications.map(c => `${c.program} ${Number.isInteger(c.percent) ? c.percent : c.percent.toFixed(2)}%`).join(", ");

/**
 * Certifications typed as words, as the directory's company form takes them: "CBE 100, First Source 51%". A program
 * without a number is certified in full (100). Throws with a message to show when a percent isn't 0 to 100.
 */
export function parseCertificationText(text: string): CompanyCertification[] {
  const out: CompanyCertification[] = [];
  for (const part of text.split(/[,;\n]/).map(p => p.trim()).filter(Boolean)) {
    const match = part.match(/^(.*?)(?:\s+(\d+(?:\.\d+)?)\s*%?)?$/);
    const program = (match?.[1] ?? part).trim().replace(/[:\-–]\s*$/, "").trim();
    const percent = match?.[2] === undefined ? 100 : Number(match[2]);
    if (!program) fail(`Name the program in "${part}".`);
    if (!(percent >= 0 && percent <= 100)) fail(`${program}: enter a percent from 0 to 100.`);
    if (!out.some(c => sameName(c.program, program))) out.push({ program, percent });
  }
  return out;
}

/** The report as CSV rows for export: one row per contract, then a total per program, then the invited bidders. */
export function complianceRows(report: ComplianceReport, invited?: InvitedCompliance): (string | number)[][] {
  const programs = report.programs.map(p => p.program);
  const status = (s: CheckStatus) => CHECK_STATUS_LABELS[s];
  const bidders = !invited?.groups.length ? [] : [
    [],
    ["Invited bidders", "Code", "Company", "Invitation", ...invited.checks.map(c => c.label), "Overall"],
    ...invited.groups.flatMap(g => g.rows.map(r => [g.trade, g.code, r.company, r.invitationStatus, ...r.checks.map(c => `${status(c.status)}${c.detail ? ` (${c.detail})` : ""}`), status(r.overall)])),
  ];
  return [
    ["Trade", "Code", "Subcontractor", "Contract value", "Wage scale", ...programs.flatMap(p => [`${p} %`, `${p} counted`]), "Note"],
    ...report.rows.map(r => [r.trade, r.code, r.company, r.amount, r.wageScale === "compliant" ? "Compliant" : r.wageScale === "not-compliant" ? "Not compliant" : "Not confirmed", ...r.programs.flatMap(p => [p.percent ?? "", p.counted ?? ""]), r.note]),
    [],
    ["Program", "Required %", "Required $", "Counted $", "Counted % of base", "Still needed $"],
    ...report.programs.map(p => [p.program, p.target ?? "", p.required ?? "", p.counted, p.share ?? "", p.shortfall ?? ""]),
    ...bidders,
  ];
}

// ── The RFP's requirements, and every invited bidder against them (Marcel, 4 Dec, item 6) ───────────────────────

/** One requirement each bidder is checked against: the wage scale, or one certification / participation program. */
export type ComplianceCheck = {
  /** "wage-scale", or "program:" and the program's name. */
  id: string; kind: "wage-scale" | "program"; label: string; program: string | null;
  /** The share of the work the project needs to go to the program, in percent: Project information's, else the RFP's words. */
  target: number | null;
  /** Set in Project information (where the participation totals come from). */
  inProject: boolean;
  /** The RFP requirements lines that state it. */
  sources: { id: string; text: string; page: number; docName: string }[];
  /** Which wage scale ("Davis-Bacon"), when Project information or the RFP's words say; "" for a program. */
  wageType: string;
};
/** An RFP requirements line as compliance reads it (lib/rfp-requirements RfpRequirement has all of these). */
export type RequirementLine = { id: string; text: string; quote: string; page: number; docName: string; status: string };

const WAGE_WORDS = /\bDavis[- ]Bacon\b|\bprevailing wages?\b|\bwage (scales?|rates?|determinations?|decisions?)\b|\bcertified payrolls?\b|\bliving wages?\b/i;
/** The programs the RFP's words name, as the directory usually records them. */
const PROGRAM_WORDS: [string, RegExp][] = [
  ["CBE", /\bCBEs?\b|\bcertified business enterprises?\b/i],
  ["MBE", /\bMBEs?\b|\bminority[- ]owned\b|\bminority business\b/i],
  ["WBE", /\bWBEs?\b|\bwom[ae]n[- ]owned\b|\bwomen'?s business\b/i],
  ["SBE", /\bSBEs?\b|\bsmall business enterprises?\b/i],
  ["DBE", /\bDBEs?\b|\bdisadvantaged business\b/i],
  ["LSDBE", /\bLSDBEs?\b|\blocal,? small,? (and )?disadvantaged\b/i],
  ["First Source", /\bfirst[- ]source\b|\b1st source\b/i],
];
/** A program's usual name ("Certified Business Enterprise" is CBE), else its own. */
export const programName = (name: string): string => PROGRAM_WORDS.find(([, words]) => words.test(name))?.[0] ?? name.trim();
const sameProgram = (a: string, b: string) => sameName(programName(a), programName(b));
const escapeWords = (text: string) => text.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The percent stated nearest a program's name in a line: "CBE participation of 35%", "35% CBE and 20% MBE". */
function percentNear(text: string, words: RegExp): number | null {
  const at = text.search(words);
  if (at < 0) return null;
  let best: { distance: number; value: number } | null = null;
  for (const m of text.matchAll(/(\d{1,3}(?:\.\d+)?)\s*(?:%|percent\b)/gi)) {
    const value = Number(m[1]), distance = Math.abs((m.index ?? 0) - at);
    if (value > 0 && value <= 100 && (!best || distance < best.distance)) best = { distance, value };
  }
  return best?.value ?? null;
}

/**
 * What each bidder is checked against: the wage scale when Project information says there is one, or the RFP's lines
 * name one and Project information doesn't say there's none; every program Project information lists, then any other
 * the RFP's lines name. A line marked Not applicable in RFP requirements counts for nothing. First Source is a hiring
 * agreement, so a percent near it isn't a share of the work.
 */
export function complianceChecks(project: Pick<Project, "certifications" | "certificationTargets" | "kickoff">, lines: RequirementLine[] = []): ComplianceCheck[] {
  const live = lines.filter(l => l.status !== "na");
  const sourceOf = (l: RequirementLine) => ({ id: l.id, text: l.text, page: l.page, docName: l.docName });
  const checks: ComplianceCheck[] = [];
  const wageLines = live.filter(l => WAGE_WORDS.test(l.text));
  const wage = project.kickoff?.wageScale;
  if (wage === true || (wage !== false && wageLines.length)) {
    const said = wageLines.map(l => l.text).join(" ");
    const type = project.kickoff?.wageScaleType || (/Davis[- ]Bacon/i.test(said) ? "Davis-Bacon" : /prevailing/i.test(said) ? "Prevailing wage" : /living wage/i.test(said) ? "Living wage" : "");
    checks.push({ id: "wage-scale", kind: "wage-scale", label: type ? `Wage scale (${type})` : "Wage scale", program: null, target: null, inProject: wage === true, sources: wageLines.map(sourceOf), wageType: type });
  }
  const found = PROGRAM_WORDS.filter(([, words]) => live.some(l => words.test(l.text))).map(([name]) => name);
  const programs = [...project.certifications, ...found.filter(name => !project.certifications.some(p => sameProgram(p, name)))];
  for (const program of programs) {
    const words = PROGRAM_WORDS.find(([name]) => sameProgram(name, program))?.[1] ?? new RegExp(`\\b${escapeWords(program)}\\b`, "i");
    const stating = live.filter(l => words.test(l.text));
    const stated = programName(program) === "First Source" ? null : stating.map(l => percentNear(l.text, words)).find(v => v !== null) ?? null;
    const inProject = project.certifications.includes(program);
    checks.push({ id: `program:${program}`, kind: "program", label: program, program, target: (inProject ? project.certificationTargets?.[program] : undefined) ?? stated, inProject, sources: stating.map(sourceOf), wageType: "" });
  }
  return checks;
}

/**
 * The project as the participation totals read it once the RFP's requirements are in: programs the RFP names that
 * Project information doesn't list are added with the share the RFP states, and a wage scale the RFP sets counts as
 * required. What Project information says always wins.
 */
export function withRfpRequirements<P extends Pick<Project, "certifications" | "certificationTargets" | "kickoff">>(project: P, checks: ComplianceCheck[]): P {
  const added = checks.filter(c => c.kind === "program" && !c.inProject);
  const wage = checks.find(c => c.kind === "wage-scale" && !c.inProject);
  if (!added.length && !wage) return project;
  return {
    ...project,
    certifications: [...project.certifications, ...added.map(c => c.program!)],
    certificationTargets: { ...Object.fromEntries(added.flatMap(c => c.target === null ? [] : [[c.program!, c.target]])), ...project.certificationTargets },
    kickoff: wage ? { ...project.kickoff, wageScale: true, wageScaleType: project.kickoff?.wageScaleType || wage.wageType } : project.kickoff,
  };
}

export type CheckStatus = "compliant" | "not-compliant" | "unknown";
export const CHECK_STATUS_LABELS: Record<CheckStatus, string> = { compliant: "Compliant", "not-compliant": "Not compliant", unknown: "Unknown" };
/** One bidder against one requirement. `auto` is what the data says; `status` is what counts, a person's mark first. */
export type BidderCheck = { checkId: string; status: CheckStatus; auto: CheckStatus; source: "hand" | "directory" | "bid" | "award" | null; percent: number | null; detail: string; mark: BidderMark | null };
export type InvitedBidder = { invitationId: string; bidderId: string; company: string; companyId: string | null; invitationStatus: string; checks: BidderCheck[]; overall: CheckStatus };
export type InvitedGroup = { packageId: string; trade: string; code: string; rows: InvitedBidder[] };
export type InvitedCompliance = { checks: ComplianceCheck[]; groups: InvitedGroup[]; bidders: number; compliant: number; notCompliant: number; unknown: number };

/** An invitation as compliance needs it (lib/procurement's Invitation has all of these). */
export type InvitationLike = { id: string; packageId: string; bidderId: string; status: string };
export type PackageLike = { id: string; name: string; code: string };
/** A bid as compliance reads it, with the invitation it answers (lib/submissions' Submission has all of these). */
export type InvitedSubmission = DeclaringSubmission & { invitationId: string };

const markId = (bidderId: string, checkId: string) => `${bidderId}|${checkId}`;
export const markFor = (state: ComplianceState, bidderId: string, checkId: string): BidderMark | null =>
  state.marks?.find(m => m.bidderId === bidderId && m.checkId === checkId) ?? null;
const overallOf = (checks: BidderCheck[]): CheckStatus =>
  checks.some(c => c.status === "not-compliant") ? "not-compliant" : !checks.length || checks.some(c => c.status === "unknown") ? "unknown" : "compliant";

/**
 * Every company invited through Bid packages, by trade in CSI order, against each requirement. A program is met when the
 * directory gives the company a share above 0 (a recorded 0 is not met), else when its bid for that package declared
 * one; the wage scale only from a person: a mark here, else the wage scale recorded on its award for that package.
 * Nothing known is Unknown, never assumed either way.
 */
export function invitedCompliance(input: { checks: ComplianceCheck[]; invitations: InvitationLike[]; packages: PackageLike[]; directory: DirectoryCompany[]; submissions?: InvitedSubmission[]; awards?: AwardedContract[]; state: ComplianceState }): InvitedCompliance {
  const { checks, directory, state } = input;
  const groups: InvitedGroup[] = input.packages.flatMap(pkg => {
    const invited = input.invitations.filter(i => i.packageId === pkg.id);
    if (!invited.length) return [];
    const rows = invited.map((invitation): InvitedBidder => {
      const company = directory.find(c => c.id === invitation.bidderId) ?? null;
      const bid = input.submissions?.find(s => s.invitationId === invitation.id);
      const declared = bid ? declaredOn(input.submissions!, bid.id) : [];
      const award = input.awards?.find(a => !a.cancelled && a.packageId === pkg.id && a.bidderId === invitation.bidderId);
      const record = award && state.records.find(r => r.awardId === award.id);
      const rowChecks = checks.map((check): BidderCheck => {
        let auto: CheckStatus = "unknown", source: BidderCheck["source"] = null, percent: number | null = null, detail = "";
        if (check.kind === "program") {
          const confirmed = company?.certifications?.find(c => sameProgram(c.program, check.program!))?.percent ?? null;
          const stated = declared.find(c => sameProgram(c.program, check.program!))?.percent ?? null;
          percent = confirmed ?? stated;
          if (percent !== null) {
            auto = percent > 0 ? "compliant" : "not-compliant";
            source = confirmed !== null ? "directory" : "bid";
            detail = `${check.program} ${Number.isInteger(percent) ? percent : percent.toFixed(2)}% ${source === "directory" ? "in the directory" : "declared on the bid"}`;
          } else detail = company ? "Not recorded in the directory" : "Not in the directory";
        } else if (record?.wageScale) {
          auto = record.wageScale; source = "award"; detail = "Recorded on the award";
        } else detail = "Not confirmed yet";
        const mark = markFor(state, invitation.bidderId, check.id);
        return mark
          ? { checkId: check.id, status: mark.status, auto, source: "hand", percent, detail: `Marked by ${mark.updatedBy}`, mark }
          : { checkId: check.id, status: auto, auto, source, percent, detail, mark: null };
      });
      return { invitationId: invitation.id, bidderId: invitation.bidderId, company: company?.company ?? "Company not in the directory", companyId: company?.id ?? null, invitationStatus: invitation.status, checks: rowChecks, overall: overallOf(rowChecks) };
    }).sort((a, b) => a.company.localeCompare(b.company));
    return [{ packageId: pkg.id, trade: pkg.name, code: pkg.code, rows }];
  }).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }) || a.trade.localeCompare(b.trade));
  const rows = groups.flatMap(g => g.rows);
  return { checks, groups, bidders: rows.length, compliant: rows.filter(r => r.overall === "compliant").length, notCompliant: rows.filter(r => r.overall === "not-compliant").length, unknown: rows.filter(r => r.overall === "unknown").length };
}

/** Marks an invited company compliant or not with one requirement, by hand; null takes the mark off, so the data decides. */
export function setBidderMark(state: ComplianceState, bidderIds: string[], checkIds: string[], bidderId: string, checkId: string, status: WageScaleStatus | null, by: string, at = new Date().toISOString()): ComplianceState {
  if (!bidderIds.includes(bidderId)) fail("That company isn't invited to bid on this project.");
  if (!checkIds.includes(checkId)) fail("That requirement isn't on this project.");
  if (status !== null && status !== "compliant" && status !== "not-compliant") fail("Choose compliant or not compliant.");
  const others = (state.marks ?? []).filter(m => !(m.bidderId === bidderId && m.checkId === checkId));
  return { ...state, marks: status === null ? others : [...others, { id: markId(bidderId, checkId), bidderId, checkId, status, updatedAt: at, updatedBy: by }] };
}

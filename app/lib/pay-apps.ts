// Pay applications for the awarded subcontracts (roadmap: "Schedules of values and AIA G702 and G703 pay applications
// from the awarded contracts"). Each awarded trade gets a schedule of values: one line for the subcontract amount to
// start, broken down by the project manager or as the subcontractor sends it, its original lines always adding up to the
// contract sum; approved change orders are added as lines of their own (CO-1, CO-2), as on the AIA G703. Each month's
// application records, line by line, the work completed this period and the materials stored; Structor works out the
// G703 continuation sheet (columns A to I) and the G702 summary (lines 1 to 9) with the retainage, and both export to
// Excel. Certifying an application freezes its figures, so later change orders never alter what was certified. Pure;
// the Contracts screen keeps the records in the project's "pay-apps" draft, which a project manager or a division leader
// changes (lib/roles).

export type SovLine = { id: string; item: string; description: string; scheduled: number; changeOrder?: boolean };
/** One line's progress in one application: work completed this period, and materials presently stored at its end (USD). */
export type PayLine = { lineId: string; thisPeriod: number; stored: number };
export type G703Row = { lineId: string; item: string; description: string; scheduled: number; fromPrevious: number; thisPeriod: number; stored: number; completedStored: number; percent: number; balance: number; retainage: number };
export type G702 = { originalSum: number; changeOrders: number; sumToDate: number; completedStored: number; retainage: number; earnedLessRetainage: number; previousCertificates: number; currentDue: number; balanceToFinish: number };
/** Who certified it and when, with its figures as certified. */
export type Certification = { by: string; at: string; rows: G703Row[]; total: G703Row; summary: G702 };
export type PayApp = { id: string; number: number; periodTo: string; lines: PayLine[]; certified: Certification | null; createdAt: string; createdBy: string };
export type ContractPayments = { awardId: string; packageId: string; trade: string; company: string; contractSum: number; retainagePercent: number; sov: SovLine[]; apps: PayApp[] };
export type PayAppState = { contracts: ContractPayments[] };
export const EMPTY_PAY_APPS: PayAppState = { contracts: [] };

export class PayAppError extends Error {}
const fail = (message: string): never => { throw new PayAppError(message); };
const cents = (n: number) => Math.round(n * 100) / 100;
const percentOf = (part: number, whole: number) => whole ? Math.round((part / whole) * 10000) / 100 : 0;
export const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

export const contractOf = (state: PayAppState, awardId: string): ContractPayments | undefined => state.contracts.find(c => c.awardId === awardId);
const find = (state: PayAppState, awardId: string) => contractOf(state, awardId) ?? fail("Start this subcontract's pay applications first.");
const appOf = (contract: ContractPayments, appId: string) => contract.apps.find(a => a.id === appId) ?? fail("That application is gone.");
const put = (state: PayAppState, contract: ContractPayments): PayAppState => ({
  contracts: state.contracts.some(c => c.awardId === contract.awardId) ? state.contracts.map(c => c.awardId === contract.awardId ? contract : c) : [...state.contracts, contract],
});
const originalTotal = (contract: Pick<ContractPayments, "sov">) => cents(contract.sov.filter(l => !l.changeOrder).reduce((n, l) => n + l.scheduled, 0));
const certifiedAny = (contract: ContractPayments) => contract.apps.some(a => a.certified);

/** Why the schedule of values can't be used as it stands, or null. */
export function sovProblem(contract: ContractPayments): string | null {
  const total = originalTotal(contract);
  return Math.abs(total - contract.contractSum) > 0.005 ? `The schedule of values adds up to ${money(total)}; the contract sum is ${money(contract.contractSum)}.` : null;
}

/** A subcontract's pay applications: its schedule of values one line for the contract sum, 10% retainage. */
export function startContract(state: PayAppState, award: { id: string; packageId: string; amount: number; trade: string; company: string }): PayAppState {
  if (contractOf(state, award.id)) return state;
  if (!(award.amount > 0)) fail("The award has no subcontract amount yet.");
  return put(state, {
    awardId: award.id, packageId: award.packageId, trade: award.trade, company: award.company, contractSum: cents(award.amount), retainagePercent: 10,
    sov: [{ id: newId(), item: "1", description: `${award.trade} subcontract work`, scheduled: cents(award.amount) }], apps: [],
  });
}

/** The award's amount changed (a best and final offer, a revision) before any application was certified. */
export function setContractSum(state: PayAppState, awardId: string, amount: number): PayAppState {
  const contract = find(state, awardId);
  if (!(amount > 0)) fail("Enter the subcontract amount.");
  if (certifiedAny(contract)) fail("An application is certified: changes to the contract sum go in as change orders.");
  const original = contract.sov.filter(l => !l.changeOrder);
  const sov = original.length === 1 ? contract.sov.map(l => l.id === original[0].id ? { ...l, scheduled: cents(amount) } : l) : contract.sov;
  return put(state, { ...contract, contractSum: cents(amount), sov });
}

/** Billed to date on a line: completed and stored in the latest application. */
function billedOn(contract: ContractPayments, lineId: string): number {
  const last = contract.apps.at(-1);
  if (!last) return 0;
  const p = last.lines.find(x => x.lineId === lineId);
  return cents(previousCompleted(contract, last.number, lineId) + (p?.thisPeriod ?? 0) + (p?.stored ?? 0));
}

/**
 * The schedule of values: its original lines add up to the contract sum; change-order lines are added on top. Lines keep
 * their ids; a line already billed stays, and never drops below what's billed on it.
 */
export function setSov(state: PayAppState, awardId: string, lines: { id?: string; item: string; description: string; scheduled: number; changeOrder?: boolean }[]): PayAppState {
  const contract = find(state, awardId);
  if (!lines.some(l => !l.changeOrder)) fail("Keep at least one line of the original contract.");
  const clean = lines.map((l, i): SovLine => {
    const description = l.description.replace(/\s+/g, " ").trim() || fail(`Describe line ${i + 1}.`);
    const scheduled = Number(l.scheduled);
    if (!Number.isFinite(scheduled) || (!l.changeOrder && scheduled < 0)) fail(`Line ${i + 1} needs a scheduled value of zero or more.`);
    const kept = l.id ? contract.sov.find(s => s.id === l.id) : undefined;
    return { id: kept?.id ?? newId(), item: l.item.trim() || String(i + 1), description, scheduled: cents(scheduled), ...(l.changeOrder ? { changeOrder: true } : {}) };
  });
  const next = { ...contract, sov: clean };
  const problem = sovProblem(next);
  if (problem) fail(problem);
  const kept = new Set(clean.map(l => l.id));
  const gone = contract.sov.find(l => !kept.has(l.id) && billedOn(contract, l.id) > 0.005);
  if (gone) fail(`Line ${gone.item} is billed on a pay application and can't be removed.`);
  const under = clean.find(l => l.scheduled >= 0 && billedOn(contract, l.id) > l.scheduled + 0.005);
  if (under) fail(`Line ${under.item} has ${money(billedOn(contract, under.id))} billed: its scheduled value can't be less.`);
  return put(state, { ...next, apps: contract.apps.map(a => a.certified ? a : { ...a, lines: clean.map(l => a.lines.find(p => p.lineId === l.id) ?? { lineId: l.id, thisPeriod: 0, stored: 0 }) }) });
}

/** An approved change order, as a line of its own on the schedule of values (a deduct is a negative amount). */
export function addChangeOrder(state: PayAppState, awardId: string, change: { description: string; amount: number }): PayAppState {
  const contract = find(state, awardId);
  const description = change.description.replace(/\s+/g, " ").trim() || fail("Describe the change order.");
  if (!Number.isFinite(change.amount) || change.amount === 0) fail("Enter the change order's amount.");
  const number = contract.sov.filter(l => l.changeOrder).length + 1;
  const line: SovLine = { id: newId(), item: `CO-${number}`, description, scheduled: cents(change.amount), changeOrder: true };
  return put(state, { ...contract, sov: [...contract.sov, line], apps: contract.apps.map(a => a.certified ? a : { ...a, lines: [...a.lines, { lineId: line.id, thisPeriod: 0, stored: 0 }] }) });
}

export function setRetainage(state: PayAppState, awardId: string, percent: number): PayAppState {
  const contract = find(state, awardId);
  if (!Number.isFinite(percent) || percent < 0 || percent > 20) fail("Retainage is a percentage from 0 to 20.");
  if (certifiedAny(contract)) fail("Retainage can't change once an application is certified.");
  return put(state, { ...contract, retainagePercent: Math.round(percent * 100) / 100 });
}

/** The next application, for the period ending `periodTo` (yyyy-mm-dd); one open at a time, stored materials carried over. */
export function addPayApp(state: PayAppState, awardId: string, periodTo: string, by: string, when = now()): PayAppState {
  const contract = find(state, awardId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(periodTo)) fail("Enter the period's end date.");
  const problem = sovProblem(contract);
  if (problem) fail(`${problem} Fix the schedule of values first.`);
  const last = contract.apps.at(-1);
  if (last && !last.certified) fail(`Certify application ${last.number} first.`);
  if (last && periodTo <= last.periodTo) fail(`The period ends after application ${last.number}'s, ${last.periodTo}.`);
  const app: PayApp = {
    id: newId(), number: (last?.number ?? 0) + 1, periodTo, certified: null, createdAt: when, createdBy: by,
    lines: contract.sov.map(l => ({ lineId: l.id, thisPeriod: 0, stored: last?.lines.find(p => p.lineId === l.id)?.stored ?? 0 })),
  };
  return put(state, { ...contract, apps: [...contract.apps, app] });
}

/** Removes the latest application while it isn't certified. */
export function removePayApp(state: PayAppState, awardId: string, appId: string): PayAppState {
  const contract = find(state, awardId);
  const app = appOf(contract, appId);
  if (app.certified) fail(`Application ${app.number} is certified.`);
  if (contract.apps.at(-1)?.id !== appId) fail("Only the latest application can be removed.");
  return put(state, { ...contract, apps: contract.apps.filter(a => a.id !== appId) });
}

/** A line's work this period or materials stored; never past the line's scheduled value. */
export function setProgress(state: PayAppState, awardId: string, appId: string, change: { lineId: string; thisPeriod?: number; stored?: number }): PayAppState {
  const contract = find(state, awardId);
  const app = appOf(contract, appId);
  if (app.certified) fail(`Application ${app.number} is certified and can't change.`);
  const sov = contract.sov.find(l => l.id === change.lineId) ?? fail("That line is gone.");
  const current = app.lines.find(p => p.lineId === sov.id) ?? { lineId: sov.id, thisPeriod: 0, stored: 0 };
  const next: PayLine = { ...current, ...(change.thisPeriod !== undefined ? { thisPeriod: cents(change.thisPeriod) } : {}), ...(change.stored !== undefined ? { stored: cents(change.stored) } : {}) };
  if (!Number.isFinite(next.thisPeriod) || !Number.isFinite(next.stored) || next.stored < 0) fail("Enter amounts in dollars.");
  const before = previousCompleted(contract, app.number, sov.id);
  const limit = Math.max(sov.scheduled, 0), floor = Math.min(sov.scheduled, 0);
  if (before + next.thisPeriod < floor - 0.005) fail("Work completed can't go below zero.");
  if (before + next.thisPeriod + next.stored > limit + 0.005) fail(`Line ${sov.item} would pass its scheduled value, ${money(sov.scheduled)}.`);
  return put(state, { ...contract, apps: contract.apps.map(a => a.id === appId ? { ...a, lines: a.lines.some(p => p.lineId === sov.id) ? a.lines.map(p => p.lineId === sov.id ? next : p) : [...a.lines, next] } : a) });
}

/** Certifies an application: its figures are frozen as they stand. */
export function certify(state: PayAppState, awardId: string, appId: string, by: string, when = now()): PayAppState {
  const contract = find(state, awardId);
  const app = appOf(contract, appId);
  if (app.certified) return state;
  const who = by.trim() || fail("Say who certifies it.");
  const problem = sovProblem(contract);
  if (problem) fail(problem);
  const { rows, total } = g703(contract, appId);
  return put(state, { ...contract, apps: contract.apps.map(a => a.id === appId ? { ...a, certified: { by: who, at: when, rows, total, summary: g702(contract, appId) } } : a) });
}

/** Reopens the latest certified application, to correct it (nothing after it yet). */
export function reopenPayApp(state: PayAppState, awardId: string, appId: string): PayAppState {
  const contract = find(state, awardId);
  const app = appOf(contract, appId);
  if (!app.certified) return state;
  if (contract.apps.at(-1)?.id !== appId) fail("Only the latest application can be reopened.");
  return put(state, { ...contract, apps: contract.apps.map(a => a.id === appId ? { ...a, certified: null } : a) });
}

/** Work completed on a line in the applications before `number` (G703 column D). */
function previousCompleted(contract: ContractPayments, number: number, lineId: string): number {
  return cents(contract.apps.filter(a => a.number < number).reduce((n, a) => n + (a.lines.find(p => p.lineId === lineId)?.thisPeriod ?? 0), 0));
}

/** The continuation sheet (AIA G703) of an application: a row a line, and the grand total; as certified, once it is. */
export function g703(contract: ContractPayments, appId: string): { rows: G703Row[]; total: G703Row } {
  const app = appOf(contract, appId);
  if (app.certified) return { rows: app.certified.rows, total: app.certified.total };
  const rate = contract.retainagePercent / 100;
  const rows = contract.sov.map((l): G703Row => {
    const p = app.lines.find(x => x.lineId === l.id) ?? { thisPeriod: 0, stored: 0 };
    const fromPrevious = previousCompleted(contract, app.number, l.id), completedStored = cents(fromPrevious + p.thisPeriod + p.stored);
    return {
      lineId: l.id, item: l.item, description: l.description, scheduled: l.scheduled, fromPrevious, thisPeriod: p.thisPeriod, stored: p.stored, completedStored,
      percent: percentOf(completedStored, l.scheduled), balance: cents(l.scheduled - completedStored), retainage: cents(completedStored * rate),
    };
  });
  const sum = (k: "scheduled" | "fromPrevious" | "thisPeriod" | "stored" | "completedStored" | "balance" | "retainage") => cents(rows.reduce((n, r) => n + r[k], 0));
  const scheduled = sum("scheduled"), completedStored = sum("completedStored");
  return {
    rows,
    total: { lineId: "", item: "", description: "Grand total", scheduled, fromPrevious: sum("fromPrevious"), thisPeriod: sum("thisPeriod"), stored: sum("stored"), completedStored, percent: percentOf(completedStored, scheduled), balance: sum("balance"), retainage: sum("retainage") },
  };
}

/** The application summary (AIA G702), lines 1 to 9; as certified, once it is. */
export function g702(contract: ContractPayments, appId: string): G702 {
  const app = appOf(contract, appId);
  if (app.certified) return app.certified.summary;
  const { total } = g703(contract, appId);
  const previous = contract.apps.filter(a => a.number < app.number).at(-1);
  const changeOrders = cents(contract.sov.filter(l => l.changeOrder).reduce((n, l) => n + l.scheduled, 0));
  const sumToDate = cents(contract.contractSum + changeOrders), earnedLessRetainage = cents(total.completedStored - total.retainage);
  const previousCertificates = previous ? g702(contract, previous.id).earnedLessRetainage : 0;
  return {
    originalSum: contract.contractSum, changeOrders, sumToDate, completedStored: total.completedStored, retainage: total.retainage, earnedLessRetainage,
    previousCertificates, currentDue: cents(earnedLessRetainage - previousCertificates), balanceToFinish: cents(sumToDate - earnedLessRetainage),
  };
}

/** The application as workbook tabs (lib/scope-export scopeWorkbook): the G702 summary and the G703 continuation sheet. */
export function payAppSheets(contract: ContractPayments, appId: string, projectName: string): { name: string; rows: (string | number)[][]; widths: number[] }[] {
  const app = appOf(contract, appId);
  const s = g702(contract, appId), { rows, total } = g703(contract, appId);
  return [
    {
      name: "G702 Application", widths: [56, 18], rows: [
        ["APPLICATION AND CERTIFICATE FOR PAYMENT (AIA G702 format)"], [`Project: ${projectName}`], [`Subcontractor: ${contract.company}`], [`Trade: ${contract.trade}`],
        [`Application no. ${app.number}, period to ${app.periodTo}`], [app.certified ? `Certified by ${app.certified.by}, ${app.certified.at.slice(0, 10)}` : "Not certified"], [],
        ["1. Original contract sum", s.originalSum], ["2. Net change by change orders", s.changeOrders], ["3. Contract sum to date (1 + 2)", s.sumToDate],
        ["4. Total completed and stored to date (G703 column G)", s.completedStored], [`5. Retainage (${contract.retainagePercent}%)`, s.retainage],
        ["6. Total earned less retainage (4 - 5)", s.earnedLessRetainage], ["7. Less previous certificates for payment", s.previousCertificates],
        ["8. Current payment due (6 - 7)", s.currentDue], ["9. Balance to finish, including retainage (3 - 6)", s.balanceToFinish],
      ],
    },
    {
      name: "G703 Continuation", widths: [8, 44, 16, 18, 16, 16, 20, 10, 18, 14], rows: [
        ["A Item", "B Description of work", "C Scheduled value", "D From previous application", "E This period", "F Materials stored", "G Completed and stored to date", "% (G / C)", "H Balance to finish (C - G)", "I Retainage"],
        ...[...rows, total].map(r => [r.item, r.description, r.scheduled, r.fromPrevious, r.thisPeriod, r.stored, r.completedStored, r.percent, r.balance, r.retainage]),
      ],
    },
  ];
}

export const payAppFileName = (projectName: string, contract: Pick<ContractPayments, "trade">, app: Pick<PayApp, "number">) =>
  `${projectName} ${contract.trade} pay application ${app.number}.xlsx`.replace(/[\\/:*?"<>|]+/g, "-");

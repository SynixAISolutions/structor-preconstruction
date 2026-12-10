// Pay applications for the awarded subcontracts (roadmap: "Schedules of values and AIA G702 and G703 pay applications
// from the awarded contracts"). Each awarded trade gets a schedule of values, one line for the contract sum to start, broken
// down by the project manager or as the subcontractor sends it, always adding up to the contract sum. Each month's pay
// application records, line by line, the work completed this period and the materials stored; Structor works out the
// G703 continuation sheet (columns C to I) and the G702 application summary (lines 1 to 9) with the retainage, and they
// export to Excel. A certified application is locked. Pure; the Contracts screen keeps the records in the project's
// "pay-apps" draft, which a project manager or a division leader changes (lib/roles).

export type SovLine = { id: string; item: string; description: string; scheduled: number };
/** One line's progress in one application: work completed this period, and materials presently stored at its end (USD). */
export type PayLine = { lineId: string; thisPeriod: number; stored: number };
export type PayApp = { id: string; number: number; periodTo: string; lines: PayLine[]; changeOrders: number; certified: { by: string; at: string } | null; createdAt: string; createdBy: string };
export type ContractPayments = { awardId: string; packageId: string; trade: string; company: string; contractSum: number; retainagePercent: number; sov: SovLine[]; apps: PayApp[] };
export type PayAppState = { contracts: ContractPayments[] };
export const EMPTY_PAY_APPS: PayAppState = { contracts: [] };

export class PayAppError extends Error {}
const fail = (message: string): never => { throw new PayAppError(message); };
const cents = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const newId = () => crypto.randomUUID();
const at = () => new Date().toISOString();

export const contractOf = (state: PayAppState, awardId: string): ContractPayments | undefined => state.contracts.find(c => c.awardId === awardId);
const find = (state: PayAppState, awardId: string) => contractOf(state, awardId) ?? fail("Start this subcontract's pay applications first.");
const put = (state: PayAppState, contract: ContractPayments): PayAppState => ({ contracts: state.contracts.some(c => c.awardId === contract.awardId) ? state.contracts.map(c => c.awardId === contract.awardId ? contract : c) : [...state.contracts, contract] });

/** A subcontract's pay applications, its schedule of values one line for the contract sum, 10% retainage. */
export function startContract(state: PayAppState, award: { id: string; packageId: string; amount: number; trade: string; company: string }): PayAppState {
  if (contractOf(state, award.id)) return state;
  if (!(award.amount > 0)) fail("The award has no contract amount yet.");
  return put(state, { awardId: award.id, packageId: award.packageId, trade: award.trade, company: award.company, contractSum: cents(award.amount), retainagePercent: 10,
    sov: [{ id: newId(), item: "1", description: `${award.trade} subcontract work`, scheduled: cents(award.amount) }], apps: [] });
}

/** The schedule of values, which must add up to the contract sum; lines with progress keep their ids. */
export function setSov(state: PayAppState, awardId: string, lines: { id?: string; item: string; description: string; scheduled: number }[]): PayAppState {
  const contract = find(state, awardId);
  if (!lines.length) fail("Keep at least one line.");
  const clean = lines.map((l, i) => {
    const description = l.description.replace(/\s+/g, " ").trim() || fail(`Describe line ${i + 1}.`);
    const scheduled = Number(l.scheduled);
    if (!Number.isFinite(scheduled) || scheduled < 0) fail(`Line ${i + 1} needs a scheduled value of zero or more.`);
    return { id: l.id && contract.sov.some(s => s.id === l.id) ? l.id : newId(), item: l.item.trim() || String(i + 1), description, scheduled: cents(scheduled) };
  });
  const total = cents(clean.reduce((n, l) => n + l.scheduled, 0));
  if (Math.abs(total - contract.contractSum) > 0.005) fail(`The schedule of values must add up to the contract sum, ${money(contract.contractSum)}; it adds up to ${money(total)}.`);
  const kept = new Set(clean.map(l => l.id));
  const billed = contract.apps.some(a => a.lines.some(p => !kept.has(p.lineId) && (p.thisPeriod || p.stored)));
  if (billed) fail("A line already billed on a pay application can't be removed.");
  return put(state, { ...contract, sov: clean, apps: contract.apps.map(a => a.certified ? a : { ...a, lines: clean.map(l => a.lines.find(p => p.lineId === l.id) ?? { lineId: l.id, thisPeriod: 0, stored: 0 }) }) });
}

export function setRetainage(state: PayAppState, awardId: string, percent: number): PayAppState {
  const contract = find(state, awardId);
  if (!Number.isFinite(percent) || percent < 0 || percent > 20) fail("Retainage is a percentage from 0 to 20.");
  if (contract.apps.some(a => a.certified)) fail("Retainage can't change once an application is certified.");
  return put(state, { ...contract, retainagePercent: Math.round(percent * 100) / 100 });
}

/** The next month's application, for the period ending `periodTo` (yyyy-mm-dd); one at a time until it's certified. */
export function addPayApp(state: PayAppState, awardId: string, periodTo: string, by: string, when = at()): PayAppState {
  const contract = find(state, awardId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(periodTo)) fail("Enter the period's end date.");
  const last = contract.apps.at(-1);
  if (last && !last.certified) fail(`Certify application ${last.number} first.`);
  if (last && periodTo <= last.periodTo) fail(`The period ends after the last application's, ${last.periodTo}.`);
  const app: PayApp = { id: newId(), number: (last?.number ?? 0) + 1, periodTo, changeOrders: last?.changeOrders ?? 0, certified: null, createdAt: when, createdBy: by,
    lines: contract.sov.map(l => ({ lineId: l.id, thisPeriod: 0, stored: last?.lines.find(p => p.lineId === l.id)?.stored ?? 0 })) };
  return put(state, { ...contract, apps: [...contract.apps, app] });
}

/** A line's work this period and materials stored, or the net change by change orders to date; never past the line's value. */
export function setProgress(state: PayAppState, awardId: string, appId: string, change: { lineId: string; thisPeriod?: number; stored?: number } | { changeOrders: number }): PayAppState {
  const contract = find(state, awardId);
  const app = contract.apps.find(a => a.id === appId) ?? fail("That application is gone.");
  if (app.certified) fail(`Application ${app.number} is certified and can't change.`);
  if ("changeOrders" in change) {
    if (!Number.isFinite(change.changeOrders)) fail("Enter the net change by change orders.");
    return put(state, { ...contract, apps: contract.apps.map(a => a.id === appId ? { ...a, changeOrders: cents(change.changeOrders) } : a) });
  }
  const sov = contract.sov.find(l => l.id === change.lineId) ?? fail("That line is gone.");
  const current = app.lines.find(p => p.lineId === sov.id) ?? { lineId: sov.id, thisPeriod: 0, stored: 0 };
  const next = { ...current, ...(change.thisPeriod !== undefined ? { thisPeriod: cents(change.thisPeriod) } : {}), ...(change.stored !== undefined ? { stored: cents(change.stored) } : {}) };
  if (!Number.isFinite(next.thisPeriod) || !Number.isFinite(next.stored) || next.stored < 0) fail("Enter amounts in dollars.");
  const before = previousCompleted(contract, app.number, sov.id);
  if (before + next.thisPeriod < -0.005) fail("Work completed can't go below zero.");
  if (before + next.thisPeriod + next.stored > sov.scheduled + 0.005) fail(`Line ${sov.item} would pass its scheduled value, ${money(sov.scheduled)}.`);
  return put(state, { ...contract, apps: contract.apps.map(a => a.id === appId ? { ...a, lines: [...a.lines.filter(p => p.lineId !== sov.id), next] } : a) });
}

export function certify(state: PayAppState, awardId: string, appId: string, by: string, when = at()): PayAppState {
  const contract = find(state, awardId);
  const app = contract.apps.find(a => a.id === appId) ?? fail("That application is gone.");
  if (app.certified) return state;
  return put(state, { ...contract, apps: contract.apps.map(a => a.id === appId ? { ...a, certified: { by: by.trim() || fail("Say who certifies it."), at: when } } : a) });
}

/** Work completed on a line in the applications before `number` (G703 column D). */
function previousCompleted(contract: ContractPayments, number: number, lineId: string): number {
  return cents(contract.apps.filter(a => a.number < number).reduce((n, a) => n + (a.lines.find(p => p.lineId === lineId)?.thisPeriod ?? 0), 0));
}

export type G703Row = { item: string; description: string; scheduled: number; fromPrevious: number; thisPeriod: number; stored: number; completedStored: number; percent: number; balance: number; retainage: number };

/** The continuation sheet (AIA G703) of application `appId`: columns A to I, a row a line, and the grand total. */
export function g703(contract: ContractPayments, appId: string): { rows: G703Row[]; total: G703Row } {
  const app = contract.apps.find(a => a.id === appId) ?? fail("That application is gone.");
  const rate = contract.retainagePercent / 100;
  const rows = contract.sov.map((l): G703Row => {
    const p = app.lines.find(x => x.lineId === l.id) ?? { thisPeriod: 0, stored: 0 };
    const fromPrevious = previousCompleted(contract, app.number, l.id), completedStored = cents(fromPrevious + p.thisPeriod + p.stored);
    return { item: l.item, description: l.description, scheduled: l.scheduled, fromPrevious, thisPeriod: p.thisPeriod, stored: p.stored, completedStored,
      percent: l.scheduled ? Math.round((completedStored / l.scheduled) * 10000) / 100 : 0, balance: cents(l.scheduled - completedStored), retainage: cents(completedStored * rate) };
  });
  const sum = (k: keyof G703Row) => cents(rows.reduce((n, r) => n + (r[k] as number), 0));
  const scheduled = sum("scheduled"), completedStored = sum("completedStored");
  return { rows, total: { item: "", description: "Grand total", scheduled, fromPrevious: sum("fromPrevious"), thisPeriod: sum("thisPeriod"), stored: sum("stored"), completedStored,
    percent: scheduled ? Math.round((completedStored / scheduled) * 10000) / 100 : 0, balance: sum("balance"), retainage: sum("retainage") } };
}

export type G702 = { originalSum: number; changeOrders: number; sumToDate: number; completedStored: number; retainage: number; earnedLessRetainage: number; previousCertificates: number; currentDue: number; balanceToFinish: number };

/** The application summary (AIA G702), lines 1 to 9. */
export function g702(contract: ContractPayments, appId: string): G702 {
  const app = contract.apps.find(a => a.id === appId) ?? fail("That application is gone.");
  const { total } = g703(contract, appId);
  const earned = (id: string) => { const t = g703(contract, id).total; return cents(t.completedStored - t.retainage); };
  const previous = contract.apps.filter(a => a.number < app.number).at(-1);
  const sumToDate = cents(contract.contractSum + app.changeOrders), earnedLessRetainage = cents(total.completedStored - total.retainage);
  const previousCertificates = previous ? earned(previous.id) : 0;
  return { originalSum: contract.contractSum, changeOrders: app.changeOrders, sumToDate, completedStored: total.completedStored, retainage: total.retainage, earnedLessRetainage,
    previousCertificates, currentDue: cents(earnedLessRetainage - previousCertificates), balanceToFinish: cents(sumToDate - earnedLessRetainage) };
}

/** The application as workbook tabs (lib/scope-export scopeWorkbook): the G702 summary and the G703 continuation sheet. */
export function payAppSheets(contract: ContractPayments, appId: string, projectName: string): { name: string; rows: (string | number)[][]; widths: number[] }[] {
  const app = contract.apps.find(a => a.id === appId) ?? fail("That application is gone.");
  const s = g702(contract, appId), { rows, total } = g703(contract, appId);
  return [
    { name: "G702 Application", widths: [52, 18], rows: [
      ["APPLICATION AND CERTIFICATE FOR PAYMENT (AIA G702 format)"], [`Project: ${projectName}`], [`Subcontractor: ${contract.company}`], [`Trade: ${contract.trade}`],
      [`Application no. ${app.number} · Period to ${app.periodTo}`], [app.certified ? `Certified by ${app.certified.by}, ${app.certified.at.slice(0, 10)}` : "Not certified"], [],
      ["1. Original contract sum", s.originalSum], ["2. Net change by change orders", s.changeOrders], ["3. Contract sum to date (1 + 2)", s.sumToDate],
      ["4. Total completed and stored to date (G703 column G)", s.completedStored], [`5. Retainage (${contract.retainagePercent}%)`, s.retainage],
      ["6. Total earned less retainage (4 - 5)", s.earnedLessRetainage], ["7. Less previous certificates for payment", s.previousCertificates],
      ["8. Current payment due (6 - 7)", s.currentDue], ["9. Balance to finish, including retainage (3 - 6)", s.balanceToFinish],
    ] },
    { name: "G703 Continuation", widths: [8, 44, 16, 16, 16, 16, 18, 10, 16, 14], rows: [
      ["A Item", "B Description of work", "C Scheduled value", "D From previous application", "E This period", "F Materials stored", "G Completed and stored to date", "% (G / C)", "H Balance to finish (C - G)", "I Retainage"],
      ...[...rows, total].map(r => [r.item, r.description, r.scheduled, r.fromPrevious, r.thisPeriod, r.stored, r.completedStored, r.percent, r.balance, r.retainage]),
    ] },
  ];
}

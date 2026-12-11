"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileCheck2, Plus, Receipt, Trash2, Undo2 } from "lucide-react";
import {
  EMPTY_PAY_APPS, PayAppError, addChangeOrder, addPayApp, certify, contractOf, g702, g703, money, payAppFileName, payAppSheets,
  removePayApp, reopenPayApp, setContractSum, setProgress, setRetainage, setSov, sovProblem, startContract,
  type ContractPayments, type PayAppState, type SovLine,
} from "../../lib/pay-apps";
import { scopeWorkbook } from "../../lib/scope-export";
import { useLocalDraft } from "../../lib/use-local-draft";
import { CURRENT_USER as actor } from "../../lib/current-user";
import { Badge, Button, Empty, Panel, Stats } from "./shared";
import "./pay-apps.css";

/** The open project's pay applications (lib/pay-apps). `run` applies one change and returns null, or the message to show. */
function usePayApps() {
  const [state, setState] = useLocalDraft<PayAppState>("pay-apps", EMPTY_PAY_APPS);
  const latest = useRef(state);
  latest.current = state;
  const run = useCallback((action: (current: PayAppState) => PayAppState): string | null => {
    try {
      const next = action(latest.current);
      if (next !== latest.current) { latest.current = next; setState(next); }
      return null;
    } catch (error) {
      if (error instanceof PayAppError) return error.message;
      throw error;
    }
  }, [setState]);
  return { state, run };
}

/** Dollars typed as "$12,500.50", "12500.5" or "-2,000"; NaN when it isn't a number. */
const parseMoney = (text: string) => { const clean = text.replace(/[$,\s]/g, ""); return clean ? Number(clean) : 0; };

/** A dollar field that commits on Enter or leaving it, so a half-typed amount is never checked; a refused amount goes back. */
function MoneyField({ value, onCommit, disabled, label }: { value: number; onCommit: (value: number) => boolean; disabled?: boolean; label: string }) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => { setText(value ? String(value) : ""); }, [value]);
  const commit = () => { const next = parseMoney(text); if (next !== value && !onCommit(next)) setText(value ? String(value) : ""); };
  return <input className="pay-money" aria-label={label} inputMode="decimal" value={text} disabled={disabled} placeholder="0"
    onChange={event => setText(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }}/>;
}

/** A schedule-of-values line as it is being edited: the amount as typed. */
type EditLine = Omit<SovLine, "id" | "scheduled"> & { id?: string; scheduled: string };

type AwardFacts = { id: string; packageId: string; amount: number; snapshot: { packageName: string; company: { name: string } } };

/**
 * Pay applications, on an awarded trade (roadmap: schedules of values and AIA G702 and G703 pay applications): the
 * schedule of values, its change orders, and each month's application with the G703 continuation sheet and the G702
 * summary, certified by a project manager and downloaded as Excel.
 */
export function PayApplications({ award, projectName, executed, notify }: { award: AwardFacts; projectName: string; executed: boolean; notify: (message: string) => void }) {
  const { state, run } = usePayApps();
  const contract = contractOf(state, award.id);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditLine[] | null>(null);
  const [change, setChange] = useState<{ description: string; amount: string } | null>(null);
  const [periodTo, setPeriodTo] = useState(() => new Date().toISOString().slice(0, 10));
  const say = (message: string | null, done?: string) => { if (message) notify(message); else if (done) notify(done); };

  if (!contract) {
    return <Panel title="Pay applications" subtitle="The schedule of values, and each month's AIA G702 and G703 application from the subcontractor.">
      <Empty title="No pay applications yet"
        description={`Start with a schedule of values of one line for the subcontract amount, ${money(award.amount)}, then break it down as ${award.snapshot.company.name} sends it.${executed ? "" : " The subcontract isn't executed yet: you can still set up the schedule."}`}
        action={<Button variant="primary" onClick={() => say(run(s => startContract(s, { id: award.id, packageId: award.packageId, amount: award.amount, trade: award.snapshot.packageName, company: award.snapshot.company.name })), "Pay applications started: break the schedule of values down next.")}><Plus size={15}/>Start pay applications</Button>}/>
    </Panel>;
  }

  const apps = contract.apps;
  const open = apps.find(a => a.id === openId) ?? apps.at(-1) ?? null;
  const last = apps.at(-1);
  const anyCertified = apps.some(a => a.certified);
  const problem = sovProblem(contract);
  const latest = last ? g702(contract, last.id) : null;
  const certifiedTotal = [...apps].reverse().find(a => a.certified);
  const paid = certifiedTotal ? g702(contract, certifiedTotal.id).earnedLessRetainage : 0;
  const billedByLine = last ? new Map(g703(contract, last.id).rows.map(r => [r.lineId, r])) : new Map();
  const amountChanged = !anyCertified && Math.abs(award.amount - contract.contractSum) > 0.005;

  function saveSchedule() {
    if (!editing) return;
    const message = run(s => setSov(s, contract!.awardId, editing.map(l => ({ ...l, scheduled: parseMoney(l.scheduled) }))));
    if (message) { notify(message); return; }
    setEditing(null);
    notify("Schedule of values saved.");
  }
  function saveChange() {
    if (!change) return;
    const message = run(s => addChangeOrder(s, contract!.awardId, { description: change.description, amount: parseMoney(change.amount) }));
    if (message) { notify(message); return; }
    setChange(null);
    notify("Change order added to the schedule of values.");
  }
  async function download(appId: string) {
    const app = apps.find(a => a.id === appId);
    if (!app) return;
    const XLSX = await import("xlsx");
    XLSX.writeFile(scopeWorkbook(payAppSheets(contract!, appId, projectName), XLSX), payAppFileName(projectName, contract!, app));
    notify(`Application ${app.number} downloaded: the G702 summary and the G703 continuation sheet.`);
  }

  const editTotal = editing ? editing.filter(l => !l.changeOrder).reduce((n, l) => n + (parseMoney(l.scheduled) || 0), 0) : 0;

  return <div className="pay-apps">
    <Stats items={[
      { label: "Original contract sum", value: money(contract.contractSum) },
      { label: "Change orders", value: money(latest?.changeOrders ?? contract.sov.filter(l => l.changeOrder).reduce((n, l) => n + l.scheduled, 0)) },
      { label: "Completed and stored", value: latest ? money(latest.completedStored) : money(0), detail: last ? `Application ${last.number}` : "No application yet" },
      { label: "Certified, less retainage", value: money(paid), detail: `${contract.retainagePercent}% retainage` },
    ]}/>

    {amountChanged && <div className="pay-notice"><span>The subcontract amount is now {money(award.amount)}; these pay applications started from {money(contract.contractSum)}.</span>
      <Button onClick={() => say(run(s => setContractSum(s, contract.awardId, award.amount)), `Contract sum now ${money(award.amount)}.`)}>Use {money(award.amount)}</Button></div>}

    <Panel title="Schedule of values" subtitle={`Its original lines add up to the contract sum, ${money(contract.contractSum)}; change orders are lines of their own.`}
      action={editing ? undefined : <div className="pay-actions">
        <label className="pay-retainage">Retainage <input type="number" min={0} max={20} step={0.5} defaultValue={contract.retainagePercent} disabled={anyCertified} key={contract.retainagePercent}
          onBlur={event => { const value = Number(event.target.value); if (value !== contract.retainagePercent) say(run(s => setRetainage(s, contract.awardId, value)), `Retainage ${value}%.`); }}/> %</label>
        <Button onClick={() => setChange({ description: "", amount: "" })}><Plus size={15}/>Add a change order</Button>
        <Button onClick={() => setEditing(contract.sov.map(l => ({ ...l, scheduled: String(l.scheduled) })))}>Edit the schedule</Button>
      </div>}>
      {problem && !editing && <p className="pay-problem">{problem} Edit the schedule so its lines add up.</p>}
      {change && <div className="pay-change">
        <input placeholder="What the change order covers" value={change.description} onChange={event => setChange({ ...change, description: event.target.value })}/>
        <input className="pay-money" placeholder="Amount (a deduct is negative)" inputMode="decimal" value={change.amount} onChange={event => setChange({ ...change, amount: event.target.value })}/>
        <Button variant="primary" onClick={saveChange}>Add</Button><Button onClick={() => setChange(null)}>Cancel</Button>
      </div>}
      {editing ? <div className="pay-edit">
        <div className="ui-table-wrap"><table className="ui-table pay-table"><thead><tr><th>Item</th><th>Description of work</th><th>Scheduled value</th><th/></tr></thead><tbody>
          {editing.map((line, index) => <tr key={line.id ?? `new-${index}`} className={line.changeOrder ? "pay-co" : undefined}>
            <td><input className="pay-item" value={line.item} onChange={event => setEditing(editing.map((l, i) => i === index ? { ...l, item: event.target.value } : l))}/></td>
            <td><input className="pay-description" value={line.description} onChange={event => setEditing(editing.map((l, i) => i === index ? { ...l, description: event.target.value } : l))}/></td>
            <td><input className="pay-money" aria-label={`Line ${line.item} scheduled value`} inputMode="decimal" value={line.scheduled} onChange={event => setEditing(editing.map((l, i) => i === index ? { ...l, scheduled: event.target.value } : l))}/></td>
            <td><button className="pay-remove" aria-label={`Remove line ${line.item}`} onClick={() => setEditing(editing.filter((_, i) => i !== index))}><Trash2 size={14}/></button></td>
          </tr>)}
        </tbody></table></div>
        <div className="pay-edit-foot">
          <Button onClick={() => setEditing([...editing, { item: String(editing.filter(l => !l.changeOrder).length + 1), description: "", scheduled: "" }])}><Plus size={15}/>Add a line</Button>
          <span className={Math.abs(editTotal - contract.contractSum) > 0.005 ? "pay-off" : "pay-on"}>Original lines: {money(editTotal)} of {money(contract.contractSum)}</span>
          <Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" onClick={saveSchedule}>Save the schedule</Button>
        </div>
      </div>
      : <div className="ui-table-wrap"><table className="ui-table pay-table"><thead><tr><th>Item</th><th>Description of work</th><th>Scheduled value</th><th>Completed and stored</th><th>%</th></tr></thead><tbody>
        {contract.sov.map(line => { const billed = billedByLine.get(line.id); return <tr key={line.id} className={line.changeOrder ? "pay-co" : undefined}>
          <td>{line.item}</td><td>{line.description}{line.changeOrder && <Badge tone="amber">Change order</Badge>}</td><td>{money(line.scheduled)}</td>
          <td>{billed ? money(billed.completedStored) : "—"}</td><td>{billed ? `${billed.percent}%` : "—"}</td>
        </tr>; })}
      </tbody></table></div>}
    </Panel>

    <Panel title="Applications" subtitle="One a month: the work completed this period and the materials stored, line by line. Certifying one freezes its figures."
      action={<div className="pay-actions">
        <label className="pay-period">Period to <input type="date" value={periodTo} onChange={event => setPeriodTo(event.target.value)}/></label>
        <Button variant="primary" disabled={Boolean(last && !last.certified)} onClick={() => { const message = run(s => addPayApp(s, contract.awardId, periodTo, actor)); if (message) notify(message); else { setOpenId(null); notify(`Application ${(last?.number ?? 0) + 1} started.`); } }}><Plus size={15}/>New application</Button>
      </div>}>
      {!apps.length ? <Empty title="No applications yet" description="Start one for the period the subcontractor bills, then enter each line's work this period and materials stored."/> : <>
        <div className="pay-app-list" role="tablist">{apps.map(app => <button key={app.id} role="tab" aria-selected={open?.id === app.id} className={open?.id === app.id ? "active" : ""} onClick={() => setOpenId(app.id)}>
          <Receipt size={14}/>No. {app.number}<small>to {app.periodTo}</small>{app.certified ? <Badge tone="green">Certified</Badge> : <Badge tone="amber">Open</Badge>}
        </button>)}</div>
        {open && <PayAppDetail contract={contract} appId={open.id} isLast={last?.id === open.id} run={run} notify={notify} onDownload={() => void download(open.id)}/>}
      </>}
    </Panel>
  </div>;
}

function PayAppDetail({ contract, appId, isLast, run, notify, onDownload }: { contract: ContractPayments; appId: string; isLast: boolean; run: (action: (s: PayAppState) => PayAppState) => string | null; notify: (m: string) => void; onDownload: () => void }) {
  const app = contract.apps.find(a => a.id === appId)!;
  const { rows, total } = g703(contract, appId);
  const s = g702(contract, appId);
  const locked = Boolean(app.certified);
  const progress = (lineId: string, change: { thisPeriod?: number; stored?: number }) => { const message = run(st => setProgress(st, contract.awardId, appId, { lineId, ...change })); if (message) notify(message); return !message; };
  return <div className="pay-detail">
    <div className="pay-detail-head">
      <div><strong>Application {app.number}</strong><span>Period to {app.periodTo}{app.certified ? ` · certified by ${app.certified.by}, ${app.certified.at.slice(0, 10)}` : ` · started by ${app.createdBy}`}</span></div>
      <div className="pay-actions">
        <Button onClick={onDownload}><Download size={15}/>Download Excel</Button>
        {!locked && isLast && <Button onClick={() => { const m = run(st => removePayApp(st, contract.awardId, appId)); notify(m ?? `Application ${app.number} removed.`); }}><Trash2 size={15}/>Remove</Button>}
        {locked && isLast && <Button onClick={() => { const m = run(st => reopenPayApp(st, contract.awardId, appId)); notify(m ?? `Application ${app.number} reopened to correct it.`); }}><Undo2 size={15}/>Reopen</Button>}
        {!locked && <Button variant="primary" onClick={() => { const m = run(st => certify(st, contract.awardId, appId, actor)); notify(m ?? `Application ${app.number} certified: ${money(s.currentDue)} due.`); }}><FileCheck2 size={15}/>Certify {money(s.currentDue)}</Button>}
      </div>
    </div>
    <div className="pay-detail-body">
      <div className="ui-table-wrap"><table className="ui-table pay-table pay-g703"><thead><tr>
        <th>A<br/>Item</th><th>B<br/>Description of work</th><th>C<br/>Scheduled value</th><th>D<br/>From previous applications</th><th>E<br/>This period</th><th>F<br/>Materials stored</th><th>G<br/>Completed and stored</th><th>%<br/>G ÷ C</th><th>H<br/>Balance to finish</th><th>I<br/>Retainage</th>
      </tr></thead><tbody>
        {rows.map(r => <tr key={r.lineId}>
          <td>{r.item}</td><td>{r.description}</td><td>{money(r.scheduled)}</td><td>{money(r.fromPrevious)}</td>
          <td>{locked ? money(r.thisPeriod) : <MoneyField label={`Line ${r.item} work this period`} value={r.thisPeriod} onCommit={value => progress(r.lineId, { thisPeriod: value })}/>}</td>
          <td>{locked ? money(r.stored) : <MoneyField label={`Line ${r.item} materials stored`} value={r.stored} onCommit={value => progress(r.lineId, { stored: value })}/>}</td>
          <td>{money(r.completedStored)}</td><td>{r.percent}%</td><td>{money(r.balance)}</td><td>{money(r.retainage)}</td>
        </tr>)}
        <tr className="pay-total"><td/><td>Grand total</td><td>{money(total.scheduled)}</td><td>{money(total.fromPrevious)}</td><td>{money(total.thisPeriod)}</td><td>{money(total.stored)}</td><td>{money(total.completedStored)}</td><td>{total.percent}%</td><td>{money(total.balance)}</td><td>{money(total.retainage)}</td></tr>
      </tbody></table></div>
      <dl className="pay-g702" aria-label="Application summary, AIA G702">
        <div><dt>1. Original contract sum</dt><dd>{money(s.originalSum)}</dd></div>
        <div><dt>2. Net change by change orders</dt><dd>{money(s.changeOrders)}</dd></div>
        <div><dt>3. Contract sum to date</dt><dd>{money(s.sumToDate)}</dd></div>
        <div><dt>4. Completed and stored to date</dt><dd>{money(s.completedStored)}</dd></div>
        <div><dt>5. Retainage ({contract.retainagePercent}%)</dt><dd>{money(s.retainage)}</dd></div>
        <div><dt>6. Earned less retainage</dt><dd>{money(s.earnedLessRetainage)}</dd></div>
        <div><dt>7. Less previous certificates</dt><dd>{money(s.previousCertificates)}</dd></div>
        <div className="pay-due"><dt>8. Current payment due</dt><dd>{money(s.currentDue)}</dd></div>
        <div><dt>9. Balance to finish, with retainage</dt><dd>{money(s.balanceToFinish)}</dd></div>
      </dl>
    </div>
  </div>;
}

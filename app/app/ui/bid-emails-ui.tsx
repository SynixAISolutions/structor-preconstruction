"use client";

import { useEffect, useMemo, useState } from "react";
import { Bell, Check, Mail, Send } from "lucide-react";
import type { Award } from "../../lib/award";
import { agreementEmail, awardEmail, mailto, regretEmail, reminderEmail, sendable, stillToBid, type BidEmail, type BidEmailFacts } from "../../lib/bid-emails";
import { requestPortalLink } from "../../lib/bid-portal-client";
import type { Bidder } from "../../lib/data/commercial";
import { sendBidEmail, useEmailSetup } from "../../lib/email-client";
import { logOutreach, type Procurement, type TradePackage } from "../../lib/procurement";
import { Button, Modal } from "./shared";
import "./bid-emails-ui.css";

// Emails to subcontractors from the screens (lib/bid-emails; roadmap "Email that sends itself"): reminders to the
// companies still to bid, and once a trade is awarded, the award notice and the notice to the others. Structor sends them
// when the workspace has an email service; otherwise each opens in the estimator's own email program, filled in. Either
// way nothing goes out until a person presses Send, and each is logged on the company's outreach history.

type Run = (action: (current: Procurement) => Procurement) => unknown;
type Notify = (message: string) => void;
type Row = { invitationId: string; bidderId: string; company: string; contact: string; email: string; needsLink: boolean; make: (link: string) => BidEmail };
type Common = { projectId: string; projectName: string; pkg: TradePackage; directory: Bidder[]; run: Run; notify: Notify; by: string };

const KIND_LABEL: Record<BidEmail["kind"], string> = { invitation: "Invitation", reminder: "Reminder", award: "Award notice", regret: "Not selected", agreement: "Subcontract" };
const facts = (c: Common, bidder: Bidder | undefined, bidderId: string): Omit<BidEmailFacts, "link"> => ({
  projectName: c.projectName, trade: c.pkg.name, company: bidder?.company ?? bidderId, contact: bidder?.name ?? "", to: bidder?.email ?? "", from: c.by, due: c.pkg.due,
});

/** The emails of one kind of notice, a row a company: ticked to send, or written in one's own email program. */
function EmailWindow({ title, subtitle, rows, common, onClose }: { title: string; subtitle: string; rows: Row[]; common: Common; onClose: () => void }) {
  const { projectId, projectName, pkg, run, notify, by } = common;
  const setup = useEmailSetup();
  const [links, setLinks] = useState<Record<string, string>>({});
  const [linkErrors, setLinkErrors] = useState<Record<string, string>>({});
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  // Each company's private bid page, for the emails that point to it (lib/portal-links: made once, reused).
  useEffect(() => {
    let live = true;
    for (const r of rows.filter(r => r.needsLink)) void requestPortalLink({ projectId, invitationId: r.invitationId, projectName, company: r.company, contact: r.contact, email: r.email, by })
      .then(link => { if (live) setLinks(current => ({ ...current, [r.invitationId]: link })); })
      .catch(error => { if (live) setLinkErrors(current => ({ ...current, [r.invitationId]: error instanceof Error ? error.message : "The private link couldn't be made." })); });
    return () => { live = false; };
  }, [rows, projectId, projectName, by]);
  const ready = (r: Row) => !r.needsLink || !!links[r.invitationId];
  const emailOf = (r: Row) => r.make(links[r.invitationId] ?? "");
  const log = (r: Row, email: BidEmail, how: string) => run(s => logOutreach(s, { packageId: pkg.id, bidderId: r.bidderId, kind: "email", text: `${KIND_LABEL[email.kind]} ${how}: ${email.subject}` }, by));
  const ticked = rows.filter(r => sendable(r.email) && !off.has(r.invitationId) && !sent.has(r.invitationId));
  async function sendTicked() {
    setBusy(true); setErrors([]);
    const failed: string[] = [];
    for (const r of ticked) {
      if (!ready(r)) { failed.push(`${r.company}: its bid page link isn't ready yet. Try again in a moment.`); continue; }
      const email = emailOf(r);
      try { await sendBidEmail(email); log(r, email, "sent"); setSent(current => new Set([...current, r.invitationId])); }
      catch (error) { failed.push(`${r.company}: ${error instanceof Error ? error.message : "not sent"}`); }
    }
    setErrors(failed); setBusy(false);
    const done = ticked.length - failed.length;
    if (done) notify(`${done} email${done === 1 ? "" : "s"} sent and logged on ${done === 1 ? "the company's" : "each company's"} outreach.`);
  }
  const sample = rows.find(r => sendable(r.email));
  return <Modal title={title} subtitle={subtitle} onClose={() => { if (!busy) onClose(); }}>
    <div className="bid-emails">
      <p className="bid-emails-how">{setup === null ? "Checking whether this workspace sends email…" : setup.configured ? `Structor sends them from ${setup.from}; replies come to ${by}.` : "This workspace doesn't send email itself yet: an administrator adds RESEND_API_KEY and EMAIL_FROM in Vercel. Until then, Write the email opens each one in your own email program, filled in."}</p>
      <ul className="bid-emails-rows">{rows.map(r => {
        const email = emailOf(r), can = sendable(r.email), done = sent.has(r.invitationId);
        return <li key={r.invitationId}>
          {setup?.configured && <input type="checkbox" aria-label={`Send to ${r.company}`} disabled={!can || done || busy} checked={can && !done && !off.has(r.invitationId)} onChange={event => { const on = event.target.checked; setOff(current => { const next = new Set(current); if (on) next.delete(r.invitationId); else next.add(r.invitationId); return next; }); }}/>}
          <span><strong>{r.company}<small>{KIND_LABEL[email.kind]}</small></strong><small>{can ? `${r.contact ? `${r.contact} · ` : ""}${r.email}` : "No email address in the directory"}</small><small className="bid-emails-subject">{email.subject}</small>{linkErrors[r.invitationId] && <small className="bid-emails-link-error">Their private link couldn't be made: {linkErrors[r.invitationId]}</small>}</span>
          {done ? <span className="bid-emails-sent"><Check size={14}/>Sent</span>
            : can && <a className={`ui-btn secondary${ready(r) ? "" : " disabled"}`} aria-disabled={!ready(r)} href={ready(r) ? mailto(email) : undefined} onClick={() => { if (ready(r)) log(r, email, "written in your email program"); }}><Mail size={14}/>Write the email</a>}
        </li>;
      })}</ul>
      {sample && <details className="bid-emails-preview"><summary>Read the email to {sample.company}</summary><pre>{emailOf(sample).text}</pre></details>}
      {errors.length > 0 && <ul className="bid-emails-errors" role="alert">{errors.map(e => <li key={e}>{e}</li>)}</ul>}
      <div className="proc-form-actions">
        <Button onClick={onClose} disabled={busy}>Close</Button>
        {setup?.configured && <Button variant="primary" disabled={busy || !ticked.length} onClick={() => void sendTicked()}><Send size={15}/>{busy ? "Sending…" : `Send ${ticked.length} email${ticked.length === 1 ? "" : "s"}`}</Button>}
      </div>
    </div>
  </Modal>;
}

/** Remind bidders: the trade's invited companies that haven't submitted or declined. */
export function BidReminders(props: Common & { state: Procurement }) {
  const [open, setOpen] = useState(false);
  const { state, pkg, directory } = props;
  const rows = useMemo(() => stillToBid(state, pkg.id).map((i): Row => {
    const bidder = directory.find(b => b.id === i.bidderId), f = facts(props, bidder, i.bidderId);
    return { invitationId: i.id, bidderId: i.bidderId, company: f.company, contact: f.contact, email: f.to, needsLink: true, make: link => reminderEmail({ ...f, link }) };
  }), [state, pkg, directory]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows.length) return null;
  return <>
    <Button onClick={() => setOpen(true)}><Bell size={15}/>Remind bidders ({rows.length})</Button>
    {open && <EmailWindow title="Remind bidders" subtitle={`${pkg.name}: the companies still to bid`} rows={rows} common={props} onClose={() => setOpen(false)}/>}
  </>;
}

/** Tell the bidders: the award notice to the company awarded, and the notice to the others who bid. */
export function AwardNotices(props: Common & { state: Procurement; award: Award }) {
  const [open, setOpen] = useState(false);
  const { state, pkg, directory, award } = props;
  const rows = useMemo(() => state.invitations.filter(i => i.packageId === pkg.id && i.status !== "declined").map((i): Row => {
    const bidder = directory.find(b => b.id === i.bidderId), f = facts(props, bidder, i.bidderId), won = i.id === award.invitationId;
    return { invitationId: i.id, bidderId: i.bidderId, company: f.company, contact: f.contact, email: f.to, needsLink: won, make: link => won ? awardEmail({ ...f, link }) : regretEmail(f) };
  }).sort((a, b) => (b.invitationId === award.invitationId ? 1 : 0) - (a.invitationId === award.invitationId ? 1 : 0)), [state, pkg, directory, award]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows.length) return null;
  return <>
    <Button onClick={() => setOpen(true)}><Mail size={15}/>Tell the bidders</Button>
    {open && <EmailWindow title="Tell the bidders" subtitle={`${pkg.name}: the award notice, and a thank-you to the others`} rows={rows} common={props} onClose={() => setOpen(false)}/>}
  </>;
}

/**
 * Email them, on the subcontract (lib/subcontract-review; Marcel's issue 12, each round of the subcontract with the company):
 * that it is in their court for review, or that the executed copy is in their portal.
 */
export function AgreementEmail(props: Common & { state: Procurement; award: Award; stage: "review" | "executed" }) {
  const [open, setOpen] = useState(false);
  const { state, pkg, directory, award, stage } = props;
  const rows = useMemo(() => state.invitations.filter(i => i.id === award.invitationId).map((i): Row => {
    const bidder = directory.find(b => b.id === i.bidderId), f = facts(props, bidder, i.bidderId);
    return { invitationId: i.id, bidderId: i.bidderId, company: f.company, contact: f.contact, email: f.to, needsLink: true, make: link => agreementEmail({ ...f, link }, stage) };
  }), [state, directory, award, stage]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows.length) return null;
  return <>
    <Button onClick={() => setOpen(true)}><Mail size={15}/>Email them</Button>
    {open && <EmailWindow title={stage === "review" ? "The subcontract is with them" : "The subcontract is executed"} subtitle={`${pkg.name}: ${rows[0].company}`} rows={rows} common={props} onClose={() => setOpen(false)}/>}
  </>;
}

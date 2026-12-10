"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Copy, ExternalLink, Link2Off, Mail, Send, Sparkles } from "lucide-react";
import { addBidMessage, BID_MESSAGES_KEY, markMessagesRead, type BidMessage } from "../../lib/bid-portal";
import { requestPortalLink, revokePortalLink } from "../../lib/bid-portal-client";
import { invitationEmail, mailto, sendable } from "../../lib/bid-emails";
import { sendBidEmail, useEmailSetup } from "../../lib/email-client";
import { bidForm, type Procurement } from "../../lib/procurement";
import { useActiveProject } from "../../lib/project-scope";
import { useLocalDraft } from "../../lib/use-local-draft";
import { Button, Empty, Modal } from "./shared";
import "./bid-portal.css";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The open project's messages with its subcontractors, shared with their private pages (lib/bid-portal). */
export const useBidMessages = () => useLocalDraft<BidMessage[]>(BID_MESSAGES_KEY, []);

/**
 * A company's private link to bid. Automatic emails would need an email service, so the estimator sends this: copied, or
 * through their own email with the message written for them.
 */
export function PortalLinkDialog({ projectId, projectName, invitationId, trade, company, contact, email, due, by, notify, onSent, onClose }: {
  projectId: string; projectName: string; invitationId: string; trade: string; company: string; contact: string; email: string; due?: string; by: string;
  notify: (message: string) => void; onSent?: (subject: string) => void; onClose: () => void;
}) {
  const setup = useEmailSetup();
  const [sending, setSending] = useState(false);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void requestPortalLink({ projectId, invitationId, projectName, company, contact, email, by }).then(made => { if (live) setLink(made); }).catch(e => { if (live) setError(e instanceof Error ? e.message : "The link could not be made."); });
    return () => { live = false; };
  }, [projectId, invitationId, projectName, company, contact, email, by]);
  // The invitation as every email to a subcontractor is written (lib/bid-emails), sent by Structor or from one's own email program.
  const invitation = invitationEmail({ projectName, trade, company, contact, to: email, from: by, due, link });
  async function sendInvitation() {
    setSending(true); setError("");
    try { await sendBidEmail(invitation); onSent?.(invitation.subject); notify(`Invitation sent to ${company}.`); }
    catch (e) { setError(e instanceof Error ? e.message : "The invitation couldn't be sent."); }
    finally { setSending(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); notify("Link copied."); }
    catch { setError("The browser refused to copy. Select the link and copy it by hand."); }
  }
  async function turnOff() {
    setBusy(true); setError("");
    try { await revokePortalLink({ projectId, invitationId, by }); notify(`${company}'s link is off. Opening this dialog again makes a new one.`); onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : "The link could not be turned off."); setBusy(false); }
  }
  return <Modal title="Private bid link" subtitle={`${company} · ${trade}`} onClose={onClose}>
    <div className="bid-link-box">
      {!link && !error && <p role="status">Making the link…</p>}
      {link && <><p>Anyone with this link can see and submit {company}&apos;s bid on this trade, and nothing else. It lasts 180 days, or until you turn it off.</p>
        <label className="ui-field">Link<input readOnly value={link} onFocus={event => event.target.select()}/></label>
        <div className="bid-link-actions">
          <Button variant="primary" onClick={() => void copy()}><Copy size={14}/>Copy link</Button>
          {setup?.configured && sendable(email) && <Button disabled={sending} onClick={() => void sendInvitation()}><Send size={14}/>{sending ? "Sending…" : "Send the invitation"}</Button>}
          <a className="ui-btn secondary" href={mailto(invitation)} onClick={() => onSent?.(`${invitation.subject} (written in your email program)`)}><Mail size={14}/>Write the email</a>
          <a className="ui-btn secondary" href={link} target="_blank" rel="noreferrer"><ExternalLink size={14}/>Open their page</a>
          <Button disabled={busy} onClick={() => void turnOff()}><Link2Off size={14}/>Turn this link off</Button>
        </div></>}
      {error && <p className="sub-field-error" role="alert">{error}</p>}
    </div>
  </Modal>;
}

/** The thread with one invited company. Opening it marks their messages read. */
export function BidThread({ messages, setMessages, procurement, invitationId, company, by, notify, projectName = "" }: { messages: BidMessage[]; setMessages: ReturnType<typeof useBidMessages>[1]; procurement: Procurement; invitationId: string; company: string; by: string; notify: (message: string) => void; projectName?: string }) {
  const [text, setText] = useState("");
  const projectId = useActiveProject();
  const [drafting, setDrafting] = useState(false);
  const [confirm, setConfirm] = useState<string[]>([]);
  const [error, setError] = useState("");
  const thread = messages.filter(m => m.invitationId === invitationId);
  useEffect(() => { setMessages(current => markMessagesRead(current, invitationId)); }, [invitationId, thread.length]); // eslint-disable-line react-hooks/exhaustive-deps
  /**
   * A reply drafted by the AI from the conversation, the trade's bid form and the project's pages that bear on the last
   * question (lib/bid-reply-ai; Marcel, 18 Nov: "an AI estimator answering sub messages"). It goes in the box to change and
   * send; what needs a decision is listed to check first.
   */
  async function draftReply() {
    const invitation = procurement.invitations.find(i => i.id === invitationId), pkg = procurement.packages.find(p => p.id === invitation?.packageId);
    const asked = [...thread].reverse().find(m => m.from === "subcontractor");
    if (!pkg || !asked) return;
    setDrafting(true); setError("");
    try {
      const found = await fetch(`/api/project-files/search?project=${encodeURIComponent(projectId)}&q=${encodeURIComponent(asked.text.slice(0, 180))}`).then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] })) as { results?: { file?: string; page?: number; where?: string; snippet?: string }[] };
      // lib/file-search PageHit: the file, its page and where on it (a sheet or a section), and the words around the match.
      const context = (found.results ?? []).slice(0, 6).map(r => `${r.file ?? "Project file"}${r.page ? ` p.${r.page}` : ""}${r.where ? ` (${r.where})` : ""}: ${(r.snippet ?? "").slice(0, 700)}`);
      const { aiJob } = await import("../../lib/ai-more-client");
      const draft = await aiJob<{ reply: string; confirm: string[] }>("bid-reply", {
        project: projectName || "this project", trade: pkg.name, company, due: pkg.due ?? "", by,
        lines: bidForm(procurement, pkg.id).filter(s => !s.allTrades).map(s => s.title), context,
        messages: thread.map(m => ({ from: m.from === "subcontractor" ? "sub" : "team", text: m.text, at: m.at })),
      });
      setText(draft.reply); setConfirm(draft.confirm);
      notify("A reply is drafted. Read it and change it before you send it.");
    } catch (e) { setError(e instanceof Error ? e.message : "The reply couldn't be drafted."); }
    finally { setDrafting(false); }
  }
  function send(event: FormEvent) {
    event.preventDefault();
    try {
      setMessages(current => addBidMessage(current, procurement, invitationId, { from: "contractor", author: by, text }));
      setText(""); setError(""); setConfirm([]);
      notify(`Sent. ${company} sees it the next time their page checks, within a minute. They aren't emailed.`);
    } catch (e) { setError(e instanceof Error ? e.message : "The message didn't send."); }
  }
  return <section className="bid-thread-section">
    <h3>Messages with {company}</h3>
    <div className="bid-thread">{thread.map(m => <article key={m.id} className={m.from === "contractor" ? "own" : ""}><strong>{m.author}</strong><p>{m.text}</p><small>{when(m.at)}</small></article>)}{!thread.length && <Empty title="No messages yet" description="What you write here shows on their private page, and what they write shows here."/>}</div>
    <form className="bid-thread-compose" onSubmit={send}><label className="ui-field">Reply<textarea required rows={2} maxLength={4000} value={text} onChange={event => setText(event.target.value)}/></label>{confirm.length > 0 && <div className="bid-thread-confirm" role="note"><strong>Check before you send</strong><ul>{confirm.map(c => <li key={c}>{c}</li>)}</ul></div>}{error && <p className="sub-field-error" role="alert">{error}</p>}{thread.some(m => m.from === "subcontractor") && <Button disabled={drafting} onClick={() => void draftReply()}><Sparkles size={14}/>{drafting ? "Drafting…" : "Draft a reply with AI"}</Button>}<Button type="submit"><Send size={14}/>Send to {company}</Button></form>
  </section>;
}

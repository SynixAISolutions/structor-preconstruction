"use client";

import { useState, type ReactNode } from "react";
import { ArrowRight, Check, Download, MessageSquare, Plus, Reply, Send, Undo2, X } from "lucide-react";
import { renderDocumentText, type DocumentContent, type Party, type ReviewComment, type ReviewEntry } from "../../lib/award";
import { EXHIBITS } from "../../lib/contract-files";
import { downloadText, usd } from "../../lib/format";
import { PARTY_LABEL, ballLabel, waitingOn, type Ball, type PortalAgreement, type ReviewAnswer, type ReviewTurn } from "../../lib/subcontract-review";
import { Badge, Button, Empty, Panel } from "./shared";
import "./agreement-review.css";

const when = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};
const fileName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const DECISION: Record<string, { label: string; tone: string }> = { accepted: { label: "Accepted", tone: "green" }, rejected: { label: "Rejected", tone: "red" }, withdrawn: { label: "Withdrawn", tone: "neutral" } };
/** What a comment can be about: the agreement or one of its exhibits. */
export const COMMENT_SUBJECTS = ["Agreement", "Exhibit A", "Exhibit B", ...Object.keys(EXHIBITS).map(code => `Exhibit ${code}`)];

/** "Ball in court – Subcontractor", what they are to do, and the actions for whoever is looking. */
export function BallInCourt({ ball, side, children }: { ball: Ball; side?: Party; children?: ReactNode }) {
  const yours = !!side && ball.party === side;
  return <div className={`agr-ball ${ball.party ?? "closed"}${yours ? " yours" : ""}`} role="status">
    <span className="agr-ball-mark" aria-hidden="true"/>
    <div><strong>{ball.label}{yours ? " · your turn" : ""}</strong><small>{ball.next}</small></div>
    {children && <div className="agr-ball-actions">{children}</div>}
  </div>;
}

/** The activity log both sides see: who did what, and whose court the ball was in after it. Newest first. */
export function AgreementLog({ log }: { log: ReviewEntry[] }) {
  return <Panel title="Activity" subtitle="Every step on this agreement, for both sides." className="agr-log-panel">
    {log.length ? <ol className="agr-log">{[...log].reverse().map(entry => <li key={entry.id} className={entry.party}>
      <span aria-hidden="true"/>
      <div><p>{entry.text}</p><small>{PARTY_LABEL[entry.party]} · {when(entry.at)}</small><em>{entry.ball ? ballLabel(entry.ball) : "Closed"}</em></div>
    </li>)}</ol> : <Empty title="Nothing yet" description="Awarding the subcontract starts the log."/>}
  </Panel>;
}

type Draft = { kind: ReviewAnswer["kind"]; text: string };

/**
 * The agreement's comments. On your turn you answer each one waiting on you (accept or reject the other side's, reply to
 * either, withdraw your own) and add new ones; Send back sends them all together, and the subcontractor can Agree instead.
 * `onSend`/`onAgree` return the problem to show, or null when it went through.
 */
export function AgreementThread({ comments, side, yourTurn, author, authorField, sendLabel, onSend, onAgree, waitingNote }: {
  comments: ReviewComment[]; side: Party; yourTurn: boolean; author: string; authorField?: ReactNode; sendLabel: string;
  onSend: (turn: ReviewTurn) => Promise<string | null> | string | null;
  onAgree?: (turn: Omit<ReviewTurn, "comments">) => Promise<string | null> | string | null;
  /** What the other side is doing, shown when it isn't your turn. */
  waitingNote: string;
}) {
  const [answers, setAnswers] = useState<Record<string, Draft>>({});
  const [added, setAdded] = useState<{ about: string; text: string }[]>([]);
  const [about, setAbout] = useState(COMMENT_SUBJECTS[0]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const waiting = comments.filter(c => waitingOn(c) === side);
  const answered = waiting.filter(c => answers[c.id]).length;
  const turn = (): ReviewTurn => ({ author, answers: Object.entries(answers).map(([commentId, a]) => ({ commentId, kind: a.kind, text: a.text })), comments: added });

  async function go(action: () => Promise<string | null> | string | null) {
    setBusy(true); setError("");
    try {
      const problem = await action();
      if (problem) setError(problem); else { setAnswers({}); setAdded([]); setText(""); }
    } catch (e) { setError(e instanceof Error ? e.message : "That didn't go through. Please try again."); }
    finally { setBusy(false); }
  }
  const choose = (id: string, kind: Draft["kind"]) => setAnswers(current => ({ ...current, [id]: { kind, text: current[id]?.text ?? "" } }));
  const undo = (id: string) => setAnswers(({ [id]: _gone, ...rest }) => rest);

  return <Panel title="Comments" subtitle={yourTurn ? (waiting.length ? `${answered} of ${waiting.length} waiting on you answered` : "Nothing waiting on you. Add a comment, or send it on.") : waitingNote} className="agr-thread-panel">
    <div className="agr-thread">
      {comments.map(comment => {
        const mine = comment.party === side, waitsOnMe = waitingOn(comment) === side, draft = answers[comment.id];
        const canAnswer = yourTurn && !comment.decision && (waitsOnMe || mine);
        return <article key={comment.id} className={`${comment.party}${comment.decision ? " settled" : ""}`}>
          <header>
            <span><strong>{comment.author}</strong><Badge tone={comment.party === "contractor" ? "blue" : "amber"}>{PARTY_LABEL[comment.party]}</Badge><Badge>{comment.about}</Badge></span>
            <small>Round {comment.round} · {when(comment.at)}</small>
          </header>
          <p>{comment.text}</p>
          {comment.replies.map(reply => <div key={reply.id} className={`agr-reply ${reply.party}`}><Reply size={13} aria-hidden="true"/><div><p>{reply.text}</p><small>{reply.author} · {PARTY_LABEL[reply.party]} · {when(reply.at)}</small></div></div>)}
          {comment.decision ? <div className="agr-decision"><Badge tone={DECISION[comment.decision.kind].tone}>{DECISION[comment.decision.kind].label}</Badge><small>{comment.decision.by} · {when(comment.decision.at)}</small>{comment.decision.note && <p>{comment.decision.note}</p>}</div>
            : <small className="agr-waiting">{waitsOnMe ? "Waiting on you" : `Waiting on the ${PARTY_LABEL[waitingOn(comment)!].toLowerCase()}`}</small>}
          {canAnswer && (draft ? <div className="agr-answer">
            <span><Badge tone={draft.kind === "accept" ? "green" : draft.kind === "reject" ? "red" : "neutral"}>{{ accept: "Accept", reject: "Reject", reply: "Reply", withdraw: "Withdraw" }[draft.kind]}</Badge><button type="button" onClick={() => undo(comment.id)}><Undo2 size={13}/>Undo</button></span>
            <label className="ui-field"><span>{draft.kind === "reply" ? "Your reply" : "Note · optional"}</span><textarea rows={2} maxLength={4000} value={draft.text} onChange={event => setAnswers(current => ({ ...current, [comment.id]: { ...draft, text: event.target.value } }))}/></label>
          </div> : <div className="agr-answer-buttons">
            {!mine && waitsOnMe && <><Button onClick={() => choose(comment.id, "accept")}><Check size={14}/>Accept</Button><Button onClick={() => choose(comment.id, "reject")}><X size={14}/>Reject</Button></>}
            {waitsOnMe && <Button onClick={() => choose(comment.id, "reply")}><Reply size={14}/>Reply</Button>}
            {mine && <Button onClick={() => choose(comment.id, "withdraw")}><Undo2 size={14}/>Withdraw</Button>}
          </div>)}
        </article>;
      })}
      {!comments.length && <Empty title="No comments yet" description={yourTurn ? "Add a comment on the agreement or any exhibit below." : waitingNote}/>}
    </div>
    {yourTurn && <div className="agr-compose">
      {added.map((c, i) => <div key={i} className="agr-pending"><MessageSquare size={13} aria-hidden="true"/><span><strong>{c.about}</strong> {c.text}</span><button type="button" aria-label="Remove this comment" onClick={() => setAdded(list => list.filter((_, j) => j !== i))}><X size={13}/></button></div>)}
      <div className="agr-compose-row">
        <label className="ui-field"><span>About</span><select value={about} onChange={event => setAbout(event.target.value)}>{COMMENT_SUBJECTS.map(s => <option key={s}>{s}</option>)}</select></label>
        <label className="ui-field"><span>New comment</span><textarea rows={2} maxLength={4000} value={text} onChange={event => setText(event.target.value)} placeholder="Name the clause or scope item and what should change."/></label>
        <Button disabled={!text.trim()} onClick={() => { setAdded(list => [...list, { about, text: text.trim() }]); setText(""); }}><Plus size={14}/>Add</Button>
      </div>
      {authorField}
      {error && <p className="agr-error" role="alert">{error}</p>}
      <div className="agr-compose-actions">
        {onAgree && <Button disabled={busy || added.length > 0 || !author.trim()} onClick={() => void go(() => onAgree({ author, answers: turn().answers }))}><Check size={14}/>Agree</Button>}
        <Button variant="primary" disabled={busy || !author.trim()} onClick={() => void go(() => onSend(turn()))}><Send size={14}/>{busy ? "Sending…" : sendLabel}</Button>
      </div>
      {onAgree && added.length > 0 && <small className="agr-hint">Agree is for the agreement as it stands: remove your new comments, or send them back.</small>}
    </div>}
  </Panel>;
}

/** A document as text on the page, with a download. */
export function AgreementDocument({ content, stamp, file }: { content: DocumentContent; stamp: string; file: string }) {
  return <article className="agr-paper">
    <header><Badge tone="amber">{stamp}</Badge><Button onClick={() => downloadText(`${fileName(file)}.txt`, renderDocumentText(content))}><Download size={14}/>Download</Button></header>
    <h3>{content.title}</h3>
    {content.sections.map((section, i) => <section key={`${section.heading}-${i}`}><h4>{section.heading}</h4>{section.lines.length ? <ul>{section.lines.map((line, j) => <li key={j}>{line}</li>)}</ul> : <p>No entries.</p>}</section>)}
  </article>;
}

/**
 * What the awarded subcontractor sees and does (Marcel, 4 Dec): the round they were sent, whose court the ball is in, the
 * comments and the activity log. Used on their private-link page and in the contractor's preview of it.
 */
export function SubcontractReview({ view, author, authorField, onReturn, onAgree }: {
  view: PortalAgreement; author: string; authorField?: ReactNode;
  onReturn: (turn: ReviewTurn) => Promise<string | null> | string | null;
  onAgree: (turn: Omit<ReviewTurn, "comments">) => Promise<string | null> | string | null;
}) {
  const [doc, setDoc] = useState<"agreement" | "exhibit">("agreement");
  const yourTurn = view.status === "with-subcontractor" && view.stage === "review";
  const file = `${view.trade}-${view.executed ? "executed-subcontract" : `subcontract-round-${view.round}`}`;
  return <div className="agr-portal">
    <div className="agr-portal-head">
      <div><Badge tone={view.stage === "executed" ? "green" : "blue"}>{view.stage === "executed" ? "EXECUTED" : "SUBCONTRACT AGREEMENT"}</Badge><h2>{view.trade}{view.code ? ` · ${view.code}` : ""}</h2><p>{view.contractor} and {view.company}{view.round ? ` · round ${view.round}, sent ${when(view.sentAt)}` : ""}</p></div>
      <aside><small>Subcontract amount</small><strong>{usd(view.amount)}</strong></aside>
    </div>
    <BallInCourt ball={view.ball} side="subcontractor">
      {view.executed && <Button variant="primary" onClick={() => downloadText(`${fileName(file)}.txt`, view.executed!.copy)}><Download size={14}/>Final copy</Button>}
    </BallInCourt>
    {view.status !== null && <div className="agr-grid">
      <AgreementThread comments={view.comments} side="subcontractor" yourTurn={yourTurn} author={author} authorField={authorField} sendLabel="Send back with comments" onSend={onReturn} onAgree={onAgree}
        waitingNote={view.stage === "executed" ? "The subcontract is executed." : view.stage === "signing" ? "It's out for signature." : `With ${view.contractor} now. It comes back to you here.`}/>
      <AgreementLog log={view.log}/>
    </div>}
    {(view.agreement || view.exhibit) && <Panel title="What you were sent" subtitle={view.otherExhibits.length ? `Also attached: ${view.otherExhibits.filter(e => e.attached).map(e => `Exhibit ${e.code}`).join(", ") || "nothing yet"}. Not attached yet: ${view.otherExhibits.filter(e => !e.attached).map(e => `Exhibit ${e.code} · ${e.name}`).join(", ") || "none"}. Ask the estimator for copies of the attached files.` : "Exhibits B to G are not attached yet."}>
      <div className="agr-doc-tabs" role="tablist">
        <button role="tab" aria-selected={doc === "agreement"} className={doc === "agreement" ? "active" : ""} onClick={() => setDoc("agreement")}>Subcontract agreement</button>
        {view.exhibit && <button role="tab" aria-selected={doc === "exhibit"} className={doc === "exhibit" ? "active" : ""} onClick={() => setDoc("exhibit")}>Exhibit A · Rev {view.exhibit.revision}</button>}
      </div>
      {doc === "exhibit" && view.exhibit ? <AgreementDocument content={view.exhibit.content} stamp={`EXHIBIT A · REV ${view.exhibit.revision}`} file={`${view.trade}-exhibit-a-rev-${view.exhibit.revision}`}/>
        : view.agreement ? <AgreementDocument content={view.agreement} stamp={view.executed ? "EXECUTED" : `ROUND ${view.round}`} file={file}/> : null}
    </Panel>}
    {view.notices.length > 0 && <Panel title="Notices" subtitle="What the general contractor's team did, newest first."><ul className="agr-notices">{view.notices.slice(0, 8).map(n => <li key={n.id}><ArrowRight size={13} aria-hidden="true"/><span>{n.text}<small>{when(n.at)}</small></span></li>)}</ul></Panel>}
  </div>;
}

"use client";

import { useEffect, useState } from "react";
import { Check, Eye, RotateCcw, Sparkles, X } from "lucide-react";
import { Button, Empty, Modal, Panel } from "./shared";
import { StoredPage } from "./project-file-viewer";
import { AI_REFERENCES_KEY, placeWaitingNotes, type AiReferences } from "../../lib/sheet-reference-client";
import { chooseAll, choiceRun, matchKey, placeSettled, sameNotes, settledRun, unsettle, type MultiMatch, type Settled } from "../../lib/multiple-trades";
import { readPageTextBoxes, useProjectDocuments } from "../../lib/project-files-client";
import { findOnSheet, type Box } from "../../lib/text-anchor";
import { readDraft, useLocalDraft } from "../../lib/use-local-draft";
import { useActiveProject } from "../../lib/project-scope";
import { dollars } from "../../lib/ai-cost";
import type { RunInput } from "../../lib/extraction";
import type { TradePackage } from "../../lib/procurement";
import type { StoredDocument } from "../../lib/project-files";
import "./matched-multiple-trades.css";
import { costNote } from "../../lib/clean-demo";

/** Sheets listed on a note's card before "+ n more". */
const SHEETS_SHOWN = 8;

/**
 * Notes the read of every sheet matched to more than one trade, for a person to place (Danial, 27 Nov: "name it matched
 * multiple trades ... please choose where it belongs and we as humans can choose that then"). The same note on several
 * sheets is one card and one choice (lib/multiple-trades sameNotes). Choosing a trade puts the note in that trade's bid
 * form for approval, citing every sheet, and on its sheet notes; "Each of them" is for work each trade prices; "None of
 * them" leaves it out. The choice is kept for the next read of the sheets. Notes Structor AI was sure of are placed by it
 * and listed below the waiting ones; "Change" sends one back to choose (lib/multiple-trades unsettle).
 */
export function MatchedMultipleTrades({ packages, addLines, notify }: { packages: TradePackage[]; addLines: (input: RunInput) => string | null; notify: (message: string) => void }) {
  const [saved, setSaved] = useLocalDraft<AiReferences | null>(AI_REFERENCES_KEY, null);
  const { documents } = useProjectDocuments();
  const [viewing, setViewing] = useState<MultiMatch | null>(null);
  const names = new Map(packages.map(p => [p.id, p.name]));
  const waiting = saved?.multiple ?? [];
  const notes = sameNotes(waiting);
  const placed = sameNotes(saved?.settled ?? []);
  const projectId = useActiveProject();
  const [placing, setPlacing] = useState(false);
  const documentOf = (docId: string) => { const doc = documents.find(d => d.id === docId); return doc && { name: doc.name, pages: doc.pageCount }; };
  // Notes a person sent back from Structor AI's placements are theirs to choose.
  const forAi = waiting.filter(m => !m.ai).length;

  /** Structor AI places the waiting notes it can (a read made before it placed notes itself); each goes to its trades' bid forms for approval. */
  async function letAiPlace() {
    if (placing) return;
    setPlacing(true);
    try {
      const { placed: answers, cost, failed } = await placeWaitingNotes(projectId, packages.map(p => ({ id: p.id, name: p.name, code: p.code })));
      // Only notes still waiting: one a person placed meanwhile stays as they placed it.
      const still = new Set((readDraft<AiReferences | null>(projectId, AI_REFERENCES_KEY, null)?.multiple ?? []).map(matchKey));
      const sure = answers.filter(s => still.has(matchKey(s)));
      const run = settledRun(sure.filter(s => s.trades.length), documentOf);
      if (run) { const message = addLines(run); if (message) { notify(message); return; } }
      setSaved(current => current ? placeSettled(current, sure) : current);
      const notes = sameNotes(sure).length, left = sameNotes((saved?.multiple ?? []).filter(m => !sure.some(s => matchKey(s) === matchKey(m)))).length;
      notify(`${notes ? `Structor AI placed ${notes} note${notes === 1 ? "" : "s"}` : "Structor AI placed no notes"}${costNote(cost ? ` for ${dollars(cost)}` : "")}; ${left} wait for you.${failed.length ? ` ${failed[0]}` : ""}`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Structor AI couldn't place the notes.");
    } finally {
      setPlacing(false);
    }
  }

  function change(group: Settled[]) {
    if (!saved) return;
    setSaved(unsettle(saved, group));
    notify("Back with the notes to place. Lines already written from it stay on the bid form for review.");
  }

  function choose(matches: MultiMatch[], ids: string[]) {
    if (!saved) return;
    const trades = ids.filter(id => names.has(id));
    const run = choiceRun(matches, trades, docId => { const doc = documents.find(d => d.id === docId); return doc && { name: doc.name, pages: doc.pageCount }; });
    if (run) { const message = addLines(run); if (message) { notify(message); return; } }
    setSaved(chooseAll(saved, matches, trades));
    const where = matches.length > 1 ? ` from ${matches.length} sheets` : "";
    notify(trades.length ? `Added to ${trades.map(id => names.get(id)).join(" and ")}${where} for approval.` : "Left out. It isn't any trade's work.");
  }

  return <Panel title="Matched multiple trades" subtitle="Notes on the drawings that more than one trade could price, such as a sump pit (Concrete or Plumbing). For each, choose the trade that prices it: the note goes into that trade's bid form for approval. Each of them gives it to every trade shown; None of them leaves it out of every bid form. A note printed on several sheets is decided once. Let Structor AI place them decides the clear ones for you." className="proc-scope-panel multi-trades">
    {!saved ? <Empty title="The drawings haven't been read yet" description="After every sheet is read, notes that fit more than one trade wait here for you."/>
      : !waiting.length ? <Empty title="Nothing to choose" description={saved.partial ? "Sheets are still being read. Notes that fit more than one trade will show here." : placed.length ? "Structor AI placed every note that fit more than one trade. Its placements are listed below." : "Every note on the drawings went to one trade."}/>
      : <div className="multi-trades-list">
        <div className="multi-trades-head">
          <p className="multi-trades-count" role="status">{notes.length} note{notes.length === 1 ? "" : "s"} to place, printed {waiting.length} time{waiting.length === 1 ? "" : "s"}{saved.partial ? " so far" : ""}</p>
          {forAi > 0 && !saved.partial && <Button disabled={placing} onClick={() => void letAiPlace()}><Sparkles size={14}/>{placing ? "Structor AI is placing them…" : "Let Structor AI place them"}</Button>}
        </div>
        {notes.map(group => {
          const first = group[0], trades = first.ids.filter(id => names.has(id));
          return <article key={matchKey(first)} className="multi-trades-note">
            <blockquote>{first.line}</blockquote>
            <p className="multi-trades-sheets">{group.length === 1 ? "On " : `On ${group.length} sheets: `}{group.slice(0, SHEETS_SHOWN).map(m => <button type="button" key={matchKey(m)} title={`See it on ${m.sheet} · ${m.title}`} onClick={() => setViewing(m)}><Eye size={12}/>{m.sheet}</button>)}{group.length > SHEETS_SHOWN && <small>+{group.length - SHEETS_SHOWN} more</small>}</p>
            <div className="multi-trades-actions"><span className="multi-trades-ask">Who prices it?</span>
              {trades.map(id => <Button key={id} onClick={() => choose(group, [id])}><Check size={14}/>{names.get(id)}</Button>)}
              {trades.length > 1 && <Button onClick={() => choose(group, trades)}>Each of them</Button>}
              <Button onClick={() => choose(group, [])}><X size={14}/>None of them</Button>
            </div>
          </article>;
        })}
      </div>}
    {placed.length > 0 && <details className="multi-trades-settled">
      <summary><Sparkles size={14}/>Placed by Structor AI: {placed.length} note{placed.length === 1 ? "" : "s"} whose trade was clear</summary>
      <div className="multi-trades-list">
        {placed.map(group => {
          const first = group[0];
          return <article key={matchKey(first)} className="multi-trades-note">
            <blockquote>{first.line}</blockquote>
            <p className="multi-trades-sheets">{group.length === 1 ? "On " : `On ${group.length} sheets: `}{group.slice(0, SHEETS_SHOWN).map(m => <button type="button" key={matchKey(m)} title={`See it on ${m.sheet} · ${m.title}`} onClick={() => setViewing(m)}><Eye size={12}/>{m.sheet}</button>)}{group.length > SHEETS_SHOWN && <small>+{group.length - SHEETS_SHOWN} more</small>}</p>
            <div className="multi-trades-actions">
              <span className="multi-trades-placed">{first.trades.length ? `In ${first.trades.map(id => names.get(id) ?? id).join(" and ")}` : "Left out: nobody's work"}</span>
              <Button onClick={() => change(group)}><RotateCcw size={14}/>Change</Button>
            </div>
          </article>;
        })}
      </div>
    </details>}
    {viewing && <NoteOnSheet match={viewing} doc={documents.find(d => d.id === viewing.docId)} onClose={() => setViewing(null)}/>}
  </Panel>;
}

/** The sheet with the note marked where it is printed (lib/text-anchor findOnSheet over the page's words). */
function NoteOnSheet({ match, doc, onClose }: { match: MultiMatch; doc?: StoredDocument; onClose: () => void }) {
  const [marks, setMarks] = useState<Box[]>([]);
  useEffect(() => {
    let live = true;
    if (doc) readPageTextBoxes(doc, match.page).then(boxes => { if (live) setMarks(findOnSheet(boxes, match.line, 1, { note: true })); }, () => {});
    return () => { live = false; };
  }, [doc, match]);
  return <Modal title={`${match.sheet} · ${match.title}`} subtitle={match.line} wide onClose={onClose}>
    {doc ? <div className="multi-trades-sheet-view">
      <StoredPage doc={doc} page={match.page} size={2400} alt={`Sheet ${match.sheet}`}/>
      {marks.map((b, i) => <span key={i} className="multi-trades-mark" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.width * 100}%`, height: `${b.height * 100}%` }}/>)}
    </div> : <p role="alert">This sheet's file is no longer in Project files.</p>}
  </Modal>;
}

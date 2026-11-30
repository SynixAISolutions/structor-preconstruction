"use client";

import { useEffect, useState } from "react";
import { Check, Eye, X } from "lucide-react";
import { Button, Empty, Modal, Panel } from "./shared";
import { StoredPage } from "./project-file-viewer";
import { AI_REFERENCES_KEY, type AiReferences } from "../../lib/sheet-reference-client";
import { chooseTrades, choiceRun, matchKey, type MultiMatch } from "../../lib/multiple-trades";
import { readPageTextBoxes, useProjectDocuments } from "../../lib/project-files-client";
import { findOnSheet, type Box } from "../../lib/text-anchor";
import { useLocalDraft } from "../../lib/use-local-draft";
import type { RunInput } from "../../lib/extraction";
import type { TradePackage } from "../../lib/procurement";
import type { StoredDocument } from "../../lib/project-files";
import "./matched-multiple-trades.css";

/**
 * Notes the read of every sheet matched to more than one trade, for a person to place (Danial, 27 Nov: "name it matched
 * multiple trades ... please choose where it belongs and we as humans can choose that then"). Choosing a trade puts the
 * note in that trade's bid form for approval and on its sheet notes; "Each of them" is for work each trade prices;
 * "None of them" leaves it out. The choice is kept for the next read of the sheet (lib/multiple-trades).
 */
export function MatchedMultipleTrades({ packages, addLines, notify }: { packages: TradePackage[]; addLines: (input: RunInput) => string | null; notify: (message: string) => void }) {
  const [saved, setSaved] = useLocalDraft<AiReferences | null>(AI_REFERENCES_KEY, null);
  const { documents } = useProjectDocuments();
  const [viewing, setViewing] = useState<MultiMatch | null>(null);
  const names = new Map(packages.map(p => [p.id, p.name]));
  const waiting = saved?.multiple ?? [];
  const sheets = [...new Map(waiting.map(m => [`${m.docId}:${m.page}`, waiting.filter(o => o.docId === m.docId && o.page === m.page)])).values()];

  function choose(match: MultiMatch, ids: string[]) {
    if (!saved) return;
    const trades = ids.filter(id => names.has(id));
    const doc = documents.find(d => d.id === match.docId);
    const run = doc ? choiceRun(match, trades, { name: doc.name, pages: doc.pageCount }) : null;
    if (run) { const message = addLines(run); if (message) { notify(message); return; } }
    setSaved(chooseTrades(saved, matchKey(match), trades));
    notify(trades.length ? `Added to ${trades.map(id => names.get(id)).join(" and ")} for approval.` : "Left out. It isn't any trade's work.");
  }

  return <Panel title="Matched multiple trades" subtitle="Notes on the drawings that fit more than one trade. Choose where each belongs." className="proc-scope-panel multi-trades">
    {!saved ? <Empty title="The drawings haven't been read yet" description="After every sheet is read, notes that fit more than one trade wait here for you."/>
      : !waiting.length ? <Empty title="Nothing to choose" description={saved.partial ? "Sheets are still being read. Notes that fit more than one trade will show here." : "Every note on the drawings went to one trade."}/>
      : <div className="multi-trades-list">
        <p className="multi-trades-count" role="status">{waiting.length} note{waiting.length === 1 ? "" : "s"} on {sheets.length} sheet{sheets.length === 1 ? "" : "s"}{saved.partial ? " so far" : ""}</p>
        {sheets.map(group => <section key={`${group[0].docId}:${group[0].page}`} className="multi-trades-sheet">
          <h3><strong>{group[0].sheet}</strong><span>{group[0].title}</span></h3>
          {group.map(m => <article key={matchKey(m)} className="multi-trades-note">
            <blockquote>{m.line}</blockquote>
            <div className="multi-trades-actions">
              {m.ids.filter(id => names.has(id)).map(id => <Button key={id} onClick={() => choose(m, [id])}><Check size={14}/>{names.get(id)}</Button>)}
              {m.ids.filter(id => names.has(id)).length > 1 && <Button onClick={() => choose(m, m.ids)}>Each of them</Button>}
              <Button onClick={() => choose(m, [])}><X size={14}/>None of them</Button>
              <Button variant="ghost" onClick={() => setViewing(m)}><Eye size={14}/>See on the sheet</Button>
            </div>
          </article>)}
        </section>)}
      </div>}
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

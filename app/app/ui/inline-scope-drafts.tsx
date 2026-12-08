"use client";
import { useState } from "react";
import { Check, MoveRight, RotateCcw, Trash2, X } from "lucide-react";
import { deleteDraft, editDraft, notOnSheet, REJECT_REASONS, rejectDraft, reopenDraft, type Citation, type Draft } from "../../lib/extraction";
import { inlineDrafts, newestRun } from "../../lib/scope-review";
import { citationEvidence } from "../../lib/scope-evidence";
import { useProjectDocuments } from "../../lib/project-files-client";
import { OpenSourceButton, ScopeSourceModal } from "./package-scope-sources";
import type { useExtraction } from "../../lib/use-extraction";
import type { SpecSection } from "../../lib/data/preconstruction";
import { findingCitationSources, findingTitle, IMAGE_CHECK_NOTES } from "./extraction-citations";
import { ScopeSourceDialog } from "./scope-source-dialog";
import { Badge, Button, Modal } from "./shared";

export function InlineScopeDrafts({ review, packageId, query, sections, colors, by, notify, onMove }: {
  review: ReturnType<typeof useExtraction>; packageId: string; query: string; sections: SpecSection[]; colors: Map<string,string>; by: string; notify: (text: string) => void; onMove: (packageId: string) => void;
}) {
  const [moving, setMoving] = useState<Draft | null>(null);
  const [destination, setDestination] = useState("");
  const [source, setSource] = useState<{draft: Draft; citation: Citation} | null>(null);
  const { documents } = useProjectDocuments();
  const [viewer, setViewer] = useState<{ draft: Draft; index: number } | null>(null);
  const all = inlineDrafts(review.extraction.drafts, packageId, review.extraction.runs);
  const drafts = all.filter(d => findingTitle(d).toLowerCase().includes(query.toLowerCase()));
  // The newest reading's proposals come first and say so, ahead of older readings and the illustrative sample.
  const newest = newestRun(all, review.extraction.runs);
  const act = (message: string | null, success: string) => { notify(message || success); return !message; };
  // A cited page in Project files opens in the document viewer on the words; the illustrative sample keeps its dialog.
  const openCitation = (draft: Draft, citation: Citation) => {
    const index = citationEvidence(draft.citations, documents).filter(e => e.doc).findIndex(e => e.key === `quote:${citation.document}:${citation.page}`);
    if (index >= 0) setViewer({ draft, index }); else setSource({ draft, citation });
  };
  return <>
    {drafts.map(draft => <article className={`proc-scope-row proc-ai-line ${draft.status}`} key={draft.id}>
      <button className={`proc-approval ${draft.status === "accepted" ? "approved" : "draft"}`} disabled={draft.status === "accepted" && draft.kind === "region"} title={draft.status === "accepted" && draft.kind !== "region" ? "Accepted: click to take it back to review" : undefined} aria-label={`${draft.status === "rejected" ? "Restore" : draft.status === "accepted" ? "Undo accepting" : "Accept"} ${findingTitle(draft)}`} onClick={() => act(draft.status === "rejected" ? review.run(s => reopenDraft(s, draft.id, by)) : draft.status === "accepted" ? review.unaccept(draft.id, by) : review.accept(draft.id, by), draft.status === "accepted" ? (draft.kind === "quantity" ? "Back to review: the quantity is off the bid form line." : "Back to review: the line is off the bid form.") : "Scope review saved.")}>{draft.status === "rejected" ? <RotateCcw size={14}/> : <Check size={14}/>}</button>
      <div className="proc-scope-copy"><span className="proc-scope-meta"><Badge tone={draft.status === "accepted" ? "green" : draft.status === "rejected" ? "neutral" : "blue"}>{draft.status === "accepted" ? "Accepted" : draft.status === "rejected" ? `Rejected${draft.reviewedBy ? ` by ${draft.reviewedBy}` : ""}` : "AI proposed"}</Badge>{review.extraction.runs.find(r => r.id === draft.runId)?.engine.mode === "sample" && <Badge tone="amber">Illustrative sample</Badge>}{draft.runId === newest && draft.status === "pending-review" && <Badge tone="green">New</Badge>}{draft.kind !== "scope" && <Badge>{draft.kind === "region" ? "Drawing region" : "Quantity"}</Badge>}{draft.status === "pending-review" && notOnSheet(draft) && <Badge tone="amber">Not on the sheet</Badge>}</span><strong>{findingTitle(draft)}</strong>{draft.status === "rejected" && draft.rejection && <small className="proc-ai-flag">{REJECT_REASONS[draft.rejection.reason]}{draft.rejection.note ? `: ${draft.rejection.note}` : ""}. Restore it with the arrow to review it again.</small>}{draft.status === "pending-review" && notOnSheet(draft) && <small className="proc-ai-flag">{IMAGE_CHECK_NOTES["not-printed"]}</small>}{draft.kind === "quantity" && <small>{draft.quantity.toLocaleString()} {draft.unit} · {draft.basis}</small>}{draft.citations.map((citation,index) => <button type="button" className="proc-citation-link" key={index} onClick={() => openCitation(draft, citation)}>{citation.sheet || citation.document} · p. {citation.page}</button>)}</div>
      {draft.kind === "scope" && <OpenSourceButton evidence={citationEvidence(draft.citations, documents).filter(e => e.doc)} onOpen={index => setViewer({ draft, index })}/>}
      <div className="proc-inline-actions">{draft.status === "pending-review" && <><button className="ui-icon-btn" aria-label={`Reject ${findingTitle(draft)}`} title="Reject" onClick={() => act(review.run(s => rejectDraft(s, draft.id, "not-required", "", by)), "Scope proposal rejected.")}><X size={15}/></button><button className="ui-icon-btn" aria-label={`Move ${findingTitle(draft)}`} title="Move trade" onClick={() => { setMoving(draft); setDestination(review.procurement.packages.find(p => p.id !== packageId)?.id || ""); }}><MoveRight size={15}/></button></>}{draft.status !== "accepted" && <button className="ui-icon-btn" aria-label={`Delete ${findingTitle(draft)}`} title="Delete proposal" onClick={() => act(review.run(s => deleteDraft(s,draft.id,by)), "Proposal removed. The source and review history are retained.")}><Trash2 size={15}/></button>}</div>
    </article>)}
    {moving && <Modal title="Move proposed scope" subtitle={findingTitle(moving)} onClose={() => setMoving(null)}><label className="ui-field">Destination trade<select value={destination} onChange={e => setDestination(e.target.value)}>{review.procurement.packages.filter(p => p.id !== packageId).map(p => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></label><div className="proc-form-actions"><Button onClick={() => setMoving(null)}>Cancel</Button><Button variant="primary" disabled={!destination} onClick={() => { if(act(review.run(s => editDraft(s,review.procurement,moving.id,{packageId:destination},by)),"Proposal moved for review.")){setMoving(null);onMove(destination);} }}>Move trade</Button></div></Modal>}
    {viewer && <ScopeSourceModal title={findingTitle(viewer.draft)} evidence={citationEvidence(viewer.draft.citations, documents).filter(e => e.doc)} index={viewer.index} onClose={() => setViewer(null)}/>}
    {source && <ScopeSourceDialog title={findingTitle(source.draft)} sources={findingCitationSources(source.draft,source.citation,review.flip,sections)} kind={source.citation.sheet ? "drawings" : "spec"} colors={colors} citation={source.citation} sample={review.extraction.runs.find(r => r.id === source.draft.runId)?.engine.mode === "sample"} onClose={() => setSource(null)}/>}
  </>;
}

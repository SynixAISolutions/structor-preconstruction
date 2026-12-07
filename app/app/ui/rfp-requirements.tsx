"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, ChevronDown, FileText, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { Project } from "../../lib/projects";
import { latestDocuments, type StoredDocument } from "../../lib/project-files";
import { useProjectDocuments } from "../../lib/project-files-client";
import { readRequirements, triedReading, useRequirementReading } from "../../lib/rfp-requirements-client";
import { EMPTY_REQUIREMENTS, PHASES, PLACEMENT_CHOICES, REQUIREMENTS_KEY, REQUIREMENT_GROUPS, REQUIREMENT_STATUSES, STAGE_LABELS, addRequirement, canRemove, filterRequirements, parsePlacementKey, placeRequirement, placementKey, placementOf, removeRequirement, requirementRows, readingLimit, dueOf, projectDue, requirementSections, requirementSummary, unreadFiles, updateRequirement, type Placement, type RequirementFilter, type RequirementGroup, type RequirementSection, type RequirementStage, type RequirementStatus, type RequirementsState, type RfpRequirement } from "../../lib/rfp-requirements";
import { sharedReady, useSharedStatus } from "../../lib/shared-sync";
import { readDraft, useLocalDraft } from "../../lib/use-local-draft";
import { StoredDocumentViewer } from "./project-file-viewer";
import { Badge, Button, Empty, ExportButton, Modal, PageHeader, Panel, SearchBox, Source, Stats, exportRows, type ViewProps } from "./shared";
import "./rfp-requirements.css";
import { aiName, costNote } from "../../lib/clean-demo";

/**
 * Reads the open project's RFP and addenda as soon as they are stored, whichever page is open (Marcel, 6 Dec: "it doesn't
 * start reading them until I go into this tab ... start reading it the same way it reads the drawings"). Mounted once in
 * page.tsx; RFP requirements shows the progress, and the reading is the same one that page starts (lib/rfp-requirements-client).
 */
export function RfpAutoReader({ projectId }: { projectId: string }) {
  const { documents, ready } = useProjectDocuments(projectId);
  const files = useMemo(() => latestDocuments(documents).filter(d => d.category === "RFP" || d.category === "Addenda"), [documents]);
  const { progress } = useRequirementReading();
  useSharedStatus();
  const pulled = sharedReady(projectId);
  useEffect(() => {
    if (!ready || !pulled || progress) return;
    const next = unreadFiles(files, readDraft<RequirementsState>(projectId, REQUIREMENTS_KEY, EMPTY_REQUIREMENTS)).find(f => !triedReading(f.id));
    if (next) void readRequirements(projectId, next);
  }, [ready, pulled, progress, files, projectId]);
  return null;
}

/**
 * Everything the RFP asks for, as one list (Marcel's process doc). The RFP and its addenda are read when this page
 * opens and they haven't been read yet (lib/rfp-requirements). Marcel, 4 Dec (item 5): grouped as pre-award, each line
 * with the department whose ball is in court, then post-award by phase in the job's order, then Other.
 */
export function RfpRequirementsView({ project, navigate, notify }: ViewProps & { project: Project }) {
  const { documents, ready } = useProjectDocuments(project.id);
  const files = useMemo(() => latestDocuments(documents).filter(d => d.category === "RFP" || d.category === "Addenda"), [documents]);
  const [state, setState] = useLocalDraft<RequirementsState>(REQUIREMENTS_KEY, EMPTY_REQUIREMENTS);
  const { progress, failures } = useRequirementReading();
  useSharedStatus();
  const pulled = sharedReady(project.id);
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState("");
  const [status, setStatus] = useState<RequirementFilter["status"]>("");
  const [adding, setAdding] = useState(false);
  const [source, setSource] = useState<{ item: RfpRequirement; doc: StoredDocument; page: number } | null>(null);
  // A long RFP lists hundreds of lines; each section shows ROWS_STEP at a time so the page stays light (Marcel, 6 Dec: the
  // tab ran out of memory moving a line).
  const [shown, setShown] = useState<Record<string, number>>({});
  const shownRows = (key: string) => shown[key] ?? ROWS_STEP;
  // Marcel, 7 Dec: the post-award phases collapsed, numbered as at the top, each opened from there ("click Schematic
  // Design, it takes me directly to Schematic").
  const [openPhases, setOpenPhases] = useState<Set<string>>(new Set());
  const phaseRefs = useRef(new Map<string, HTMLElement>());
  const togglePhase = (key: string, open: boolean) => setOpenPhases(s => { const next = new Set(s); if (open) next.add(key); else next.delete(key); return next; });
  const goToPhase = (key: string) => { togglePhase(key, true); requestAnimationFrame(() => phaseRefs.current.get(key)?.scrollIntoView({ behavior: "smooth", block: "start" })); };
  const [moving, setMoving] = useState<RfpRequirement | null>(null);
  // A line without a date of its own shows the project's: the bid deadline, or the RFI deadline for questions.
  const dates = { due: project.due, rfi: project.rfi };

  async function read(doc: StoredDocument) {
    const merged = await readRequirements(project.id, doc);
    if (merged) notify(`${doc.name}: ${merged.added} new requirement${merged.added === 1 ? "" : "s"}, ${merged.kept} already listed${merged.missing ? `, ${merged.missing} no longer found` : ""}.`);
  }
  // Read once, when a file is here that hasn't been read (the saved list, as another browser may have read it already).
  useEffect(() => {
    if (!ready || !pulled || progress) return;
    const next = unreadFiles(files, readDraft<RequirementsState>(project.id, REQUIREMENTS_KEY, EMPTY_REQUIREMENTS)).find(f => !triedReading(f.id));
    if (next) void read(next);
  }, [ready, pulled, progress, files, project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const today = new Date().toISOString().slice(0, 10);
  const summary = requirementSummary(state.items, today, dates);
  const sections = requirementSections(filterRequirements(state.items, { query, place, status }));
  const postAward = sections.filter(s => s.stage === "post-award");
  const move = (item: RfpRequirement, key: string) => {
    const next = parsePlacementKey(key);
    if (next) setState(s => placeRequirement(s, item.id, next));
  };
  const openSource = (item: RfpRequirement) => {
    const doc = documents.find(d => d.id === item.docId);
    if (doc) setSource({ item, doc, page: item.page });
    else notify(`${item.docName} is no longer in Project files.`);
  };

  const table = (section: RequirementSection) => <div className="ui-table-wrap"><table className="ui-table rfp-req-table"><thead><tr><th>Requirement</th><th>{section.stage === "pre-award" ? "Ball in court" : section.stage === "post-award" ? "Phase" : "Move to"}</th><th>Due</th><th>Status</th><th>Source</th></tr></thead><tbody>
    {section.items.slice(0, shownRows(section.key)).map(item => { const placed = placementOf(item); return <tr key={item.id} className={item.status === "na" ? "muted" : ""}>
      <td><strong>{item.text}</strong><small className="rfp-req-group">{item.group}</small>
        {item.missing && <div><Badge tone="yellow">Not in the latest reading</Badge></div>}
        <input className="rfp-req-note" aria-label={`Note on ${item.text}`} placeholder="Add a note" value={item.note} onChange={e => setState(s => updateRequirement(s, item.id, { note: e.target.value }))}/></td>
      <td><div className="rfp-req-place-cell"><PlacementSelect stage={section.stage} className={`rfp-req-place ${placed.stage}`} label={`${section.stage === "pre-award" ? "Ball in court" : section.stage === "post-award" ? "Phase" : "Group"} for ${item.text}`} value={placementKey(placed)} onChange={key => move(item, key)}/>
        {section.stage !== "other" && <button type="button" className="ui-icon-btn rfp-req-move" aria-label={`Move ${item.text} to another stage`} title={section.stage === "pre-award" ? "Move to post-award or Other" : "Move to pre-award or Other"} onClick={() => setMoving(item)}><ArrowRightLeft size={14}/></button>}</div></td>
      <td>{(() => { const fromProject = projectDue(item, dates); return <input type="date" className={fromProject ? "rfp-req-due-project" : ""} title={fromProject ? `From the project's ${fromProject === dates.rfi && fromProject !== dates.due ? "pre-bid RFI deadline" : "bid deadline"}. Change it to give this line its own date.` : undefined} aria-label={`Due date for ${item.text}`} value={dueOf(item, dates) ?? ""} onChange={e => setState(s => updateRequirement(s, item.id, { due: e.target.value || null }))}/>; })()}</td>
      <td><select className={`rfp-req-status ${item.status}`} aria-label={`Status of ${item.text}`} value={item.status} onChange={e => setState(s => updateRequirement(s, item.id, { status: e.target.value as RequirementStatus }))}>{REQUIREMENT_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}</select></td>
      <td>{item.docId ? <Source onClick={() => openSource(item)}>Page {item.page}</Source> : <small>Added by hand</small>}
        {canRemove(item) && <button className="ui-icon-btn rfp-req-remove" aria-label={`Remove ${item.text}`} title="Remove" onClick={() => setState(s => removeRequirement(s, item.id))}><Trash2 size={14}/></button>}</td>
    </tr>; })}
  </tbody></table>{section.items.length > shownRows(section.key) && <div className="rfp-req-more"><Button onClick={() => setShown(s => ({ ...s, [section.key]: shownRows(section.key) + ROWS_STEP }))}>Show {Math.min(ROWS_STEP, section.items.length - shownRows(section.key))} more of {section.items.length - shownRows(section.key)}</Button></div>}</div>;

  return <>
    <PageHeader eyebrow="PROJECT REQUIREMENTS" title="RFP requirements" description="Everything the RFP and its addenda ask for: pre-award, what it takes to win the job and whose ball is in court; post-award, what each phase requires." actions={<>
      <ExportButton onClick={() => exportRows(`${project.name} RFP requirements.csv`, requirementRows(state.items, dates))}/>
      <Button variant="primary" onClick={() => setAdding(true)}><Plus size={16}/>Add requirement</Button>
    </>}/>
    {!ready ? <p role="status">Loading the project's files…</p>
      : !files.length && !state.items.length ? <Empty title="No RFP yet" description="Upload the RFP or invitation to bid, and any addenda, to the RFP folder in Project files. The AI lists what they require here." action={<Button variant="primary" onClick={() => navigate("documents")}><FileText size={15}/>Open Project files</Button>}/>
      : <div className="rfp-req">
        {files.length > 0 && <Panel title="Files read" subtitle="The newest version of each RFP and addendum. A new version is read when this page opens; what you recorded stays."><ul className="rfp-req-files">{files.map(file => {
          const reading = state.readings.find(r => r.docId === file.id), active = progress?.docId === file.id, count = state.items.filter(i => i.docId === file.id).length;
          return <li key={file.id}>
            <div><strong>{file.name}</strong><small>{active
              ? (progress.total ? `Read ${progress.done} of ${progress.total} pages…` : "Getting its pages…")
              : reading ? `${count} requirement${count === 1 ? "" : "s"} · read by ${aiName(reading.model)} on ${new Date(reading.at).toLocaleDateString("en-US")}${costNote(reading.cost ? ` · $${reading.cost.toFixed(2)}` : "")}` : "Not read yet"}</small>
              {reading && !active && reading.failedPages > 0 && <small className="error" role="alert">{reading.failedPages} page{reading.failedPages === 1 ? "" : "s"} could not be read. Read again to finish it.</small>}
              {reading && !active && reading.capped && <small>Only the first {readingLimit(reading)} pages are read.</small>}
              {failures[file.id] && !active && <small className="error" role="alert">{failures[file.id]}</small>}</div>
            <Button disabled={!!progress} onClick={() => void read(file)}>{active ? <><Sparkles size={15}/>Reading…</> : <><RefreshCw size={15}/>{reading ? "Read again" : "Read with AI"}</>}</Button>
          </li>;
        })}</ul></Panel>}
        {state.items.length > 0 && <Stats items={[
          { label: "Open", value: summary.open, detail: `of ${summary.total} requirements · ${summary.done} done${summary.na ? ` · ${summary.na} not applicable` : ""}`, tone: summary.open ? "orange" : "" },
          ...summary.departments.map(d => ({ label: d.department, value: d.open, detail: `pre-award open of ${d.total}` })),
          ...summary.stages.filter(s => s.stage !== "pre-award" && s.total).map(s => ({ label: STAGE_LABELS[s.stage], value: s.open, detail: `open of ${s.total}` })),
          ...(summary.overdue ? [{ label: "Past due", value: summary.overdue, detail: "open, with a date gone by", tone: "red" }] : []),
          ...(summary.missing ? [{ label: "No longer found", value: summary.missing, detail: "check them against the latest file", tone: "yellow" }] : []),
        ]}/>}
        {state.items.length > 0 && <div className="rfp-req-filters">
          <SearchBox value={query} onChange={setQuery} placeholder="Search requirements…"/>
          <label className="ui-field">Show<select value={place} onChange={e => setPlace(e.target.value)}><option value="">Everything</option>{PLACEMENT_CHOICES.map(c => c.stage === "other" ? <option key="other" value="other">Other</option> : <optgroup key={c.stage} label={STAGE_LABELS[c.stage]}><option value={c.stage}>All {STAGE_LABELS[c.stage].toLowerCase()}</option>{c.options.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</optgroup>)}</select></label>
          <label className="ui-field">Status<select value={status} onChange={e => setStatus(e.target.value as RequirementFilter["status"])}><option value="">All</option>{REQUIREMENT_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}<option value="missing">No longer found</option></select></label>
        </div>}
        {state.items.length > 0 && !sections.length && <Empty title="Nothing matches" description="Try another word, group or status."/>}
        {sections.filter(s => s.stage === "pre-award").map(section => <Panel key={section.key} title="Pre-award" subtitle={`Everything needed to win the job, with the department whose ball is in court · ${section.open} open of ${section.items.length}`}>{table(section)}</Panel>)}
        {postAward.length > 0 && <div className="rfp-req-stage">
          <h2>Post-award</h2>
          <ol className="rfp-req-phases" aria-label="Post-award phases, in order">{PHASES.map(phase => { const section = postAward.find(s => s.title === phase), count = section?.items.length ?? 0; return <li key={phase} className={count ? "" : "empty"}>{section ? <button type="button" onClick={() => goToPhase(section.key)}>{phase}<small>{count} requirement{count === 1 ? "" : "s"}</small></button> : <>{phase}<small>0 requirements</small></>}</li>; })}</ol>
        </div>}
        {postAward.map(section => { const number = PHASES.indexOf(section.title as (typeof PHASES)[number]) + 1, open = openPhases.has(section.key);
          return <details key={section.key} className="rfp-req-phase" open={open} ref={el => { if (el) phaseRefs.current.set(section.key, el); else phaseRefs.current.delete(section.key); }} onToggle={e => { const now = (e.currentTarget as HTMLDetailsElement).open; if (now !== open) togglePhase(section.key, now); }}>
            <summary><span className="rfp-req-phase-number">{number > 0 ? number : ""}</span><span className="rfp-req-phase-title"><strong>{section.title}</strong><small>Post-award · {section.open} open of {section.items.length}</small></span><ChevronDown size={18} aria-hidden="true"/></summary>
            {open && table(section)}
          </details>; })}
        {sections.filter(s => s.stage === "other").map(section => <Panel key={section.key} title="Other" subtitle={`Neither pre-award nor tied to a phase: move a line to where it belongs · ${section.open} open of ${section.items.length}`}>{table(section)}</Panel>)}
      </div>}
    {moving && <MoveRequirement item={moving} onClose={() => setMoving(null)} onMove={key => { move(moving, key); setMoving(null); }}/>}
    {adding && <AddRequirement onClose={() => setAdding(false)} onAdd={input => { setState(addRequirement(state, input)); setAdding(false); notify("Requirement added."); }}/>}
    {source && <Modal title="RFP source" subtitle={`Page ${source.page} · ${source.doc.name}`} wide onClose={() => setSource(null)}><blockquote>{source.item.quote}</blockquote><StoredDocumentViewer doc={source.doc} page={source.page} highlight={source.page === source.item.page ? source.item.quote : undefined} onPageChange={page => setSource(s => s && { ...s, page })}/></Modal>}
  </>;
}

const ROWS_STEP = 50;

/**
 * One choice for where a line goes: a pre-award department, a post-award phase, or Other. In a table (`stage`), the column
 * lists only that table's own choices: Ball in court only departments, Phase only phases (Marcel, 6 and 7 Dec: "it should
 * remain ball in court"). A line goes to another stage with the Move button beside it (MoveRequirement).
 */
function PlacementSelect({ value, onChange, label, className, auto, stage }: { value: string; onChange: (key: string) => void; label?: string; className?: string; auto?: string; stage?: RequirementStage }) {
  const own = stage && stage !== "other" ? PLACEMENT_CHOICES.find(c => c.stage === stage) : undefined;
  if (own) return <select className={className} aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
    {own.options.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
  </select>;
  return <select className={className} aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
    {auto !== undefined && <option value="">{auto}</option>}
    {PLACEMENT_CHOICES.map(c => c.stage === "other" ? <option key="other" value="other">Other</option> : <optgroup key={c.stage} label={c.label}>{c.options.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</optgroup>)}
  </select>;
}

/** Moves a line to another stage: a pre-award department, a post-award phase or Other. */
function MoveRequirement({ item, onMove, onClose }: { item: RfpRequirement; onMove: (key: string) => void; onClose: () => void }) {
  const [place, setPlace] = useState(placementKey(placementOf(item)));
  return <Modal title="Move to another stage" subtitle={item.text} onClose={onClose}>
    <label className="ui-field">Ball in court or phase<PlacementSelect value={place} onChange={setPlace}/></label>
    <div className="intel-dialog-actions"><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={place === placementKey(placementOf(item))} onClick={() => onMove(place)}><ArrowRightLeft size={15}/>Move</Button></div>
  </Modal>;
}

function AddRequirement({ onAdd, onClose }: { onAdd: (input: { text: string; group: RequirementGroup; placement: Placement | null; due: string | null }) => void; onClose: () => void }) {
  const [text, setText] = useState(""), [group, setGroup] = useState<RequirementGroup>(REQUIREMENT_GROUPS[0]), [place, setPlace] = useState(""), [due, setDue] = useState(""), [error, setError] = useState("");
  return <Modal title="Add a requirement" subtitle="Anything the job requires that isn't on the list." onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); try { onAdd({ text, group, placement: parsePlacementKey(place), due: due || null }); } catch (failure) { setError(failure instanceof Error ? failure.message : "The requirement could not be added."); } }}>
      <div className="ui-form-grid">
        <label className="ui-field full">Requirement<textarea value={text} onChange={e => setText(e.target.value)} rows={3} maxLength={300}/></label>
        <label className="ui-field">Category<select value={group} onChange={e => setGroup(e.target.value as RequirementGroup)}>{REQUIREMENT_GROUPS.map(g => <option key={g}>{g}</option>)}</select></label>
        <label className="ui-field">Ball in court or phase<PlacementSelect value={place} onChange={setPlace} auto="Place it by its words"/></label>
        <label className="ui-field">Due<input type="date" value={due} onChange={e => setDue(e.target.value)}/></label>
      </div>
      {error && <p className="rfp-req-error" role="alert">{error}</p>}
      <div className="ui-form-actions"><Button type="submit" variant="primary">Add requirement</Button></div>
    </form>
  </Modal>;
}

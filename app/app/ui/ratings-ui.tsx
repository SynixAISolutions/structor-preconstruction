"use client";

import { useMemo, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, Plus, Star, Trash2 } from "lucide-react";
import {
  DEFAULT_CRITERIA, EMPTY_RATINGS, RatingError, SCALE, activeCriteria, rate, ratingSummary, removeRating, saveCriteria, scorecard, scorecards,
  type RatingCriterion, type RatingsState, type Scorecard,
} from "../../lib/ratings";
import { initialBidders, type Bidder } from "../../lib/data/commercial";
import { REMOVED_COMPANIES_KEY, withStartingCompanies } from "../../lib/directory";
import type { Project } from "../../lib/projects";
import { canSave } from "../../lib/roles";
import { useLocalDraft } from "../../lib/use-local-draft";
import { CURRENT_USER as actor, useMe } from "../../lib/current-user";
import { Badge, Button, Empty, Modal, PageHeader, Panel, Stats, type ViewProps } from "./shared";
import "./ratings.css";

/** The organization's rating criteria and ratings (lib/ratings), in every project. */
export function useRatings() {
  const [criteria, setCriteria] = useLocalDraft<RatingCriterion[]>("rating-criteria", DEFAULT_CRITERIA);
  const [state, setState] = useLocalDraft<RatingsState>("subcontractor-ratings", EMPTY_RATINGS);
  return { criteria, setCriteria, state, setState };
}

/** A score out of 5 as stars, filled to the score. */
export function Stars({ value, size = 14 }: { value: number | null; size?: number }) {
  const width = value === null ? 0 : Math.max(0, Math.min(1, value / SCALE)) * 100;
  return <span className="rating-stars-show" aria-label={value === null ? "Not scored" : `${value} of ${SCALE}`}>
    <span className="rating-stars-row">{Array.from({ length: SCALE }, (_, i) => <Star key={i} size={size}/>)}</span>
    <span className="rating-stars-row filled" style={{ width: `${width}%` }}>{Array.from({ length: SCALE }, (_, i) => <Star key={i} size={size}/>)}</span>
  </span>;
}

/** Choosing a score: 1 to 5 stars, or none. */
function StarPicker({ value, onChange, label }: { value: number | null; onChange: (value: number | null) => void; label: string }) {
  return <span className="rating-picker" role="radiogroup" aria-label={label}>
    {Array.from({ length: SCALE }, (_, i) => i + 1).map(n => <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of ${SCALE}`}
      className={value !== null && n <= value ? "on" : ""} onClick={() => onChange(value === n ? null : n)}><Star size={20}/></button>)}
    <small>{value === null ? "Not scored" : `${value} of ${SCALE}`}</small>
  </span>;
}

type Draft = { companyId: string; projectId: string; trade: string; scores: Record<string, number | null>; note: string };

/** Rating one company for one job. */
export function RateDialog({ directory, projects, criteria, state, setState, start, onClose, onSaved }: {
  directory: Bidder[]; projects: Pick<Project, "id" | "name">[]; criteria: RatingCriterion[];
  /** The ratings as the screen holds them, so the screen shows the new one at once. */
  state: RatingsState; setState: (next: RatingsState) => void;
  start: { companyId?: string; projectId?: string; trade?: string };
  onClose: () => void; onSaved: (message: string) => void;
}) {
  const company0 = directory.find(c => c.id === start.companyId);
  const earlier = state.ratings.find(r => r.companyId === start.companyId && r.projectId === start.projectId && r.by === actor && (!start.trade || r.trade.toLowerCase() === start.trade.toLowerCase()));
  const [draft, setDraft] = useState<Draft>({
    companyId: start.companyId ?? "", projectId: start.projectId ?? projects[0]?.id ?? "", trade: earlier?.trade ?? start.trade ?? company0?.trade ?? "",
    scores: Object.fromEntries(activeCriteria(criteria).map(c => [c.id, earlier?.scores[c.id] ?? null])), note: earlier?.note ?? "",
  });
  const [error, setError] = useState("");
  const company = directory.find(c => c.id === draft.companyId);
  const project = projects.find(p => p.id === draft.projectId);
  function save() {
    try {
      const next = rate(state, criteria, { companyId: draft.companyId, company: company?.company ?? "", projectId: draft.projectId, projectName: project?.name ?? "", trade: draft.trade, scores: draft.scores, note: draft.note }, actor);
      setState(next);
      onSaved(`${company?.company} rated for ${draft.trade} on ${project?.name}.`);
      onClose();
    } catch (e) { if (e instanceof RatingError) setError(e.message); else throw e; }
  }
  // The two placeholder companies every trade starts with (lib/data/commercial) go last.
  const sorted = [...directory].sort((a, b) => Number(a.id.startsWith("sample-")) - Number(b.id.startsWith("sample-")) || a.company.localeCompare(b.company));
  return <Modal title={earlier ? "Change your rating" : "Rate a subcontractor"} subtitle="Score what you saw on this job; leave a criterion unscored if you can't judge it." onClose={onClose}>
    <div className="rating-form">
      <label className="ui-field"><span>Subcontractor</span>
        <select value={draft.companyId} onChange={event => { const id = event.target.value, c = directory.find(x => x.id === id); setDraft(d => ({ ...d, companyId: id, trade: d.trade || c?.trade || "" })); }}>
          <option value="">Choose a company…</option>
          {sorted.map(c => <option key={c.id} value={c.id}>{c.company}{c.trade ? ` · ${c.trade}` : ""}</option>)}
        </select></label>
      <div className="rating-form-row">
        <label className="ui-field"><span>Project</span>
          <select value={draft.projectId} onChange={event => { const id = event.target.value; setDraft(d => ({ ...d, projectId: id })); }}>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
        <label className="ui-field"><span>Trade</span><input value={draft.trade} onChange={event => { const trade = event.target.value; setDraft(d => ({ ...d, trade })); }} placeholder="Drywall"/></label>
      </div>
      <div className="rating-form-scores">
        {activeCriteria(criteria).map(c => <div key={c.id}>
          <span><strong>{c.name}</strong>{c.description && <small>{c.description}</small>}</span>
          <StarPicker label={c.name} value={draft.scores[c.id] ?? null} onChange={value => setDraft(d => ({ ...d, scores: { ...d.scores, [c.id]: value } }))}/>
        </div>)}
      </div>
      <label className="ui-field"><span>Note</span><textarea rows={3} value={draft.note} onChange={event => { const note = event.target.value; setDraft(d => ({ ...d, note })); }} placeholder="What went well, what didn't: the record the next estimator reads."/></label>
      {error && <p className="rating-error" role="alert">{error}</p>}
      <div className="rating-form-foot"><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>{earlier ? "Save the change" : "Save the rating"}</Button></div>
    </div>
  </Modal>;
}

/** "Rate Capitol Drywall" on an executed subcontract, with the company's score so far. */
export function RateCompanyButton({ companyId, company, project, trade, notify }: { companyId: string; company: string; project: Pick<Project, "id" | "name">; trade: string; notify: (message: string) => void }) {
  const { criteria, state, setState } = useRatings();
  const [saved] = useLocalDraft<Bidder[]>("directory", initialBidders);
  const [removed] = useLocalDraft<string[]>(REMOVED_COMPANIES_KEY, []);
  const [open, setOpen] = useState(false);
  const directory = withStartingCompanies(saved, removed);
  const listed = directory.some(c => c.id === companyId) ? directory : [...directory, { id: companyId, company, name: "", email: "", trade, location: "", status: "" }];
  const card = scorecard(state.ratings, criteria, companyId);
  return <>
    <Button onClick={() => setOpen(true)}><Star size={15}/>Rate {company}{card?.overall != null ? ` (${card.overall})` : ""}</Button>
    {open && <RateDialog directory={listed} projects={[project]} criteria={criteria} state={state} setState={setState} start={{ companyId, projectId: project.id, trade }} onClose={() => setOpen(false)} onSaved={notify}/>}
  </>;
}

type EditCriterion = { id?: string; name: string; description: string; weight: number };

/**
 * Subcontractor ratings (roadmap): each company's scorecard over the jobs it was rated on, against the company's own
 * criteria, which project managers and division leaders can change here.
 */
export function RatingsView({ navigate, notify, projects }: ViewProps & { projects: Project[] }) {
  const { criteria, setCriteria, state, setState } = useRatings();
  const [saved] = useLocalDraft<Bidder[]>("directory", initialBidders);
  const [removed] = useLocalDraft<string[]>(REMOVED_COMPANIES_KEY, []);
  const me = useMe();
  const role = me?.role ?? "team";
  const canRate = canSave(role, "subcontractor-ratings"), canEditCriteria = canSave(role, "rating-criteria");
  const directory = useMemo(() => withStartingCompanies(saved, removed), [saved, removed]);
  const cards = useMemo(() => scorecards(state.ratings, criteria), [state.ratings, criteria]);
  const active = activeCriteria(criteria);
  const [rating, setRating] = useState<{ companyId?: string; projectId?: string; trade?: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditCriterion[] | null>(null);
  const [error, setError] = useState("");
  const scored = cards.filter(c => c.overall !== null);
  const average = scored.length ? Math.round((scored.reduce((n, c) => n + (c.overall ?? 0), 0) / scored.length) * 10) / 10 : null;

  function saveEdited() {
    if (!editing) return;
    try { setCriteria(saveCriteria(criteria, editing, state)); setEditing(null); setError(""); notify("Rating criteria saved."); }
    catch (e) { if (e instanceof RatingError) setError(e.message); else throw e; }
  }

  return <div className="ratings-view">
    <PageHeader eyebrow="PARTNER NETWORK" title="Subcontractor ratings" description="How each subcontractor performed, job after job: scored on your company's criteria, with the notes the next estimator reads."
      actions={<>{canRate && <Button variant="primary" onClick={() => setRating({})}><Plus size={15}/>Rate a subcontractor</Button>}<Button onClick={() => navigate("bidders")}>Open directory<ArrowRight size={15}/></Button></>}/>
    <Stats items={[
      { label: "Companies rated", value: cards.length },
      { label: "Ratings", value: state.ratings.length },
      { label: "Average score", value: average === null ? "—" : `${average} of ${SCALE}` },
      { label: "Criteria", value: active.length, detail: criteria.length > active.length ? `${criteria.length - active.length} retired` : undefined },
    ]}/>

    <Panel title="Scorecards" subtitle="Each criterion averaged over the company's ratings, weighed into one score. Open a company for its ratings and notes.">
      {!cards.length ? <Empty title="No ratings yet" description="Rate a subcontractor after a job, or from its executed subcontract in Contracts. Ratings build the record across projects." action={canRate ? <Button variant="primary" onClick={() => setRating({})}><Plus size={15}/>Rate a subcontractor</Button> : undefined}/>
        : <div className="ui-table-wrap"><table className="ui-table ratings-table"><thead><tr><th>Company</th><th>Score</th>{active.map(c => <th key={c.id}>{c.name}</th>)}<th>Ratings</th><th>Last rated</th></tr></thead><tbody>
          {cards.map(card => <ScorecardRows key={card.companyId} card={card} active={active} open={openId === card.companyId} onToggle={() => setOpenId(openId === card.companyId ? null : card.companyId)}
            canRemove={rid => canEditCriteria || state.ratings.find(r => r.id === rid)?.by === actor}
            onRemove={rid => { setState(removeRating(state, rid)); notify("Rating removed."); }}
            onRateAgain={() => setRating({ companyId: card.companyId })}/>)}
        </tbody></table></div>}
    </Panel>

    <Panel title="Criteria" subtitle={`Scored 1 to ${SCALE}. The weight (1 to 3) says how much a criterion counts in the score. One taken out after it was used is retired: its old scores stay readable.`}
      action={canEditCriteria && !editing ? <Button onClick={() => { setEditing(active.map(c => ({ id: c.id, name: c.name, description: c.description, weight: c.weight }))); setError(""); }}>Edit the criteria</Button> : undefined}>
      {editing ? <div className="ratings-criteria-edit">
        {editing.map((c, i) => <div key={c.id ?? `new-${i}`} className="ratings-criterion-row">
          <input aria-label="Criterion" value={c.name} placeholder="Criterion" onChange={event => setEditing(editing.map((x, j) => j === i ? { ...x, name: event.target.value } : x))}/>
          <input aria-label="What it means" value={c.description} placeholder="What it means" onChange={event => setEditing(editing.map((x, j) => j === i ? { ...x, description: event.target.value } : x))}/>
          <select aria-label="Weight" value={c.weight} onChange={event => setEditing(editing.map((x, j) => j === i ? { ...x, weight: Number(event.target.value) } : x))}>
            <option value={1}>Weight 1</option><option value={2}>Weight 2</option><option value={3}>Weight 3</option>
          </select>
          <button className="ratings-remove" aria-label={`Take out ${c.name || "this criterion"}`} onClick={() => setEditing(editing.filter((_, j) => j !== i))}><Trash2 size={14}/></button>
        </div>)}
        {error && <p className="rating-error" role="alert">{error}</p>}
        <div className="rating-form-foot">
          <Button onClick={() => setEditing([...editing, { name: "", description: "", weight: 1 }])}><Plus size={15}/>Add a criterion</Button>
          <span/>
          <Button onClick={() => { setEditing(null); setError(""); }}>Cancel</Button><Button variant="primary" onClick={saveEdited}>Save the criteria</Button>
        </div>
      </div>
      : <ul className="ratings-criteria">{criteria.map(c => <li key={c.id} className={c.retired ? "retired" : ""}>
          <span><strong>{c.name}</strong>{c.description && <small>{c.description}</small>}</span>
          {c.retired ? <Badge>Retired</Badge> : <Badge tone="blue">Weight {c.weight}</Badge>}
        </li>)}</ul>}
    </Panel>

    {rating && <RateDialog directory={directory} projects={projects} criteria={criteria} state={state} setState={setState} start={rating} onClose={() => setRating(null)} onSaved={notify}/>}
  </div>;
}

function ScorecardRows({ card, active, open, onToggle, canRemove, onRemove, onRateAgain }: { card: Scorecard; active: RatingCriterion[]; open: boolean; onToggle: () => void; canRemove: (id: string) => boolean; onRemove: (id: string) => void; onRateAgain: () => void }) {
  const byId = new Map(card.criteria.map(s => [s.criterion.id, s]));
  return <>
    <tr className="ratings-row">
      <td><button className="ratings-open" aria-expanded={open} onClick={onToggle}>{open ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}<span><strong>{card.company}</strong><small>{card.trades.join(", ")}</small></span></button></td>
      <td><span className="ratings-score"><Stars value={card.overall}/><b>{card.overall ?? "—"}</b></span></td>
      {active.map(c => { const s = byId.get(c.id); return <td key={c.id}>{s?.average ?? "—"}{s && s.count > 0 && s.count < card.ratings.length ? <small> ({s.count})</small> : null}</td>; })}
      <td>{card.ratings.length}</td><td>{card.lastAt.slice(0, 10)}</td>
    </tr>
    {open && <tr className="ratings-detail"><td colSpan={4 + active.length}>
      <ul>{card.ratings.map(r => <li key={r.id}>
        <header><strong>{r.projectName}</strong><span>{r.trade} · {r.by} · {r.at.slice(0, 10)}</span>
          {canRemove(r.id) && <button className="ratings-remove" aria-label="Remove this rating" onClick={() => onRemove(r.id)}><Trash2 size={14}/></button>}</header>
        <div className="ratings-detail-scores">{card.criteria.filter(s => r.scores[s.criterion.id] !== undefined).map(s => <span key={s.criterion.id} className={s.criterion.retired ? "retired" : ""}>{s.criterion.name} <Stars value={r.scores[s.criterion.id]} size={12}/></span>)}</div>
        {r.note && <p>{r.note}</p>}
      </li>)}</ul>
      <Button onClick={onRateAgain}><Star size={15}/>Rate {card.company}</Button>
    </td></tr>}
  </>;
}

/** The company's score for its line in the directory, or nothing when it hasn't been rated. */
export function DirectoryRating({ companyId }: { companyId: string }) {
  const { criteria, state } = useRatings();
  const card = scorecard(state.ratings, criteria, companyId);
  if (!card || card.overall === null) return null;
  return <span className="ratings-chip" title={ratingSummary(card)}><Star size={12}/>{card.overall}</span>;
}

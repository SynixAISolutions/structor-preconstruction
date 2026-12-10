"use client";

import { useRef, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, Copy, Pencil, Plus, RefreshCw, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "./shared";
import { addGeneralLine, editGeneralLine, generalItems, generalStale, keepGeneral, removeGeneralLine, uncovered, type GeneralLine } from "../../lib/general-scope";
import { writeGeneralScope } from "../../lib/general-scope-client";
import type { Procurement, ScopeItem, TradePackage } from "../../lib/procurement";
import { displayDate } from "../../lib/format";
import { useScopeEvidence } from "../../lib/use-scope-evidence";
import type { Evidence } from "../../lib/scope-evidence";
import { OpenSourceButton, ScopeSourceModal } from "./package-scope-sources";
import "./general-scope.css";

/** One group of the detailed scope: a heading and the bid-form lines under it, or lines no heading holds. */
type Group = { id: string; text: string; index: string; line: GeneralLine | null; items: ScopeItem[]; total: number };

/**
 * A trade's detailed scope under its headings (Marcel, 4 Dec: two tabs instead of three, the detailed scope "like Wyre AI
 * does it"). Each line of the trade's general scope, which the AI writes grouped the way his bid forms read ("demolish
 * walls, floors, ceilings…"), is a heading; opening it lists the bid-form lines it covers, each with its own review
 * controls (`renderItem`). The lines for every trade come first and lines no heading covers yet last. The estimator can
 * reword, remove or add headings, or have them rewritten when the detailed lines change. Where the lines come from
 * (Danial, 19 Nov): each heading's source chip opens the drawings and pages of the lines under it.
 */
/** A tick box for a heading's lines: ticked when all are, half-ticked when some are. */
function HeadingTick({ ids, label, ticked, onTick }: { ids: string[]; label: string; ticked: ReadonlySet<string>; onTick: (ids: string[], on: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const count = ids.filter(id => ticked.has(id)).length;
  useEffect(() => { if (ref.current) ref.current.indeterminate = count > 0 && count < ids.length; }, [count, ids.length]);
  return <input ref={ref} type="checkbox" className="proc-tick" aria-label={label} title={label} checked={count > 0 && count === ids.length} onChange={e => onTick(ids, e.target.checked)}/>;
}

export function ScopeHeadings({ projectId, state, pkg, run, by, notify, items, query, renderItem, top, ticked, onTick }: {
  projectId: string; state: Procurement; pkg: TradePackage; run: (action: (current: Procurement) => Procurement) => unknown; by: string; notify: (message: string) => void;
  /** The bid form's lines to show, the search already applied. */
  items: ScopeItem[]; query: string;
  /** One bid-form line with its controls; `label` numbers it under its heading ("03.2"). */
  renderItem: (item: ScopeItem, label: string) => ReactNode;
  /** What goes above the headings: the AI's proposals still waiting for a decision. */
  top?: ReactNode;
  /** Lines ticked to place or move together; a heading's tick box ticks every line under it (Marcel, 7 Dec). */
  ticked?: ReadonlySet<string>; onTick?: (ids: string[], on: boolean) => void;
}) {
  const [busy, setBusy] = useState(false), [open, setOpen] = useState<string[]>([]), [editing, setEditing] = useState<string | null>(null), [adding, setAdding] = useState(false);
  const general = pkg.general;
  const all = generalItems(state, pkg.id);
  const byId = new Map(all.map(i => [i.id, i]));
  const missing = general ? uncovered(state, pkg) : [];
  const stale = generalStale(state, pkg);
  const evidenceOf = useScopeEvidence();
  const [opened, setOpened] = useState<{ title: string; evidence: Evidence[]; index: number } | null>(null);
  const lineEvidence = (members: string[]) => [...new Map(members.map(id => byId.get(id)).filter(Boolean).flatMap(item => evidenceOf(item!)).map(e => [e.key, e])).values()];
  // Trades read before general scopes existed (Whittier's): every one still without headings, written one after another.
  const waiting = state.packages.filter(p => !p.general && generalItems(state, p.id).length);
  const [allBusy, setAllBusy] = useState("");
  async function writeAll() {
    let written = 0;
    for (const [n, p] of waiting.entries()) {
      setAllBusy(`Writing ${n + 1} of ${waiting.length}: ${p.name}…`);
      try { await writeGeneralScope(projectId, p.id, by); written++; } catch { /* a trade that fails keeps its button */ }
    }
    setAllBusy("");
    notify(`Headings written for ${written} of ${waiting.length} trade${waiting.length === 1 ? "" : "s"}.`);
  }
  const everyTradeButton = waiting.length > 1 ? <Button disabled={!!allBusy || busy} onClick={() => void writeAll()}><Sparkles size={14}/>{allBusy || `Write for every trade (${waiting.length})`}</Button> : null;

  async function write() {
    setBusy(true);
    try { const lines = await writeGeneralScope(projectId, pkg.id, by); notify(`${pkg.name}: detailed scope grouped under ${lines} heading${lines === 1 ? "" : "s"}.`); }
    catch (error) { notify(error instanceof Error ? error.message : "The headings couldn't be written. Try again."); }
    finally { setBusy(false); }
  }
  const act = (action: (current: Procurement) => Procurement, done?: string) => {
    try { run(action); if (done) notify(done); return true; }
    catch (error) { notify(error instanceof Error ? error.message : "That couldn't be saved."); return false; }
  };
  function saveLine(event: FormEvent<HTMLFormElement>, lineId: string | null) {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get("text") ?? "");
    if (lineId ? act(s => editGeneralLine(s, pkg.id, lineId, text)) : act(s => addGeneralLine(s, pkg.id, text), "Heading added.")) { setEditing(null); setAdding(false); }
  }
  async function copy() {
    if (!general) return;
    try { await navigator.clipboard.writeText([`${pkg.name}${pkg.code ? ` (${pkg.code})` : ""}`, ...general.lines.map(l => `- ${l.text}`)].join("\n")); notify("Headings copied."); }
    catch { notify("Copy couldn't reach the clipboard."); }
  }

  // The groups, in order: the lines for every trade, the headings, then lines no heading holds yet.
  const words = query.trim().toLowerCase(), searching = !!words;
  const shown = new Set(items.map(i => i.id));
  const held = new Set(general?.lines.flatMap(l => l.members) ?? []);
  const groups: Group[] = [];
  const everyTrade = items.filter(i => i.allTrades);
  if (everyTrade.length) groups.push({ id: "every-trade", text: "Applies to every trade", index: "··", line: null, items: everyTrade, total: state.scopes.filter(s => s.allTrades).length });
  for (const [n, line] of (general?.lines ?? []).entries()) {
    const members = line.members.map(id => byId.get(id)).filter((i): i is ScopeItem => !!i);
    const matching = members.filter(i => shown.has(i.id));
    const named = searching && line.text.toLowerCase().includes(words);
    // While searching, a heading shows when its own words or one of its lines match.
    if (searching && !matching.length && !named) continue;
    groups.push({ id: line.id, text: line.text, index: String(n + 1).padStart(2, "0"), line, items: named ? members : matching, total: members.length });
  }
  const loose = items.filter(i => !i.allTrades && !held.has(i.id));
  if (loose.length) groups.push({ id: "not-grouped", text: general ? "Not under a heading yet" : "Detailed lines", index: "··", line: null, items: loose, total: all.filter(i => !held.has(i.id)).length });

  // Headings open one at a time like Wyre's; a search opens every group it finds something in, and with no headings
  // yet the one group of lines is open.
  const isOpen = (g: Group) => searching || open.includes(g.id) || (!general && g.id === "not-grouped");
  const allOpen = groups.length > 0 && groups.every(isOpen);
  const toggle = (id: string) => setOpen(o => o.includes(id) ? o.filter(x => x !== id) : [...o, id]);
  const count = (g: Group) => searching && g.items.length !== g.total ? `${g.items.length} of ${g.total}` : `${g.total} line${g.total === 1 ? "" : "s"}`;

  return <div className="general-scope scope-headings">
    <div className="general-scope-head">
      <span>{general
        ? `${general.lines.length} heading${general.lines.length === 1 ? "" : "s"} covering ${all.length - missing.length} of ${all.length} detailed lines · written ${displayDate(general.at.slice(0, 10))}${general.by ? ` by ${general.by}` : ""}`
        : `${all.length} detailed line${all.length === 1 ? "" : "s"}, not grouped under headings yet`}</span>
      <span className="general-scope-actions">{everyTradeButton}
        {general && !searching && groups.length > 1 && <Button onClick={() => setOpen(allOpen ? [] : groups.map(g => g.id))}>{allOpen ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}{allOpen ? "Close all" : "Open all"}</Button>}
        {general && <Button onClick={() => void copy()}><Copy size={14}/>Copy headings</Button>}
        {all.length > 0 && <Button variant={general ? undefined : "primary"} disabled={busy || !!allBusy} onClick={() => void write()}>{general ? <RefreshCw size={14}/> : <Sparkles size={14}/>}{busy ? "Writing…" : general ? "Rewrite headings" : "Group under headings"}</Button>}</span>
    </div>
    {!general && all.length > 0 && <p className="scope-headings-note">Structor AI groups this trade&apos;s lines under a few headings, the way your bid forms read, so subcontractors get general scope language with the detail under it.</p>}
    {general && missing.length > 0 && <p className="general-scope-stale" role="status">{missing.length} detailed line{missing.length === 1 ? " isn't" : "s aren't"} under a heading{stale ? ": the detailed scope changed since the headings were written" : ""}. Rewrite the headings to include {missing.length === 1 ? "it" : "them"}.</p>}
    {general && stale && !missing.length && <p className="general-scope-stale" role="status">Lines were merged, edited or removed since the headings were written; every line is still under a heading. Rewrite the headings if their wording should change, or <button type="button" className="general-scope-keep" onClick={() => { const message = run(current => keepGeneral(current, pkg.id, by)); notify(typeof message === "string" && message ? message : "Headings kept for the detailed scope as it is now."); }}>keep these headings</button>.</p>}
    {top}
    {groups.length > 0 && <ol className="general-scope-lines scope-heading-list" role="list">{groups.map(g => {
      const expanded = isOpen(g), evidence = g.line ? lineEvidence(g.line.members) : [];
      return <li key={g.id} className={g.line ? "scope-heading" : "scope-heading scope-heading-other"}>
        <span className="general-scope-index" aria-hidden="true">{g.index}</span>
        <div className="scope-heading-body">
          {g.line && editing === g.line.id
            ? <form className="general-scope-edit" onSubmit={e => saveLine(e, g.line!.id)}><input name="text" autoFocus defaultValue={g.line.text} maxLength={400} aria-label="Heading"/><button type="submit" className="ui-icon-btn" aria-label="Save heading"><Check size={14}/></button><button type="button" className="ui-icon-btn" aria-label="Cancel" onClick={() => setEditing(null)}><X size={14}/></button></form>
            : <div className="general-scope-line">
              {ticked && onTick && g.items.length > 0 && <HeadingTick ids={g.items.map(i => i.id)} label={`Tick every line under ${g.text}`} ticked={ticked} onTick={onTick}/>}
              <button type="button" className="scope-heading-toggle" aria-expanded={expanded} disabled={searching} onClick={() => toggle(g.id)}>
                {expanded ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}
                <span className="general-scope-text">{g.text}{g.line?.edited && <small> · edited</small>}</span>
                <span className="scope-heading-count">{count(g)}</span>
              </button>
              {g.line && <span className="general-scope-line-actions"><OpenSourceButton evidence={evidence} onOpen={index => setOpened({ title: g.text, evidence, index })}/>
                <button type="button" className="ui-icon-btn" aria-label={`Edit heading: ${g.text}`} onClick={() => setEditing(g.line!.id)}><Pencil size={13}/></button>
                <button type="button" className="ui-icon-btn general-scope-remove" aria-label={`Remove heading: ${g.text}`} onClick={() => act(s => removeGeneralLine(s, pkg.id, g.line!.id), "Heading removed. Its lines are now under Not under a heading yet.")}><Trash2 size={13}/></button></span>}
            </div>}
          {expanded && <div className="scope-heading-items proc-scope-list">{g.items.length
            ? g.items.map((item, k) => renderItem(item, g.line ? `${g.index}.${k + 1}` : String(k + 1).padStart(2, "0")))
            : <p className="scope-heading-empty">No detailed lines under this heading yet.</p>}</div>}
        </div>
      </li>;
    })}</ol>}
    {general && (adding
      ? <form className="general-scope-edit" onSubmit={e => saveLine(e, null)}><input name="text" autoFocus maxLength={400} placeholder="e.g. Temporary protection of adjacent finishes" aria-label="New heading"/><button type="submit" className="ui-icon-btn" aria-label="Add heading"><Check size={14}/></button><button type="button" className="ui-icon-btn" aria-label="Cancel" onClick={() => setAdding(false)}><X size={14}/></button></form>
      : <Button onClick={() => setAdding(true)}><Plus size={14}/>Add a heading</Button>)}
    {opened && <ScopeSourceModal title={opened.title} evidence={opened.evidence} index={opened.index} onClose={() => setOpened(null)}/>}
  </div>;
}

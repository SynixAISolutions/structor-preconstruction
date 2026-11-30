"use client";

import { useState } from "react";
import { Check, ChevronDown, ChevronRight, LocateFixed, RotateCcw, ScanSearch, Square, X } from "lucide-react";
import type { Screen } from "../../lib/screens";
import { useProjectDocuments } from "../../lib/project-files-client";
import { useActiveProject } from "../../lib/project-scope";
import { FAMILY_NAMES, LIKELY, TAG_FAMILIES, VIEW_NAMES, familyTotals, reviewTags, type TagFamily, type TagQuantity, type TagReview, type TagRow, type TagSheetHits } from "../../lib/tag-search";
import { searchTags, showOnDrawings, stopTagSearch, tagSearchKey, useTagSearch, useTagSearchRun } from "../../lib/tag-search-client";
import { Badge, Button, Empty, Panel, SearchBox, Stats } from "./shared";
import "./tag-search.css";

// Wall, door and window tags on every sheet (Danial, 27 Nov; lib/tag-search): each code the project's legends and schedules
// define, the sheets it is printed on and how often, for a person to confirm or reject hit by hit or a sheet at a time. Each
// sheet opens in Drawing Flip with the code marked. Confirmed door and window counts are offered as quantities in the trade's
// detailed takeoff (TagCountOffers). Free: the search reads the sheets in this browser, with no AI.

const actor = "Marcel Khoury";
const kindOf = (r: TagRow) => r.family === "door" ? (r.kind === "mark" ? "Door mark" : "Door type") : r.family === "window" ? "Window type" : "Wall type";
const level = (c: number) => c >= 0.75 ? { label: "High", tone: "green" } : c >= LIKELY ? { label: "Medium", tone: "amber" } : { label: "Low", tone: "orange" };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const printed = (s: TagSheetHits) => [...new Set(s.hits.map(h => h.text))];

type Review = (ids: string[], status: TagReview["status"] | null, message: string) => void;
type Show = (sheet: string, codes: string[]) => void;

/** One sheet's hits of a code: open it in Drawing Flip, confirm the likely ones or reject the rest, or each on its own. */
function SheetHits({ sheet: s, reviews, review, show }: { sheet: TagSheetHits; reviews: Record<string, TagReview>; review: Review; show: Show }) {
  const likely = s.hits.filter(h => !reviews[h.id] && h.confidence >= LIKELY).map(h => h.id);
  const unchecked = s.hits.filter(h => !reviews[h.id]).map(h => h.id);
  return <section className="tags-sheet-hits">
    <header>
      <button type="button" className="tags-open" title="Open this sheet in Drawing Flip" onClick={() => show(s.sheet, printed(s))}><LocateFixed size={13}/>{s.sheet}</button>
      <span className="tags-title">{s.title || "Untitled sheet"}</span>
      <Badge tone={s.counted ? "blue" : "neutral"}>{VIEW_NAMES[s.view]}{s.counted ? "" : " · not counted"}</Badge>
      <span className="tags-actions">
        <Button disabled={!likely.length} onClick={() => review(likely, "confirmed", `${plural(likely.length, "hit")} confirmed on ${s.sheet}.`)}><Check size={13}/>Confirm likely{likely.length ? ` (${likely.length})` : ""}</Button>
        <Button disabled={!unchecked.length} onClick={() => review(unchecked, "rejected", `${plural(unchecked.length, "hit")} rejected on ${s.sheet}.`)}><X size={13}/>Reject unchecked{unchecked.length ? ` (${unchecked.length})` : ""}</Button>
      </span>
    </header>
    <ul>{s.hits.map(h => {
      const r = reviews[h.id];
      return <li key={h.id} className={r ? `tags-${r.status}` : ""}>
        <span className="tags-hit"><b>{h.text}</b>{h.symbol && h.symbol !== "none" ? ` in a ${h.symbol}` : ""} · {h.pt} pt · {Math.round(h.confidence * 100)}%</span>
        {h.notes.length > 0 && <small>{h.notes.join(" · ")}</small>}
        <span className="tags-hit-actions">{r
          ? <><em>{r.status === "confirmed" ? "Confirmed" : "Rejected"} by {r.by}</em><button type="button" onClick={() => review([h.id], null, `${h.text} on ${s.sheet} is back to check.`)}><RotateCcw size={12}/>Undo</button></>
          : <><button type="button" onClick={() => review([h.id], "confirmed", `${h.text} on ${s.sheet} confirmed.`)}><Check size={12}/>Confirm</button><button type="button" onClick={() => review([h.id], "rejected", `${h.text} on ${s.sheet} rejected.`)}><X size={12}/>Reject</button></>}</span>
      </li>;
    })}</ul>
  </section>;
}

function CodeRow({ row, open, onToggle, reviews, review, show }: { row: TagRow; open: boolean; onToggle: () => void; reviews: Record<string, TagReview>; review: Review; show: Show }) {
  const best = level(row.best);
  // Every sheet's likely hits of this code at once (2626, 30 Nov: Type 1 alone had 354 hits on 36 sheets to check).
  const likely = row.sheets.flatMap(s => s.hits.filter(h => !reviews[h.id] && h.confidence >= LIKELY).map(h => h.id));
  return <>
    <tr className={open ? "tags-row-open" : ""}>
      <th scope="row">
        <button type="button" className="tags-code" aria-expanded={open} disabled={!row.sheets.length} onClick={onToggle}>{open ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}<strong>{row.code}</strong></button>
        <small>{kindOf(row)}{row.what ? ` · ${row.what}` : ""}</small>
        {row.definedOn && <button type="button" className="tags-defined" onClick={() => show(row.definedOn, [row.code])}>Defined on {row.definedOn}</button>}
      </th>
      <td>{row.sheets.length
        ? <span className="tags-sheets">{row.sheets.slice(0, 6).map(s => <button type="button" key={s.sheet} className={s.counted ? "" : "muted"} title={`${s.title} · ${VIEW_NAMES[s.view]}${s.counted ? "" : " · not counted"}`} onClick={() => show(s.sheet, printed(s))}>{s.sheet}</button>)}{row.sheets.length > 6 && <small>+{row.sheets.length - 6}</small>}</span>
        : <span className="tags-muted">Not found on any sheet</span>}</td>
      <td className="tags-count">{row.basis === "sheets" ? <strong>{plural(row.found, "sheet")}</strong> : <><strong>{row.found}</strong> on {row.basis}</>}{row.confirmed > 0 && <small>{row.confirmed} confirmed</small>}</td>
      <td>{row.sheets.length > 0 && <Badge tone={best.tone}>{best.label}</Badge>}{row.open > 0 && <small>{row.open} to check</small>}{likely.length > 0 && <button type="button" className="tags-confirm-code" onClick={() => review(likely, "confirmed", `${plural(likely.length, "hit")} of ${row.code} confirmed on ${plural(row.sheets.length, "sheet")}.`)}><Check size={12}/>Confirm likely ({likely.length})</button>}</td>
    </tr>
    {open && <tr className="tags-detail"><td colSpan={4}>{row.sheets.map(s => <SheetHits key={s.sheet} sheet={s} reviews={reviews} review={review} show={show}/>)}</td></tr>}
  </>;
}

/**
 * The review of the project's tag search: start or repeat the search, then each family's codes with the sheets they are on.
 * `family`: the tab it opens on (lib/tag-search familyForTrade for the trade on screen).
 */
export function TagSearch({ family: first, navigate, notify }: { family?: TagFamily | null; navigate: (screen: Screen) => void; notify: (message: string) => void }) {
  const projectId = useActiveProject();
  const { documents, ready } = useProjectDocuments();
  const { state, setState, rows } = useTagSearch();
  const run = useTagSearchRun();
  const [family, setFamily] = useState<TagFamily>(first ?? "door");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const result = state.result, running = run.running && run.projectId === projectId;
  const stale = !!result && ready && result.key !== tagSearchKey(documents);
  const shown = rows.filter(r => r.family === family && (!onlyOpen || r.open > 0) && `${r.code} ${r.what} ${r.sheets.map(s => s.sheet).join(" ")}`.toLowerCase().includes(query.trim().toLowerCase()));
  const review: Review = (ids, status, message) => { if (!ids.length) return; setState(current => reviewTags(current, ids, status, actor)); notify(message); };
  const show: Show = (sheet, codes) => { showOnDrawings(sheet, codes); navigate("drawing-flip"); };
  const start = () => { void searchTags(projectId, documents); };
  // One search at a time in a tab: another project's holds this one until it ends.
  const searchButton = <Button variant="primary" disabled={!ready || run.running} onClick={start}><ScanSearch size={15}/>{result ? "Search again" : "Search every sheet"}</Button>;
  return <Panel className="tags" title="Wall, door and window tags" subtitle="Every sheet searched for the codes in your legends and schedules, each checked against its symbol and print size. Nothing counts toward a takeoff until you confirm it." action={running ? <Button onClick={stopTagSearch}><Square size={13}/>Stop</Button> : searchButton}>
    {running && <p className="tags-status" role="status">{run.stage || "Searching"}{run.total ? ` · ${run.done} of ${run.total} sheets` : ""}</p>}
    {run.running && !running && <p className="tags-status" role="status">Searching another project's sheets. This one can be searched when it ends.</p>}
    {!running && run.error && run.projectId === projectId && <p className="tags-error" role="alert">{run.error}</p>}
    {!result ? !running && <Empty title="No search yet" description="Structor reads the partition types, the door schedule and the window types, then finds each code on every sheet. It runs in your browser, with no AI cost." action={searchButton}/> : <>
      <p className="tags-meta">Searched {result.searched} of {plural(result.total, "sheet")} on {when(result.at)}.{result.scanned ? ` ${plural(result.scanned, "scanned sheet")} without words to search.` : ""}{result.failed.length ? ` Couldn't read ${result.failed.join(", ")}.` : ""} No AI cost.</p>
      {stale && <p className="tags-warning">The drawings changed since this search. Search again to include them.</p>}
      {!result.definitions.length ? <Empty title="No legends or schedules found" description="The search takes its codes from a partition type sheet, a door schedule and window types. Check those sheets are uploaded and titled in List of drawings."/> : <>
        <Stats items={[
          ...TAG_FAMILIES.map(f => {
            const t = familyTotals(rows, f);
            return f === "wall" ? { label: "Wall types", value: `${t.onSheets} of ${t.codes}`, detail: "found on the sheets" }
              : { label: FAMILY_NAMES[f].many, value: t.found, detail: `${f === "door" ? "on plans" : "on plans or elevations"} · ${t.confirmed} confirmed`, tone: t.found > t.confirmed ? "amber" : t.found ? "green" : undefined };
          }),
          { label: "To check", value: rows.reduce((n, r) => n + r.open, 0), detail: "hits nobody has checked" },
        ]}/>
        <div className="ui-toolbar tags-toolbar">
          <div className="ui-tabs" role="tablist">{TAG_FAMILIES.map(f => <button key={f} role="tab" aria-selected={f === family} className={f === family ? "active" : ""} onClick={() => { setFamily(f); setOpened(null); }}>{FAMILY_NAMES[f].many} <small>{rows.filter(r => r.family === f).length}</small></button>)}</div>
          <label className="tags-only"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)}/>Only codes to check</label>
          <SearchBox value={query} onChange={setQuery} placeholder="Search codes or sheets…"/>
        </div>
        <div className="ui-table-wrap"><table className="ui-table tags-table">
          <thead><tr><th>Code</th><th>Printed on</th><th>{family === "wall" ? "Used on" : "Count"}</th><th>Confidence</th></tr></thead>
          <tbody>{shown.map(r => { const id = `${r.family}:${r.key}`; return <CodeRow key={id} row={r} open={opened === id} onToggle={() => setOpened(opened === id ? null : id)} reviews={state.reviews} review={review} show={show}/>; })}</tbody>
        </table></div>
        {!shown.length && <p className="tags-none">{rows.some(r => r.family === family) ? "No codes match." : `No ${FAMILY_NAMES[family].one} codes in the legends and schedules.`}</p>}
      </>}
      {result.dropped.length > 0 && <details className="tags-dropped"><summary>Left out: {plural(result.dropped.reduce((n, d) => n + d.count, 0), "place")} a code was printed</summary><ul>{result.dropped.map(d => <li key={d.reason}>{d.reason}: {d.count}</li>)}</ul></details>}
    </>}
  </Panel>;
}

/** Confirmed tag counts a takeoff line can take as its quantity (lib/tag-search tagQuantities), under its Add quantity button. */
export function TagCountOffers({ offers, onUse }: { offers: TagQuantity[]; onUse: (offer: TagQuantity) => void }) {
  return <>{offers.map(o => <button type="button" key={o.key} className="tbt-suggestion" title={o.basis} onClick={() => onUse(o)}>Use {o.label} from the confirmed tags</button>)}</>;
}

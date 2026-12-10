"use client";

import { useState } from "react";
import { ChevronDown, CopyMinus } from "lucide-react";
import { Button } from "./shared";
import { useLocalDraft } from "../../lib/use-local-draft";
import { NO_POSSIBLE_REPEATS, POSSIBLE_REPEATS_KEY, settleRepeat, waitingRepeats, type PossibleRepeats as SavedRepeats, type WaitingRepeat } from "../../lib/possible-repeats";
import type { RepeatGroup } from "../../lib/repeated-lines";
import type { ScopeItem, TradePackage } from "../../lib/procurement";
import "./repeated-lines.css";
import "./possible-repeats.css";

/**
 * A trade's possible repeats, flagged by the automatic run (lib/possible-repeats; Danial, 27 Nov: lines that are similar but
 * don't read exactly the same are for a person to check). Each group is merged as Find repeated lines merges (lib/repeated-lines
 * mergeLines), with the lines ticked, or dismissed; either way it isn't flagged again. Nothing shows while no group waits.
 * Danial, 7 Dec: closed until clicked, under a big heading that asks the reader to merge or dismiss each one.
 */
export function PossibleRepeats({ pkg, items, merge, by, notify }: { pkg: TradePackage; items: ScopeItem[]; merge: (groups: RepeatGroup[]) => string | null; by: string; notify: (message: string) => void }) {
  const [saved, setSaved] = useLocalDraft<SavedRepeats>(POSSIBLE_REPEATS_KEY, NO_POSSIBLE_REPEATS);
  const [off, setOff] = useState<Set<string>>(new Set());
  const groups = waitingRepeats(saved, items, pkg.id);
  if (!groups.length) return null;
  const ticked = (g: WaitingRepeat) => g.same.filter(line => !off.has(`${g.id}:${line.id}`));
  function mergeGroup(g: WaitingRepeat) {
    const chosen = ticked(g).map(line => line.id);
    const message = merge([{ keep: g.keep.id, same: chosen }]);
    if (message) { notify(message); return; }
    setSaved(current => settleRepeat(current, g.id, "merged", by, chosen));
    notify(`${chosen.length} line${chosen.length === 1 ? "" : "s"} merged into "${g.keep.title.slice(0, 60)}". Their sheets and wording are on it.`);
  }
  function dismiss(g: WaitingRepeat) {
    setSaved(current => settleRepeat(current, g.id, "dismissed", by));
    notify("Left as they are. These lines won't be flagged together again.");
  }
  return <details className="possible-repeats" aria-label={`Possible duplicates in ${pkg.name}`}>
    <summary>
      <CopyMinus size={22} aria-hidden="true"/>
      <span className="possible-repeats-title"><strong>Possible duplicates · {groups.length}</strong><span>Merge keeps the line marked Keep and takes the ticked lines off the bid form: their sheets, highlights and wording move onto the kept line. Dismiss leaves every line as it is.</span></span>
      <span className="possible-repeats-toggle"><span className="when-closed">Review</span><span className="when-open">Hide</span><ChevronDown size={18} aria-hidden="true"/></span>
    </summary>
    <div className="possible-repeats-body">
    {groups.map(g => {
      const count = ticked(g).length;
      return <article className="repeats-group" key={g.id}>
        <h3><span>Keep</span>{g.keep.title}<small>{g.keep.source}</small></h3>
        {g.same.map(line => { const key = `${g.id}:${line.id}`; return <label key={line.id}><input type="checkbox" checked={!off.has(key)} onChange={e => setOff(current => { const next = new Set(current); if (e.target.checked) next.delete(key); else next.add(key); return next; })}/><span>{line.title}<small>{line.source}</small></span></label>; })}
        <div className="possible-repeats-actions"><span>{g.how === "ai" ? "The AI reads these as the same work." : "These read alike."}</span><Button onClick={() => dismiss(g)}>Dismiss</Button><Button variant="primary" disabled={!count} onClick={() => mergeGroup(g)}>Merge {count} line{count === 1 ? "" : "s"}</Button></div>
      </article>;
    })}
    </div>
  </details>;
}

"use client";

// Searching a bid form by a tag on the drawings (Marcel, 9 Dec: "I searched for WDC. It doesn't show anything… it doesn't
// call it as WDC"). The ceiling plans tag the wood slat ceiling WDC-1 and the finish schedule defines it; no bid-form line
// says WDC. A search that names a tag ("WDC", "WDC-1", "ACP") looks the tag up in the drawings' finish schedules and legends,
// says what it is and where, and lists the lines describing that work with the lines naming it (lib/sheet-areas saysTagRow).
// Any search also says which other trades' bid forms have matching lines, so a line in the wrong trade is found from here.
// No AI: the legends are read from the sheets' stored text once, when a search first names a tag.

import { useEffect, useMemo, useState } from "react";
import { Search, Tag } from "lucide-react";
import { noteTitle } from "../../lib/multiple-trades";
import { useProjectDocuments } from "../../lib/project-files-client";
import { rowsForTag, tagQuery } from "../../lib/sheet-areas";
import { legendRowsOf, type SheetLegendRow } from "../../lib/sheet-areas-client";
import "./tag-search-hint.css";

/** Rows of the drawings' legends defining the tag a search names, the legends' tag letters, and whether they are being read. */
export function useTagLegend(query: string): { rows: SheetLegendRow[]; families: ReadonlySet<string>; reading: boolean } {
  const { documents, ready } = useProjectDocuments();
  const asked = ready && !!tagQuery(query);
  const key = documents.map(d => `${d.id}:${d.titlesVersion ?? 0}`).join("|");
  const [read, setRead] = useState<{ key: string; rows: SheetLegendRow[] } | null>(null);
  useEffect(() => {
    if (!asked || read?.key === key) return;
    let live = true;
    legendRowsOf(documents).then(rows => { if (live) setRead({ key, rows }); }, () => { if (live) setRead({ key, rows: [] }); });
    return () => { live = false; };
  }, [asked, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = read?.key === key ? read.rows : null;
  const rows = useMemo(() => all ? rowsForTag(all, query) : [], [all, query]);
  const families = useMemo(() => new Set((all ?? []).map(r => /^[A-Z]+/.exec(r.tag)?.[0] ?? "")), [all]);
  return { rows, families, reading: asked && !all };
}

const SHOWN = 3;
const clip = (words: string) => { const text = noteTitle(words); return text.length > 110 ? `${text.slice(0, 107).trimEnd()}…` : text; };

/** What a search found beyond this bid form's words: the tag's definitions, and the other trades with matching lines. */
export function TagSearchHint({ query, rows, reading, others, onOpen }: { query: string; rows: SheetLegendRow[]; reading: boolean; others: { id: string; name: string; count: number }[]; onOpen: (packageId: string) => void }) {
  if (!query.trim() || (!rows.length && !reading && !others.length)) return null;
  const tags = [...new Set(rows.map(r => r.tag))];
  return <div className="tag-search-hint" role="status">
    {reading && <p><Search size={14}/><span>Looking for {query.trim().toUpperCase()} in the drawings' finish schedules and legends…</span></p>}
    {rows.slice(0, SHOWN).map(r => <p key={`${r.tag}|${r.sheet}|${r.words}`}><Tag size={14}/><span><strong>{r.tag}</strong> on {r.sheet}: {clip(r.words)}</span></p>)}
    {rows.length > 0 && <small>{rows.length > SHOWN ? `And ${rows.length - SHOWN} more. ` : ""}Lines describing {tags.length === 1 ? `${tags[0]}'s work` : "that work"} are listed with any line naming {tags.length === 1 ? "it" : "them"}, though they may not say {tags.length === 1 ? tags[0] : "the tag"}.</small>}
    {others.length > 0 && <div className="tag-search-others"><span>Also in</span>{others.map(o => <button type="button" key={o.id} onClick={() => onOpen(o.id)}>{o.name}<b>{o.count}</b></button>)}</div>}
  </div>;
}

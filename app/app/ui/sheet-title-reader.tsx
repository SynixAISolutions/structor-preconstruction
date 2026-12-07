"use client";

import { FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { latestDocuments } from "../../lib/project-files";
import { drawingOnServer, readMissingSheetTitles, useProjectDocuments, useUploads } from "../../lib/project-files-client";
import { needsTitleReading, sheetsNeedingTitles } from "../../lib/sheet-titles";
import "./ai-run-card.css";

/** Drawing sets this tab has started reading, so a set whose sheets stay blank isn't read again until the next load. */
const tried = new Set<string>();

/**
 * Reads the sheet numbers and titles a project's drawing sets are missing, from whichever page is open (Danial, 7 Dec:
 * "always have AI extract those"; lib/sheet-titles), one set at a time, once no upload is running in this tab. A card at
 * the bottom of the page says how far it is.
 */
export function SheetTitleReader({ projectId }: { projectId: string }) {
  const { documents, ready } = useProjectDocuments(projectId);
  const uploads = useUploads();
  const [reading, setReading] = useState<{ name: string; done: number; total: number } | null>(null);
  useEffect(() => {
    if (!ready || reading || uploads.length || !drawingOnServer()) return;
    const doc = latestDocuments(documents).find(d => needsTitleReading(d) && !tried.has(d.id));
    if (!doc) return;
    tried.add(doc.id);
    setReading({ name: doc.name, done: 0, total: sheetsNeedingTitles(doc).length });
    void readMissingSheetTitles(doc, (done, total) => setReading({ name: doc.name, done, total }))
      .catch(error => console.warn(`${doc.name}: sheet titles not read`, error))
      .finally(() => setReading(null));
  }, [ready, reading, uploads.length, documents]);
  if (!reading) return null;
  const percent = Math.round((reading.done / Math.max(1, reading.total)) * 100);
  return <section className="ai-run-card" role="status" aria-live="polite" aria-label="Reading sheet numbers and titles">
    <span className="ai-run-icon"><FileText size={16}/></span>
    <div className="ai-run-copy">
      <strong>Reading sheet numbers and titles</strong>
      <small>{reading.name}: {reading.done} of {reading.total} sheets</small>
      <span className="ai-run-bar" aria-hidden><i style={{ width: `${Math.max(4, percent)}%` }}/></span>
      <small className="ai-run-keep">They appear in Project files as they are read. Keep this tab open until it finishes.</small>
    </div>
  </section>;
}

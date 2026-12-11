"use client";

import { useState } from "react";
import { ScanSearch } from "lucide-react";
import { findDocumentIssues, type CheckPage } from "../../lib/document-check";
import { latestDocuments } from "../../lib/project-files";
import { readStoredText, useProjectDocuments } from "../../lib/project-files-client";
import { useActiveProject } from "../../lib/project-scope";
import { addFindings, type RfiErrors, type StructorCheckState } from "../../lib/rfi";
import { CURRENT_USER } from "../../lib/current-user";
import { Button } from "./shared";

/**
 * Check the documents (lib/document-check): reads the text already read from the project's current drawings and project
 * manual (no AI, nothing spent) and raises what it finds as issues awaiting review: sheets cited but not in the set,
 * sheets the index doesn't list, repeated sheet numbers, sections the manual doesn't have. Run it again after an upload:
 * a finding is raised once.
 */
export function DocumentCheckButton({ run, notify }: { run: (action: (s: StructorCheckState) => StructorCheckState) => RfiErrors | null; notify: (message: string) => void }) {
  const projectId = useActiveProject();
  const { documents, ready } = useProjectDocuments(projectId);
  const [busy, setBusy] = useState<string | null>(null);
  const docs = latestDocuments(documents).filter(d => (d.kind === "drawings" && d.sheets.length) || d.sections.length);
  async function check() {
    setBusy("Reading the documents…");
    try {
      const pages: CheckPage[] = [];
      for (const [i, doc] of docs.entries()) {
        setBusy(`Reading ${i + 1} of ${docs.length}…`);
        for (const p of await readStoredText(doc)) pages.push({ docId: doc.id, page: p.page, text: p.text });
      }
      const findings = findDocumentIssues(docs.map(d => ({ id: d.id, name: d.name, kind: d.kind, sheets: d.sheets, sections: d.sections })), pages);
      let added = 0;
      const refused = run(state => { const result = addFindings(state, findings, CURRENT_USER); added = result.added; return result.state; });
      if (refused) { notify(Object.values(refused).join(" ")); return; }
      notify(!findings.length ? "The document check found nothing: every cited sheet and section is in the documents."
        : added ? `${added} new issue${added === 1 ? "" : "s"} from the document check${findings.length > added ? `, ${findings.length - added} found before` : ""}: they wait for your review in the queue.`
        : `Nothing new: the ${findings.length} finding${findings.length === 1 ? " is" : "s are"} already in the log.`);
    } catch (error) {
      notify(error instanceof Error ? `The documents couldn't be read: ${error.message}` : "The documents couldn't be read.");
    } finally { setBusy(null); }
  }
  if (!ready || !docs.length) return null;
  return <Button disabled={Boolean(busy)} onClick={() => void check()}><ScanSearch size={15}/>{busy ?? "Check the documents"}</Button>;
}

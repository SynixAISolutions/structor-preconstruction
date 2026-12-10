"use client";

import { useMemo, useState } from "react";
import { Brain } from "lucide-react";
import { bidFormEntries, memoryBatches } from "../../lib/bid-form-memory";
import { learnMemory } from "../../lib/memory-client";
import type { Procurement, TradePackage } from "../../lib/procurement";
import { Button } from "./shared";

/**
 * Teach the AI memory, on an executed subcontract (roadmap: "every awarded job teaches the memory"): the trade's approved
 * bid-form lines and the sections they cite go to the AI memory as proposals, for an estimator to approve there
 * (lib/bid-form-memory). Sending it again adds nothing new.
 */
export function TeachMemory({ state, pkg, project, notify }: { state: Pick<Procurement, "scopes">; pkg: Pick<TradePackage, "id" | "name" | "code">; project: { id: string; name: string }; notify: (message: string) => void }) {
  const entries = useMemo(() => bidFormEntries(state, pkg, project), [state, pkg, project]);
  const [busy, setBusy] = useState(false);
  if (!entries.length) return null;
  const lines = entries.filter(e => e.kind === "example").length;
  async function teach() {
    setBusy(true);
    try {
      let added = 0, again = 0;
      for (const batch of memoryBatches(entries)) { const answer = await learnMemory(batch); added += answer.added; again += answer.seenAgain; }
      notify(added ? `${added} entr${added === 1 ? "y" : "ies"} from ${pkg.name}'s bid form went to the AI memory, proposed: approve them on the AI memory screen.${again ? ` ${again} it had already.` : ""}` : `The AI memory already has ${pkg.name}'s bid form.`);
    } catch (error) { notify(error instanceof Error ? error.message : "The AI memory couldn't be reached."); }
    finally { setBusy(false); }
  }
  return <Button disabled={busy} onClick={() => void teach()}><Brain size={15}/>{busy ? "Teaching…" : `Teach the AI memory (${lines} line${lines === 1 ? "" : "s"})`}</Button>;
}

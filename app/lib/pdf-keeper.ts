// Stored PDFs closed once the tab stops using them (4 Dec, Rawad's tab running out of memory while extracting scopes).
// pdf.js keeps a buffer as long as the whole file for every open document, which Windows commits at once (11 Nov, lib/local-pdf:
// a 222 MB drawing volume costs 222 MB however little of it was read), plus its own worker with that document's caches.
// Until now a stored PDF stayed open from the first page anyone drew from it until the tab closed, so a project's
// drawing volumes, specifications and RFPs all held their full size for the rest of the session, during the scope run
// and long after it. Now each is closed after IDLE_CLOSE_MS without a page asked of it, provided no page is being drawn or
// waiting to be in the whole tab (lib/page-turns), and opened again, from its stored bytes, the next time a page is.

/** A document is closed after this long without a page asked of it, once nothing in the tab is drawing a page. */
export const IDLE_CLOSE_MS = 120_000;
/** How often the open documents are looked at. */
export const SWEEP_EVERY_MS = 30_000;

type Closable = { destroy: () => Promise<unknown> | unknown };
type Kept<D> = { doc: Promise<D>; used: number };

export type DocumentKeeper<D> = {
  /** The open document for `id`, opened with `open` when it isn't (anymore); counts as a use. */
  use: (id: string, open: () => Promise<D>) => Promise<D>;
  /** Closes the documents idle for `idleMs`, unless the tab is busy drawing; returns the ids closed. */
  sweep: () => string[];
  /** Ids of the documents open now. */
  open: () => string[];
};

export function documentKeeper<D extends Closable>({ idleMs = IDLE_CLOSE_MS, busy, now = Date.now }: { idleMs?: number; busy: () => boolean; now?: () => number }): DocumentKeeper<D> {
  const live = new Map<string, Kept<D>>();
  return {
    use(id, open) {
      let kept = live.get(id);
      if (!kept) {
        const made: Kept<D> = { doc: open(), used: now() };
        // A document that fails to open is tried again on the next page asked of it.
        made.doc.catch(() => { if (live.get(id) === made) live.delete(id); });
        live.set(id, made);
        kept = made;
      }
      kept.used = now();
      return kept.doc;
    },
    sweep() {
      if (busy()) return [];
      const closed: string[] = [];
      for (const [id, kept] of live) {
        if (now() - kept.used < idleMs) continue;
        live.delete(id);
        closed.push(id);
        kept.doc.then(doc => doc.destroy()).catch(() => {});
      }
      return closed;
    },
    open: () => [...live.keys()],
  };
}

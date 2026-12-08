/**
 * AI work that runs on one page and stops when that page is left: writing scopes, finding scope on the drawings, building
 * the 3D model (Marcel, 7 Dec, building Whittier's model: "I should stay on the page, right?"; Danial: "Maybe I should add
 * a pop-up here that says that we need to stay on the page"). While any of it runs, moving to another page asks first
 * (app/page.tsx) and the browser asks before the tab is closed or reloaded. The automatic readings that run on every page
 * (the scope run, sheet titles, the RFP) aren't held here: switching pages doesn't stop them.
 *
 *   const release = holdPage("the 3D model build");   // when it starts
 *   pageHeldBy()                                      // "the 3D model build"
 *   release();                                        // when it finishes, fails or is stopped
 */
const held = new Map<number, PageHold>();
let nextId = 1;

const holdTab = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };

/** What holds the page: AI work running, or (`unsaved`) work done that leaving would lose, such as a built model not saved. */
export type PageHold = { what: string; unsaved: boolean };

/**
 * Holds the page for `what`, a phrase such as "the 3D model build"; the function returned lets it go (once). `unsaved`:
 * nothing is running, but leaving loses what is shown (Marcel, 7 Dec: the model he built wasn't saved, so the Exterior model
 * had nothing to show).
 */
export function holdPage(what: string, unsaved = false): () => void {
  const id = nextId++;
  if (!held.size && typeof window !== "undefined") window.addEventListener("beforeunload", holdTab);
  held.set(id, { what: what.trim() || (unsaved ? "your unsaved work" : "the AI reading"), unsaved });
  return () => {
    if (!held.delete(id)) return;
    if (!held.size && typeof window !== "undefined") window.removeEventListener("beforeunload", holdTab);
  };
}

/** What is holding the page (the earliest still running), or null when it can be left. */
export const pageHold = (): PageHold | null => held.size ? held.values().next().value ?? null : null;
export const pageHeldBy = (): string | null => pageHold()?.what ?? null;

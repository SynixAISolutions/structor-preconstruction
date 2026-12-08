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
const held = new Map<number, string>();
let nextId = 1;

const holdTab = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };

/** Holds the page for `what`, a phrase such as "the 3D model build"; the function returned lets it go (once). */
export function holdPage(what: string): () => void {
  const id = nextId++;
  if (!held.size && typeof window !== "undefined") window.addEventListener("beforeunload", holdTab);
  held.set(id, what.trim() || "the AI reading");
  return () => {
    if (!held.delete(id)) return;
    if (!held.size && typeof window !== "undefined") window.removeEventListener("beforeunload", holdTab);
  };
}

/** What is holding the page (the earliest still running), or null when it can be left. */
export const pageHeldBy = (): string | null => held.size ? held.values().next().value ?? null : null;

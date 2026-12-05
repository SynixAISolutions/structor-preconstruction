// Drawing PDF pages a few at a time (12 Nov). Marcel's Chrome tab ran out of memory ("Aw, Snap!", Out of Memory) as the
// automatic scope run began on his 217 MB, 241-sheet drawing set: six trades each drew three sheets at once, eighteen
// 42" × 30" sheets in one go, and the title blocks of an upload drew six. pdf.js works through a document's pages on one
// thread, so drawing many at once is no faster; but every page being drawn holds its decoded images and its drawing
// instructions until it is done. Measured on that set in the app's browser engine, 54 sheets at 2,000 px: eighteen at once
// peaked at 5.0 GB of committed memory, three at 2.5 GB, two at 1.7 GB and one at 1.5 GB, in the same 80 seconds each.
// So every page drawn in the tab takes a turn here, whoever asks for it.
// Tried and left out (12 Nov): cleaning the document (pdf.cleanup()) every few pages. It lowered the peak by about a quarter
// (Vol 1 2.4 → 1.85 GB, Vol 2's heaviest sheets 3.6 → 2.7 GB) but drew Vol 2's line-heavy sheets 2.5 times slower, as their
// fonts were read again after each cleanup; memory falls back to about 0.5 GB within seconds of a burst anyway.
// One at a time since 13 Nov. With two, Marcel's run got much further but still ran out of memory in its last minute,
// while the AI's quotes were checked on the sheets with OCR (lib/sheet-ocr): each check draws a sheet in 24 tiles at
// 300 dpi, and every tile draws the whole sheet's linework (up to 260,000 drawing steps on Whittier's sheets) to keep
// the part that shows. Measured on 8 Whittier sheets, 192 tiles: two tiles at once held a median 2.4 GB of committed
// memory (90th percentile 2.9 GB) with OCR, one at once 1.9 GB (2.6 GB), about 15% slower; whole sheets at 2,000 px
// take the same time either way (above). Drawing into a canvas kept in ordinary memory (willReadFrequently) held 1.1 GB
// but drew 2.6 times slower, so it was left out.

import { memoryTier } from "./device-memory";

/** Pages being drawn at once in the whole tab by the readers: the automatic run's trades, OCR, an upload's title blocks. */
export const PAGES_AT_ONCE = 1;
/**
 * Pages a person asked to see, drawn at once beside the readers' (19 Nov, Danial: drawings take "too long" to open, "not a
 * smooth experience"). Behind one shared turn, a sheet clicked during the automatic run waited for whatever sheet a reader
 * was drawing, up to a minute on Whittier's heaviest; with its own turn it starts at once. Two pages at once peaked at
 * 1.7 GB against 1.5 GB for one in the 12 Nov measurements (above), and only while someone is opening sheets.
 */
export const ASKED_AT_ONCE = 1;

/**
 * On a small computer (lib/device-memory, 8 GB or less) a page a person asked to see shares the readers' turn instead,
 * going ahead of every reader's page that waits, so the tab never draws two pages at once (4 Dec, Rawad's tab ran out of
 * memory extracting scopes). One of Whittier's dense sheets (140,000 to 260,000 drawing steps) takes the tab from about
 * 0.4 GB to 1.4 GB while it is drawn, and neither cleaning the document after each sheet (1.6 GB) nor opening it afresh
 * (1.6 GB) lowered that; two drawn at once, a sheet opened in Drawing Flip during the run beside the run's own, cost about
 * twice that. A page asked for waits only for the page being drawn, a few seconds.
 */
let shared = memoryTier() === "small";
/** For the checks only. */
export const setSharedTurn = (on: boolean) => { shared = on; };

/**
 * A page still drawing after this long gives its turn to the next one and finishes in the background (13 Nov). A Whittier
 * sheet takes a few seconds even in 300 dpi tiles; one that takes minutes is waiting for something that may never come,
 * such as a part of the file the server failed to send, and must not stop every other page in the tab.
 */
export const STUCK_AFTER_MS = 120_000;
let stuckAfter = STUCK_AFTER_MS;
/** For the checks only. */
export const setStuckAfter = (ms: number) => { stuckAfter = ms; };

/** Turns in use and pages waiting, in two lanes: pages a person asked to see, and the readers working through many sheets. */
type Waiting = { go: () => void; asked: boolean };
const lanes = { asked: { busy: 0, most: ASKED_AT_ONCE, waiting: [] as Waiting[] }, behind: { busy: 0, most: PAGES_AT_ONCE, waiting: [] as Waiting[] } };
/** Pages still being drawn, a stuck one that gave its turn up included: a document isn't closed under them (lib/pdf-keeper). */
let drawing = 0;

/**
 * Runs `draw` (one page drawn, or its drawing read) once a turn in its lane is free, and gives the turn up when it ends or
 * fails, or once it has been stuck for STUCK_AFTER_MS. A reader working through many sheets (the automatic run, OCR, a model
 * build) passes `behind` and takes one of the readers' PAGES_AT_ONCE turns; a page a person asked to see takes one of its
 * own ASKED_AT_ONCE, so it never waits for a reader's page.
 */
export async function pageTurn<T>(draw: () => Promise<T>, behind = false): Promise<T> {
  const asked = !behind, lane = behind || shared ? lanes.behind : lanes.asked;
  if (lane.busy < lane.most) lane.busy++;
  else await new Promise<void>(go => {
    // In the shared turn a page a person asked for goes ahead of the readers' pages, after those asked for before it.
    const at = asked && shared ? lane.waiting.findIndex(w => !w.asked) : -1;
    lane.waiting.splice(at < 0 ? lane.waiting.length : at, 0, { go, asked });
  });
  let given = false;
  const giveUp = () => { // the turn passes straight on, once
    if (given) return;
    given = true;
    const next = lane.waiting.shift();
    if (next) next.go(); else lane.busy--;
  };
  const stuck = setTimeout(giveUp, stuckAfter);
  drawing++;
  try { return await draw(); }
  finally { drawing--; clearTimeout(stuck); giveUp(); }
}

/** Pages being drawn and waiting, both lanes together, for the checks. */
export const pageTurns = () => ({ busy: lanes.asked.busy + lanes.behind.busy, waiting: lanes.asked.waiting.length + lanes.behind.waiting.length });

/** Whether any page is being drawn, or waiting for its turn, anywhere in the tab. */
export const drawingPages = () => drawing > 0 || lanes.asked.waiting.length + lanes.behind.waiting.length > 0;

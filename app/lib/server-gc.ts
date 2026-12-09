// Garbage collection on demand for drawing on the server (8 Dec). On Vercel, painting one Whittier title strip took a
// server from 253 MB to 1.35 GB in 4 s and the memory stayed: each of the title block's ~4,500 small images makes canvas
// buffers outside JavaScript's heap, which JavaScript doesn't count, so it rarely collects the objects holding them. Vol 1,
// with twice Vol 2's images, went past the function's 2 GB and froze. Collecting while a page paints, once the server's
// memory is past a limit, frees them as it goes. Server only.

import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

let gcFunction: (() => void) | null | undefined;

/** Runs a full garbage collection; false when the runtime doesn't allow it. */
export function collectGarbage(): boolean {
  if (gcFunction === undefined) {
    try { setFlagsFromString("--expose-gc"); gcFunction = runInNewContext("gc") as () => void; }
    catch { gcFunction = null; }
  }
  if (!gcFunction) return false;
  gcFunction();
  return true;
}

export const rssMb = () => Math.round(process.memoryUsage.rss() / 1e6);

/** The server's memory in MB: resident, JavaScript's heap, memory outside it that it knows of, and its array buffers. */
export function memoryNow(): string {
  const m = process.memoryUsage();
  return `rss ${Math.round(m.rss / 1e6)}, heap ${Math.round(m.heapUsed / 1e6)} of ${Math.round(m.heapTotal / 1e6)}, external ${Math.round(m.external / 1e6)}, buffers ${Math.round(m.arrayBuffers / 1e6)} MB`;
}

/**
 * While a page is painted, every `everyCalls` canvas calls: collected once the server's memory has grown `growthMb` since
 * the last collection (and is past `rssMb`). Collecting at every check made a dense sheet four times slower (8 Dec, a PC).
 */
export const paintMemory = { rssMb: 600, growthMb: 300, everyCalls: 2_000 };
const collected = { times: 0, freedMb: 0 };
let base = 0;

/** Called by every canvas call (lib/paint-watchdog): collects when the server's memory has grown past its limits. */
export function afterCanvasCalls(calls: number): void {
  if (calls % paintMemory.everyCalls) return;
  const before = rssMb();
  if (before < paintMemory.rssMb || before - base < paintMemory.growthMb || !collectGarbage()) return;
  base = rssMb();
  collected.times++; collected.freedMb += before - base;
}

/** How many collections the painting made since last asked, and the memory they gave back. */
export function collectionsSince(): { times: number; freedMb: number } {
  const out = { ...collected };
  base = 0;
  collected.times = 0; collected.freedMb = 0;
  return out;
}

// pdf.js on the server (5-6 Dec): reading an upload's pages (lib/pdf-page-text) and drawing sheets for the AI run
// (lib/server-pages), so the browser never holds a PDF for them. pdf.js runs in the function's own thread here, draws
// with @napi-rs/canvas (Skia), and reads the PDF in the byte ranges each page needs from the private Blob store.
//
// Server only.

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { createCanvas, DOMMatrix, ImageData, Path2D } from "@napi-rs/canvas";
import { fetchRange } from "./range-fetch";
import { watchCanvasCalls } from "./paint-watchdog";

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let loading: Promise<PdfJs> | null = null;

/**
 * pdf.js, loaded once. The drawing classes it expects from a browser come from @napi-rs/canvas, set before pdf.js loads
 * (it looks for them as it loads), and its worker module is loaded here so it reads in this thread without looking for a file.
 */
export function serverPdfjs(): Promise<PdfJs> {
  loading ??= (async () => {
    const g = globalThis as Record<string, unknown>;
    g.DOMMatrix ??= DOMMatrix; g.Path2D ??= Path2D; g.ImageData ??= ImageData;
    watchCanvasCalls();
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    // @ts-expect-error pdf.js ships no types for its worker module
    g.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    return pdfjs;
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

type Made = { canvas: ReturnType<typeof createCanvas>; context: ReturnType<ReturnType<typeof createCanvas>["getContext"]> };
/** Canvases pdf.js has finished with, kept to be handed out again, and how many were made new or handed out again. */
const spare: Made[] = [];
const SPARE_MAX = 32;
export const scratchCanvases = { made: 0, reused: 0 };

/**
 * The canvases pdf.js makes for itself while drawing (masks, images, patterns), from @napi-rs/canvas. A Whittier Vol 1 title
 * strip asked for 13,406 new ones (3 megapixels in all), one or more for each of its title block's ~4,500 small images, and
 * on Vercel each new canvas left memory JavaScript doesn't count: a strip took a server from 253 MB to 1.35 GB, and its
 * canvas calls slowed to one every 10-40 s before the function's 2 GB ran out (8 Dec). A canvas pdf.js is done with is now
 * kept and handed out again, resized and reset to a fresh canvas's state, so a sheet makes a handful instead of thousands.
 */
class ServerCanvasFactory {
  constructor(_options: unknown) {}
  create(width: number, height: number) {
    if (width <= 0 || height <= 0) throw new Error("Invalid canvas size");
    const kept = spare.pop();
    if (kept) {
      kept.canvas.width = width; kept.canvas.height = height;
      kept.context.reset();
      scratchCanvases.reused++;
      return { canvas: kept.canvas, context: kept.context };
    }
    scratchCanvases.made++;
    const canvas = createCanvas(width, height);
    return { canvas, context: canvas.getContext("2d") };
  }
  reset(made: { canvas: { width: number; height: number } }, width: number, height: number) {
    if (width <= 0 || height <= 0) throw new Error("Invalid canvas size");
    made.canvas.width = width; made.canvas.height = height;
  }
  destroy(made: { canvas: Made["canvas"] | null; context: Made["context"] | null }) {
    if (made.canvas && made.context && spare.length < SPARE_MAX && !spare.some(s => s.canvas === made.canvas)) {
      // Kept small until it is handed out again.
      made.canvas.width = made.canvas.height = 1;
      spare.push({ canvas: made.canvas, context: made.context });
    } else if (made.canvas) made.canvas.width = made.canvas.height = 0;
    made.canvas = null; made.context = null;
  }
}

/**
 * pdf.js's package folder on disk. On Vercel only its real folder in pnpm's store is there (next.config packages its files
 * by that path, not through the node_modules/pdfjs-dist link, which Vercel refuses), so it is looked for there.
 */
let pdfjsRoot: string | null = null;
function pdfjsPackage(): string {
  if (pdfjsRoot) return pdfjsRoot;
  const top = path.join(process.cwd(), "node_modules", "pdfjs-dist");
  const store = path.join(process.cwd(), "node_modules", ".pnpm");
  const stored = existsSync(store) ? readdirSync(store).find(d => d.startsWith("pdfjs-dist@")) : undefined;
  pdfjsRoot = stored && existsSync(path.join(store, stored, "node_modules", "pdfjs-dist", "standard_fonts")) ? path.join(store, stored, "node_modules", "pdfjs-dist") : top;
  return pdfjsRoot;
}

/** A folder of pdf.js's own files (fonts the PDF doesn't carry, character maps, image decoders), as a path on disk ending in "/". */
const pdfjsFolder = (name: string) => `${path.join(pdfjsPackage(), name).split(path.sep).join("/")}/`;

/** Bytes `begin` to `end` (exclusive) of the PDF, however they are fetched. */
export type ReadRange = (begin: number, end: number) => Promise<Uint8Array>;

/**
 * The bytes of a PDF in the private Blob store, a range at a time, each request given a time limit: a request that never
 * answers would leave pdf.js waiting for its bytes for ever (6 Dec: Whittier's A-506 never finished drawing on Vercel, though
 * its text read in 3 s and it drew in 3 s on a PC). One past its limit is asked again (lib/range-fetch). Slow or large
 * ranges are logged, to see in Vercel's logs what a page waited for.
 */
export function storedRanges(url: string, token: string | undefined, label: string): ReadRange {
  return async (begin, end) => {
    const limit = 30_000 + Math.ceil((end - begin) / 1e6) * 1000, started = Date.now();
    const get: typeof fetch = (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(limit), headers: { ...(init?.headers as Record<string, string>), authorization: `Bearer ${token}` } });
    const bytes = await fetchRange(url, begin, end, undefined, get);
    const ms = Date.now() - started;
    if (ms > 5_000 || end - begin > 8e6) console.log(`${label}: bytes ${begin}-${end} (${((end - begin) / 1e6).toFixed(1)} MB) in ${(ms / 1000).toFixed(1)} s`);
    return bytes;
  };
}

/**
 * A PDF `size` bytes long, opened from the ranges `read` gives. `guard` races anything asked of the document against a
 * range that can't be fetched, which pdf.js on its own would wait for for ever.
 */
export async function openServerPdf(size: number, read: ReadRange) {
  const pdfjs = await serverPdfjs();
  let fail: (error: unknown) => void = () => {};
  const failed = new Promise<never>((_, reject) => { fail = reject; });
  failed.catch(() => {});
  const transport = new pdfjs.PDFDataRangeTransport(size, null);
  transport.requestDataRange = (begin: number, end: number) => { read(begin, end).then(bytes => transport.onDataRange(begin, bytes), fail); };
  const task = pdfjs.getDocument({
    range: transport, rangeChunkSize: 1 << 20, disableAutoFetch: true, disableStream: true, verbosity: 0,
    // Fonts drawn from their outlines, the standard ones from pdf.js's files: a server has no fonts of its own.
    useSystemFonts: false, standardFontDataUrl: pdfjsFolder("standard_fonts"), cMapUrl: pdfjsFolder("cmaps"), cMapPacked: true, wasmUrl: pdfjsFolder("wasm"),
    CanvasFactory: ServerCanvasFactory,
  } as Parameters<PdfJs["getDocument"]>[0]);
  const guard = <T>(work: Promise<T>): Promise<T> => Promise.race([work, failed]);
  try { return { pdf: await guard(task.promise), guard, destroy: () => task.destroy() }; }
  catch (error) { await task.destroy(); throw error; }
}

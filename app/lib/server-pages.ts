// Drawing a stored PDF's pages, reading their word positions and reading scanned sheets by OCR, on the server (6 Dec).
// The AI scope run did all three in the browser: pdf.js held a block of memory as long as each open PDF, a dense sheet
// took over 1 GB to draw, and every OCR worker grew to about 140 MB. Marcel's and Rawad's tabs ran out of memory in it
// (4 Dec), however the work was spread. Here the same drawing (pdf.js, print intent, as lib/pdf-paint), the same JPEGs
// (quality 0.82) and the same OCR (Tesseract, English, sparse text, as lib/sheet-ocr) give the browser only what it used
// to make of them: data URLs, word boxes, OCR words. Called by app/api/project-files/page.
//
// Server only.

import { tmpdir } from "node:os";
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { ocrWorkerLibraries } from "./ocr-worker-libraries";
import { openServerPdf, serverPdfjs, type ReadRange } from "./server-pdfjs";
import { packDrawing, pageView, textItems, type PackedDrawing } from "./page-drawing";
import { vectorsFromOperators } from "./plan-vectors";
import { boundaryGrid, sheetEdges } from "./sheet-areas";
import { symbolsAround, type SymbolRead, type SymbolTarget } from "./tag-symbols";
import { painting } from "./paint-watchdog";
import { collectGarbage, collectionsSince, memoryNow, rssMb } from "./server-gc";
import { pageTextBoxes, type OcrTile, type TextBox } from "./text-anchor";

type Box = [number, number, number, number];
type Opened = Awaited<ReturnType<typeof openServerPdf>>;
type Page = Awaited<ReturnType<Opened["pdf"]["getPage"]>>;

/** A stored PDF: `key` names it (its stored address), `read` fetches its bytes. */
export type PdfSource = { key: string; size: number; read: ReadRange };

/** Documents kept open between requests, and for how long once idle: a run asks for many pages of the same set. */
const KEEP_OPEN = 2;
const IDLE_MS = 60_000;
const open = new Map<string, { opening: Promise<Opened>; users: number; used: number }>();
let sweeper: ReturnType<typeof setTimeout> | null = null;

function closeIdle(force = false) {
  const idle = [...open].filter(([, o]) => !o.users).sort((a, b) => a[1].used - b[1].used);
  let over = open.size - KEEP_OPEN;
  for (const [key, o] of idle) {
    if (force || over-- > 0 || Date.now() - o.used >= IDLE_MS) { open.delete(key); void o.opening.then(d => d.destroy(), () => {}); }
  }
  if (sweeper) clearTimeout(sweeper);
  sweeper = open.size ? setTimeout(() => closeIdle(), IDLE_MS) : null;
  sweeper?.unref?.();
}

/**
 * What the job in turn is doing now. Each step is logged with the job's time and the server's memory, and a beat every 5 s
 * while a job runs (8 Dec: Whittier Vol 1 jobs froze Vercel servers for the full 290 s, while a PC drew the same sheets in
 * 3 s; no timer fired, so the last step logged before the beats stop is where it froze).
 */
let doing = "", jobNo = 0, jobStarted = 0, waiting = 0;
const step = (what: string) => {
  doing = what;
  if (jobStarted) console.log(`page job ${jobNo} at ${((Date.now() - jobStarted) / 1000).toFixed(1)} s: ${what} (${memoryNow()})`);
};

async function withPage<T>(source: PdfSource, n: number, use: (page: Page, guard: Opened["guard"]) => Promise<T>): Promise<T> {
  step(`opening ${source.key.split("?")[0].split("/").pop()}`);
  let entry = open.get(source.key);
  if (!entry) {
    entry = { opening: openServerPdf(source.size, source.read), users: 0, used: Date.now() };
    open.set(source.key, entry);
    entry.opening.catch(() => { if (open.get(source.key) === entry) open.delete(source.key); });
  }
  entry.users++;
  try {
    // Opening the file and finding the page have their own limits: a document stuck opening would hold every later page of it.
    const { pdf, guard } = await limit(entry.opening, OPEN_MS, `opening the file took over ${OPEN_MS / 1000} s`, () => { if (open.get(source.key) === entry) open.delete(source.key); });
    if (!Number.isInteger(n) || n < 1 || n > pdf.numPages) throw new Error(`The file has no page ${n}.`);
    step(`finding page ${n}`);
    const page = await limit(guard(pdf.getPage(n)), OPEN_MS, `finding the page took over ${OPEN_MS / 1000} s`, () => {});
    try { return await use(page, guard); }
    catch (error) {
      // A page that stalled may leave pdf.js busy with it: the document is closed so the next page starts clean.
      if (error instanceof SlowPage && open.get(source.key) === entry) { open.delete(source.key); void entry.opening.then(d => d.destroy(), () => {}); }
      throw error;
    }
    finally { page.cleanup(); }
  } finally {
    entry.users--; entry.used = Date.now();
    closeIdle();
  }
}

/**
 * Drawing and OCR one at a time in this server: each can take a gigabyte for a dense sheet. A job that hasn't finished
 * `jobLimits.ms` after its turn came fails as too slow, and the next job takes the turn (8 Dec on Vercel: two requests waited
 * the function's whole 290 s behind one that never settled, and the browser waiting on them gave up).
 */
export const jobLimits = { ms: 100_000 };

/**
 * Memory a server may reach while a job runs (Vercel's are killed at about 2,100 MB, with every job on them), checked every
 * `everyMs`; past it the job is stopped and its documents let go. When the job itself grew the server by `sheetMb` or more,
 * the sheet is too big for any server (9 Dec: Whittier Vol 2 p154, 1.4 million drawing steps, took a fresh server from 180 MB
 * to 2.1 GB in 40 s for a title-block strip, and the title reader asked again after each kill); otherwise this server was
 * already too full, and another may draw it. A sheet past `steps` drawing steps is too big wherever it is read: Whittier's
 * densest ordinary sheets have about 260,000, Vol 2 p154 1,406,120.
 */
export const memoryLimits = { rssMb: 1_800, sheetMb: 1_400, steps: 1_000_000, everyMs: 100 };
/** A sheet that needs more memory than a server has: not asked for again. */
export class TooBig extends Error {}
/** A server too full to finish the job: asked again, where another server may take it. */
export class ServerFull extends Error {}

/** Lets go of the open documents, so pdf.js stops what it was doing with them and the next job opens its file afresh. */
function closeOpen() {
  for (const [key, o] of open) { open.delete(key); void o.opening.then(d => d.destroy(), () => {}); }
}
/** The render being painted, if any: the memory guard counts its drawing steps. */
let drawing: unknown = null;
/** Longest the file may take to open, and a page to be found in it. */
const OPEN_MS = 45_000;
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const asked = Date.now();
  waiting++;
  const run = turn.then(() => {
    waiting--;
    jobNo++; jobStarted = Date.now(); doing = "";
    // Vercel environment variables since 9 Dec for the C allocator: MALLOC_ARENA_MAX=2 (fewer arenas) and
    // MALLOC_MMAP_THRESHOLD_=131072 (a fixed threshold: big buffers, like a sheet's decoded images, are mapped on their own and
    // handed back to the system when freed, instead of staying with the server; alone, MALLOC_ARENA_MAX left a busy server
    // at 1.7 GB). The first job of each server says what was set when the server started.
    const allocator = jobNo === 1 ? `, MALLOC_ARENA_MAX ${process.env.MALLOC_ARENA_MAX ?? "not set"}, MALLOC_MMAP_THRESHOLD_ ${process.env.MALLOC_MMAP_THRESHOLD_ ?? "not set"}` : "";
    console.log(`page job ${jobNo} starts after ${((jobStarted - asked) / 1000).toFixed(1)} s in line (${waiting} behind it, rss ${rssMb()} MB${allocator})`);
    const n = jobNo, beat = setInterval(() => console.log(`page job ${n} still ${doing || "starting"} at ${((Date.now() - jobStarted) / 1000).toFixed(0)} s (rss ${rssMb()} MB)`), 5_000);
    beat.unref?.();
    let timer: ReturnType<typeof setTimeout> | undefined, watch: ReturnType<typeof setInterval> | undefined;
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => {
      console.error(`page job stuck for ${jobLimits.ms / 1000} s while ${doing || "starting"}; rss ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
      closeOpen();
      reject(new SlowPage(`it took over ${jobLimits.ms / 1000} s, ${doing || "starting"}`));
    }, jobLimits.ms); });
    const startMb = rssMb();
    const full = new Promise<never>((_, reject) => { watch = setInterval(() => {
      const now = rssMb(), steps = drawing ? progress(drawing).read : 0;
      if (now < memoryLimits.rssMb && steps < memoryLimits.steps) return;
      clearInterval(watch);
      const grew = now - startMb, sheet = grew >= memoryLimits.sheetMb || steps >= memoryLimits.steps;
      const what = `${doing || "starting"}${steps ? `, ${steps} drawing steps read` : ""}`;
      console.error(`page job ${n} stopped at ${now} MB while ${what}: it grew the server by ${grew} MB from ${startMb} MB; ${sheet ? "the sheet is too big for a server" : "this server was too full"}`);
      closeOpen();
      // What it held is collected once pdf.js has let go of it (locally: 1.86 GB back to 0.94 GB about 4 s later).
      for (const ms of [3_000, 8_000]) setTimeout(() => { if (!jobStarted) collectGarbage(); }, ms).unref?.();
      reject(sheet ? new TooBig(`it needs more memory than a server has (${grew} MB and growing while ${what})`)
        : new ServerFull(`this server had ${startMb} MB in use and reached ${now} MB while ${what}`));
    }, memoryLimits.everyMs); watch.unref?.(); });
    return Promise.race([job(), late, full]).finally(() => {
      clearTimeout(timer); clearInterval(beat); clearInterval(watch);
      const during = collectionsSince(), before = rssMb();
      // What the job left behind is collected before the next one starts (its canvas buffers sit outside JavaScript's heap).
      const after = before >= 400 && collectGarbage() ? rssMb() : before;
      console.log(`page job ${n} ended at ${((Date.now() - jobStarted) / 1000).toFixed(1)} s; ${during.times} collections while painting gave back ${during.freedMb} MB; ${before} MB at the end, ${after} MB after collecting (${memoryNow()})`);
      jobStarted = 0;
    });
  }).finally(giveBack);
  turn = run.catch(() => {});
  return run;
}

/**
 * The server's memory, in bytes, above which a finished job lets go of what pdf.js keeps: its fonts and images (cleanup), and
 * past FREE_ALL_BYTES the open documents too, each holding a block as long as its file (6 Dec on Vercel: a run's drawing
 * reached the function's 2 GB and was killed). Measured locally on Whittier Vol 1: the five Drywall sheets drawn in a row
 * grew to 1.2 GB with the set kept open.
 */
export const CLEANUP_BYTES = 700 * 1024 * 1024, FREE_ALL_BYTES = 1100 * 1024 * 1024;
async function giveBack() {
  const used = process.memoryUsage().rss;
  if (used < CLEANUP_BYTES) return;
  if (used >= FREE_ALL_BYTES) { closeIdle(true); return; }
  for (const [, o] of open) if (!o.users) await o.opening.then(d => d.pdf.cleanup(), () => {});
}

/** A page's size in points, as drawn (turned sheets turned). */
export const pageSize = (source: PdfSource, n: number) =>
  withPage(source, n, async page => { const v = page.getViewport({ scale: 1 }); return { width: v.width, height: v.height }; });

/** Every piece of a page's text with its box (lib/text-anchor pageTextBoxes), and the page's size. */
export const pageWords = (source: PdfSource, n: number): Promise<{ boxes: TextBox[]; width: number; height: number }> =>
  inTurn(() => withPage(source, n, async (page, guard) => {
    const view = page.getViewport({ scale: 1 });
    return { boxes: pageTextBoxes((await guard(page.getTextContent())).items as Parameters<typeof pageTextBoxes>[0], view), width: view.width, height: view.height };
  }));

/**
 * Longest a page may take to be read and painted. Whittier's A-506 (finish schedules) drew in 4 s on a PC but never
 * finished on Vercel (6 Dec): a stalled page now fails with where it stalled, and the server stops waiting for it.
 */
export const PAINT_MS = 90_000;

/** pdf.js's own count of a render's drawing steps: those read so far, and those painted. Not part of its public API. */
type RenderProgress = { _internalRenderTask?: { operatorList?: { fnArray?: unknown[] }; operatorListIdx?: number } };
const progress = (task: unknown) => {
  const inner = (task as RenderProgress)._internalRenderTask;
  return { read: inner?.operatorList?.fnArray?.length ?? 0, painted: inner?.operatorListIdx ?? 0 };
};

/** A page that took too long on the server: the browser draws it instead of asking again. */
export class SlowPage extends Error {}

function limit<T>(work: Promise<T>, ms: number, message: string, onLate: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => { onLate(); reject(new SlowPage(message)); }, ms); })]).finally(() => clearTimeout(timer));
}

async function paint(page: Page, guard: Opened["guard"], width: number, height: number, viewport: ReturnType<Page["getViewport"]>): Promise<Canvas> {
  const started = Date.now();
  // Read and painted in one pass. Reading the drawing steps first on their own (6 Dec, to tell a stalled read from a
  // stalled paint) made pdf.js read the page twice, under two keys, and keep both: every image decoded twice. Whittier
  // Vol 1 p92's 70 stamps are 11 MB each once decoded (5101x546), so the page held 1.6 GB and ran busy servers out of
  // memory (9 Dec). Where a stalled page stopped now comes from pdf.js's own count of the steps read and painted.
  step(`reading and painting page ${page.pageNumber}`);
  const canvas = createCanvas(Math.max(1, width), Math.max(1, height));
  // The print intent, as the browser drew (lib/pdf-paint).
  const task = page.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: canvas.getContext("2d") as unknown as CanvasRenderingContext2D, viewport, intent: "print" });
  drawing = task;
  // The watchdog listens from the first painted chunk (reading alone makes no canvas calls); cont() is pdf.js's own next step.
  task.onContinue = (cont: () => void) => { painting(true); cont(); };
  const where = () => { const p = progress(task); return p.read ? `${p.painted} of the ${p.read} drawing steps read so far painted` : "no drawing step read yet"; };
  try { await limit(guard(task.promise), PAINT_MS, `reading and painting it took over ${PAINT_MS / 1000} s`, () => { console.error(`page ${page.pageNumber} stalled: ${where()}`); task.cancel(); }); }
  finally { painting(false); if (drawing === task) drawing = null; }
  console.log(`page ${page.pageNumber}: ${progress(task).read} steps read and painted at ${width}x${height} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  return canvas;
}

const jpeg = (canvas: Canvas) => { step(`making a ${canvas.width}x${canvas.height} JPEG`); return canvas.encode("jpeg", 82); };
const dataUrl = (bytes: Buffer) => `data:image/jpeg;base64,${bytes.toString("base64")}`;

/**
 * One part of a page, `box` = [x, y, width, height] in 0–1 page fractions, as a JPEG data URL with longest side `size`
 * (lib/project-files-client renderStoredRegion), or drawn at the scale that gives the whole page longest side `pageSize`.
 */
export const renderRegion = (source: PdfSource, n: number, box: Box, size: { size?: number; pageSize?: number }): Promise<{ image: string; aspect: number }> =>
  inTurn(() => withPage(source, n, async (page, guard) => {
    const original = page.getViewport({ scale: 1 });
    const [x, y, w, h] = box;
    const scale = size.pageSize ? size.pageSize / Math.max(original.width, original.height) : size.size! / Math.max(w * original.width, h * original.height);
    const viewport = page.getViewport({ scale, offsetX: -x * original.width * scale, offsetY: -y * original.height * scale });
    const canvas = await paint(page, guard, Math.ceil(w * original.width * scale), Math.ceil(h * original.height * scale), viewport);
    try { return { image: dataUrl(await jpeg(canvas)), aspect: original.width / original.height }; }
    finally { canvas.width = canvas.height = 0; }
  }));

type Part = { jpeg: Buffer; width: number; height: number; box: Box };

/**
 * Several parts of one row of a page drawn as one strip and cut apart (lib/project-files-client renderStoredRow, the same
 * pixel grid: each part's box is given back as drawn, so OCR's word positions land where the words are printed).
 */
async function drawRow(page: Page, guard: Opened["guard"], boxes: Box[], size: number): Promise<Part[]> {
  const { width: W, height: H } = page.getViewport({ scale: 1 });
  const [, y, w0, h] = boxes[0];
  const scale = size / Math.max(w0 * W, h * H);
  const x0 = Math.min(...boxes.map(b => b[0])), x1 = Math.max(...boxes.map(b => b[0] + b[2]));
  const strip = await paint(page, guard, Math.ceil((x1 - x0) * W * scale), Math.ceil(h * H * scale), page.getViewport({ scale, offsetX: -x0 * W * scale, offsetY: -y * H * scale }));
  try {
    const parts: Part[] = [];
    for (const [x, , w] of boxes) {
      const left = Math.round((x - x0) * W * scale), width = Math.max(1, Math.min(Math.ceil(w * W * scale), strip.width - left)), height = strip.height;
      const part = createCanvas(width, height);
      part.getContext("2d").drawImage(strip, left, 0, width, height, 0, 0, width, height);
      parts.push({ jpeg: await jpeg(part), width, height, box: [x0 + left / (W * scale), y, width / (W * scale), height / (H * scale)] });
      part.width = part.height = 0;
    }
    return parts;
  } finally { strip.width = strip.height = 0; }
}

/** The parts of a row as JPEG data URLs (lib/project-files-client RowPart). */
export const renderRow = (source: PdfSource, n: number, boxes: Box[], size: number) =>
  inTurn(() => withPage(source, n, async (page, guard) =>
    (await drawRow(page, guard, boxes, size)).map(p => ({ image: dataUrl(p.jpeg), width: p.width, height: p.height, box: p.box }))));

/**
 * A sheet's own text and lines (lib/page-drawing), read here for the readers that used to open the whole drawing set in the
 * browser to get them (9 Dec): `lines: false` gives its text alone, `clips` adds its clip outlines, `edges` the lines
 * lib/sheet-areas fills areas between, `grid` the grid it fills them on, built from those edges here (Drawing Flip's area
 * finder: Whittier Vol 1 p58's edges were too many to send). The
 * same pdf.js calls the browser made (getTextContent, getOperatorList for display), so the readers get the same lines.
 */
export const pageDrawing = (source: PdfSource, n: number, options: { lines?: boolean; clips?: boolean; edges?: boolean; grid?: boolean } = {}): Promise<PackedDrawing> =>
  inTurn(() => withPage(source, n, async (page, guard) => {
    const pdfjs = await serverPdfjs(), OPS = pdfjs.OPS as unknown as Record<string, number>;
    const view = page.getViewport({ scale: 1 });
    step(`reading page ${n}'s text`);
    const { items } = await guard(page.getTextContent());
    const lines = options.lines !== false;
    if (!lines && !options.edges && !options.grid) return packDrawing({ view: pageView(view.width, view.height, view.transform), items: textItems(items), segments: [], curves: [], fills: [] });
    step(`reading page ${n}'s lines`);
    const ops = await guard(page.getOperatorList());
    step(`working out page ${n}'s ${ops.fnArray.length} drawing steps`);
    const vectors = lines ? vectorsFromOperators(ops, OPS, view.transform, options.clips === true) : { segments: [], curves: [], fills: [], clips: [] };
    const edges = options.edges || options.grid ? sheetEdges(ops, OPS, view.transform) : [];
    if (options.grid) step(`drawing page ${n}'s ${edges.length} area edges into a grid`);
    return packDrawing({
      view: pageView(view.width, view.height, view.transform), items: textItems(items),
      segments: vectors.segments, curves: vectors.curves, fills: vectors.fills,
      ...(options.clips ? { clips: vectors.clips ?? [] } : {}),
      ...(options.edges ? { edges } : {}),
      ...(options.grid ? { grid: edges.length ? boundaryGrid(edges, { width: view.width, height: view.height }) : null } : {}),
    });
  }));

/** The symbols drawn around tags on a sheet (lib/tag-symbols symbolsAround, for Drawing Flip's tag search), read here. */
export const pageSymbols = (source: PdfSource, n: number, targets: SymbolTarget[]): Promise<SymbolRead[]> =>
  inTurn(() => withPage(source, n, async (page, guard) => {
    const pdfjs = await serverPdfjs();
    step(`reading page ${n}'s lines for ${targets.length} tag symbols`);
    const ops = await guard(page.getOperatorList());
    return symbolsAround(ops, pdfjs.OPS as unknown as Record<string, number>, page.getViewport({ scale: 1 }).transform, targets);
  }));

/**
 * One part of a page as gray pixels, 0 black to 255 white, at `pxPerPt` pixels per page point (lib/project-files-client
 * renderStoredGray, for the facade reader): the same drawing as the browser's, no JPEG in between.
 */
export const pageGray = (source: PdfSource, n: number, box: Box, pxPerPt: number): Promise<{ width: number; height: number; data: Uint8Array }> =>
  inTurn(() => withPage(source, n, async (page, guard) => {
    const original = page.getViewport({ scale: 1 });
    const [x, y, w, h] = box;
    const viewport = page.getViewport({ scale: pxPerPt, offsetX: -x * original.width * pxPerPt, offsetY: -y * original.height * pxPerPt });
    const canvas = await paint(page, guard, Math.ceil(w * original.width * pxPerPt), Math.ceil(h * original.height * pxPerPt), viewport);
    try {
      const rgba = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data, data = new Uint8Array(canvas.width * canvas.height);
      for (let i = 0; i < data.length; i++) data[i] = (rgba[i * 4] * 299 + rgba[i * 4 + 1] * 587 + rgba[i * 4 + 2] * 114) / 1000;
      return { width: canvas.width, height: canvas.height, data };
    } finally { canvas.width = canvas.height = 0; }
  }));

type OcrWorker = Awaited<ReturnType<typeof import("tesseract.js")["createWorker"]>>;
let ocr: Promise<OcrWorker> | null = null;
let ocrIdle: ReturnType<typeof setTimeout> | null = null;
/** How long the OCR engine may take to start (its English model fetched once per server), and to read one tile. */
const OCR_START_MS = 60_000, OCR_TILE_MS = 90_000;
function within<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })]).finally(() => clearTimeout(timer));
}
/** The OCR worker ends once unused this long, giving back the 100 MB or more it grows to. */
const OCR_IDLE_MS = 30_000;

function ocrWorker(): Promise<OcrWorker> {
  if (ocrIdle) { clearTimeout(ocrIdle); ocrIdle = null; }
  ocr ??= (async () => {
    // Never true: names the worker thread's libraries for the build (lib/ocr-worker-libraries).
    if (process.env.STRUCTOR_OCR_LIBRARIES === "load") await ocrWorkerLibraries();
    const { createWorker, PSM } = await import("tesseract.js");
    // The English model the browser used (jsDelivr's 4.0.0_best_int), kept in the server's temporary folder once fetched.
    // A worker thread that can't start never answers (6 Dec on Vercel: a library left out of the build, and the request
    // waited until it timed out at 5 minutes), so its start is given a minute.
    const made = await within(createWorker("eng", undefined, { cachePath: tmpdir() }), OCR_START_MS, "The OCR engine didn't start on the server.");
    await made.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, debug_file: "/dev/null" });
    return made;
  })();
  ocr.catch(() => { ocr = null; });
  return ocr;
}
function restOcr() {
  if (ocrIdle) clearTimeout(ocrIdle);
  ocrIdle = setTimeout(() => { const ending = ocr; ocr = null; ocrIdle = null; void ending?.then(w => w.terminate(), () => {}); }, OCR_IDLE_MS);
  ocrIdle.unref?.();
}

/**
 * The words in each part of a row of a page, read by OCR (lib/sheet-ocr): the row drawn as one strip at `size`, cut into
 * the parts, each read as the JPEG the browser read, Tesseract's words with their confidence and box in the part's pixels.
 */
export const ocrRow = (source: PdfSource, n: number, boxes: Box[], size: number): Promise<OcrTile[]> =>
  inTurn(async () => {
    try {
      const parts = await withPage(source, n, (page, guard) => drawRow(page, guard, boxes, size));
      step(`starting OCR on page ${n}`);
      const worker = await ocrWorker();
      const tiles: OcrTile[] = [];
      for (const [k, part] of parts.entries()) {
        step(`reading part ${k + 1} of ${parts.length} of page ${n} by OCR`);
        const { data } = await within(worker.recognize(part.jpeg, {}, { blocks: true }), OCR_TILE_MS, "OCR took too long on a tile.").catch(error => {
          // A worker that stopped answering is ended, so the next request starts a fresh one.
          if (ocr) { const ending = ocr; ocr = null; void ending.then(w => w.terminate(), () => {}); }
          throw error;
        });
        const words = (data.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words)));
        const [x, y, width, height] = part.box;
        tiles.push({ box: { x, y, width, height }, width: part.width, height: part.height, words: words.map(word => ({ text: word.text, confidence: word.confidence, bbox: word.bbox })) });
      }
      return tiles;
    } finally { restOcr(); }
  });

/** Closes every open document and the OCR worker (the checks, so Node can exit). */
export async function closeServerPages(): Promise<void> {
  closeIdle(true);
  if (ocrIdle) clearTimeout(ocrIdle);
  const ending = ocr; ocr = null; ocrIdle = null;
  await ending?.then(w => w.terminate(), () => {});
}

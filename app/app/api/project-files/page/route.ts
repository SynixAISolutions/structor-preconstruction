import { validId } from "../../../../lib/project-files";
import { readIndex } from "../../../../lib/project-files-store";
import { gzipSync } from "node:zlib";
import { ocrRow, pageDrawing, pageGray, pageSize, pageSymbols, pageWords, renderRegion, renderRow, ServerFull, SlowPage, TooBig, type PdfSource } from "../../../../lib/server-pages";
import { storedRanges } from "../../../../lib/server-pdfjs";
import type { SymbolTarget } from "../../../../lib/tag-symbols";

// One page of a stored PDF drawn, laid out or read by OCR on the server (lib/server-pages, 6 Dec), so the AI scope run
// never opens a PDF in the browser. The document is looked up in the project's files; its bytes come straight from the
// private store, in the ranges the page needs.
export const runtime = "nodejs";
// Its own function, apart from /api/ai: Vercel puts routes with the same settings in one function, and on 6 Dec the AI
// scope run's requests and the sheets drawn here shared its 2 GB until it was killed (exit 137, logged under /api/ai).
// A limit no other route has keeps it apart (the upload reader has its own, 280 s).
export const maxDuration = 290;

type Box = [number, number, number, number];
const OPS = ["size", "words", "render", "row", "ocr", "drawing", "symbols", "gray"] as const;
/**
 * Largest picture asked for, in pixels on its longest side: a JPEG of it stays well under a function's 4.5 MB answer (the
 * densest Whittier sheet at 3,600 px, a sheet opened full size in Drawing Flip, is 2.1 MB).
 */
const MAX_SIZE = 4000;
const MAX_PARTS = 8;
/** Gray pixels asked for at once (the facade reader asks for at most 8 million), and tags whose symbols are read at once. */
const MAX_GRAY_PIXELS = 9_000_000, MAX_TARGETS = 5_000;
/** A function's answer may be 4.5 MB: answers bigger than this, gzipped, are refused rather than cut off. */
const MAX_ANSWER = 4_200_000;

/** A big answer (a sheet's lines, gray pixels) sent gzipped: 19 MB of the densest Whittier sheet's lines is 1.9 MB. */
function packed(body: unknown): Response {
  const zipped = gzipSync(JSON.stringify(body));
  if (zipped.length > MAX_ANSWER) return Response.json({ error: `The answer is too big to send (${(zipped.length / 1e6).toFixed(1)} MB).` }, { status: 413 });
  return new Response(zipped, { headers: { "content-type": "application/json", "content-encoding": "gzip", "cache-control": "no-store" } });
}

const isBox = (b: unknown): b is Box => Array.isArray(b) && b.length === 4 && b.every(v => typeof v === "number" && Number.isFinite(v))
  && b[0] >= 0 && b[1] >= 0 && b[2] > 0 && b[3] > 0 && b[0] + b[2] <= 1.0001 && b[1] + b[3] <= 1.0001;
const isTarget = (t: unknown): t is SymbolTarget => !!t && typeof t === "object" && Array.isArray((t as SymbolTarget).box) && (t as SymbolTarget).box.length === 4
  && (t as SymbolTarget).box.every(v => typeof v === "number" && Number.isFinite(v)) && typeof (t as SymbolTarget).size === "number" && Number.isFinite((t as SymbolTarget).size);
const isSize = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 16 && n <= MAX_SIZE;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { projectId?: unknown; docId?: unknown; page?: unknown; op?: unknown; box?: unknown; boxes?: unknown; size?: unknown; pageSize?: unknown; lines?: unknown; clips?: unknown; edges?: unknown; grid?: unknown; targets?: unknown; pxPerPt?: unknown } | null;
  const { projectId, docId, page, op, box, boxes, size, pageSize: wholeSize, lines, clips, edges, grid, targets, pxPerPt } = body ?? {};
  if (!validId(projectId) || !validId(docId) || !Number.isInteger(page) || (page as number) < 1 || !OPS.includes(op as typeof OPS[number])) {
    return Response.json({ error: "Name the project, the file, the page and what to do with it." }, { status: 400 });
  }
  if (op === "render" && (!isBox(box) || (size === undefined) === (wholeSize === undefined) || (size !== undefined && !isSize(size)) || (wholeSize !== undefined && !isSize(wholeSize)))) {
    return Response.json({ error: `Give a part of the page and a size of at most ${MAX_SIZE} pixels.` }, { status: 400 });
  }
  if ((op === "row" || op === "ocr") && (!Array.isArray(boxes) || !boxes.length || boxes.length > MAX_PARTS || !boxes.every(isBox) || !isSize(size))) {
    return Response.json({ error: `Give 1 to ${MAX_PARTS} parts of one row of the page and a size of at most ${MAX_SIZE} pixels.` }, { status: 400 });
  }
  if (op === "symbols" && (!Array.isArray(targets) || targets.length > MAX_TARGETS || !targets.every(isTarget))) {
    return Response.json({ error: `Give up to ${MAX_TARGETS} tags, each a box on the page in points and a print size.` }, { status: 400 });
  }
  if (op === "gray" && (!isBox(box) || typeof pxPerPt !== "number" || !(pxPerPt > 0 && pxPerPt <= 4))) {
    return Response.json({ error: "Give a part of the page and a resolution of at most 4 pixels per point." }, { status: 400 });
  }
  const doc = (await readIndex(projectId)).documents.find(d => d.id === docId) ?? (await readIndex(projectId, true)).documents.find(d => d.id === docId);
  if (!doc) return Response.json({ error: "No such document." }, { status: 404 });
  const source: PdfSource = { key: doc.sourceUrl, size: doc.size, read: storedRanges(doc.sourceUrl, process.env.BLOB_READ_WRITE_TOKEN, doc.name) };
  const n = page as number;
  try {
    switch (op) {
      case "size": return Response.json(await pageSize(source, n));
      case "words": return Response.json(await pageWords(source, n));
      case "render": return Response.json(await renderRegion(source, n, box as Box, wholeSize !== undefined ? { pageSize: wholeSize as number } : { size: size as number }));
      case "row": return Response.json(await renderRow(source, n, boxes as Box[], size as number));
      case "drawing": return packed(await pageDrawing(source, n, { lines: lines !== false, clips: clips === true, edges: edges === true, grid: grid === true }));
      case "symbols": return Response.json(await pageSymbols(source, n, targets as SymbolTarget[]));
      case "gray": {
        const [, , w, h] = box as Box, sheet = await pageSize(source, n), pixels = Math.ceil(w * sheet.width * (pxPerPt as number)) * Math.ceil(h * sheet.height * (pxPerPt as number));
        if (pixels > MAX_GRAY_PIXELS) return Response.json({ error: `That part is ${Math.round(pixels / 1e6)} million pixels; at most ${MAX_GRAY_PIXELS / 1e6} million.` }, { status: 400 });
        const gray = await pageGray(source, n, box as Box, pxPerPt as number);
        return packed({ width: gray.width, height: gray.height, data: Buffer.from(gray.data).toString("base64") });
      }
      default: return Response.json(await ocrRow(source, n, boxes as Box[], size as number));
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error(`page ${op} ${projectId}/${docId} p${n}`, error);
    // A sheet that needs more memory than a server has (9 Dec: Whittier Vol 2 p154): not asked for again.
    if (error instanceof TooBig) return Response.json({ error: `Page ${n} of ${doc.name} is too big to draw on the server: ${message}.`, tooBig: true }, { status: 422 });
    // A server too full to finish: asked again, where another server may take it.
    if (error instanceof ServerFull) return Response.json({ error: `Page ${n} of ${doc.name} could not be drawn: ${message}.` }, { status: 503 });
    // A page too slow for the server: asked once more, then given up (422).
    if (error instanceof SlowPage) return Response.json({ error: `Page ${n} of ${doc.name} was too slow to draw on the server: ${message}.`, drawHere: true }, { status: 422 });
    return Response.json({ error: `Page ${n} of ${doc.name} could not be ${op === "ocr" ? "read" : "drawn"} on the server (${message}).` }, { status: /no page/.test(message) ? 400 : 500 });
  }
}

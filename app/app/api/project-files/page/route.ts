import { validId } from "../../../../lib/project-files";
import { readIndex } from "../../../../lib/project-files-store";
import { fetchRange } from "../../../../lib/range-fetch";
import { ocrRow, pageSize, pageWords, renderRegion, renderRow, SlowPage, type PdfSource } from "../../../../lib/server-pages";

// One page of a stored PDF drawn, laid out or read by OCR on the server (lib/server-pages, 6 Dec), so the AI scope run
// never opens a PDF in the browser. The document is looked up in the project's files; its bytes come straight from the
// private store, in the ranges the page needs.
export const runtime = "nodejs";
// Its own function, apart from /api/ai: Vercel puts routes with the same settings in one function, and on 6 Dec the AI
// scope run's requests and the sheets drawn here shared its 2 GB until it was killed (exit 137, logged under /api/ai).
// A limit no other route has keeps it apart (the upload reader has its own, 280 s).
export const maxDuration = 290;

type Box = [number, number, number, number];
const OPS = ["size", "words", "render", "row", "ocr"] as const;
/** Largest picture asked for, in pixels on its longest side: a JPEG of it stays well under a function's 4.5 MB answer. */
const MAX_SIZE = 3000;
const MAX_PARTS = 8;

const isBox = (b: unknown): b is Box => Array.isArray(b) && b.length === 4 && b.every(v => typeof v === "number" && Number.isFinite(v))
  && b[0] >= 0 && b[1] >= 0 && b[2] > 0 && b[3] > 0 && b[0] + b[2] <= 1.0001 && b[1] + b[3] <= 1.0001;
const isSize = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 16 && n <= MAX_SIZE;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { projectId?: unknown; docId?: unknown; page?: unknown; op?: unknown; box?: unknown; boxes?: unknown; size?: unknown; pageSize?: unknown } | null;
  const { projectId, docId, page, op, box, boxes, size, pageSize: wholeSize } = body ?? {};
  if (!validId(projectId) || !validId(docId) || !Number.isInteger(page) || (page as number) < 1 || !OPS.includes(op as typeof OPS[number])) {
    return Response.json({ error: "Name the project, the file, the page and what to do with it." }, { status: 400 });
  }
  if (op === "render" && (!isBox(box) || (size === undefined) === (wholeSize === undefined) || (size !== undefined && !isSize(size)) || (wholeSize !== undefined && !isSize(wholeSize)))) {
    return Response.json({ error: `Give a part of the page and a size of at most ${MAX_SIZE} pixels.` }, { status: 400 });
  }
  if ((op === "row" || op === "ocr") && (!Array.isArray(boxes) || !boxes.length || boxes.length > MAX_PARTS || !boxes.every(isBox) || !isSize(size))) {
    return Response.json({ error: `Give 1 to ${MAX_PARTS} parts of one row of the page and a size of at most ${MAX_SIZE} pixels.` }, { status: 400 });
  }
  const doc = (await readIndex(projectId)).documents.find(d => d.id === docId) ?? (await readIndex(projectId, true)).documents.find(d => d.id === docId);
  if (!doc) return Response.json({ error: "No such document." }, { status: 404 });
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const get: typeof fetch = (input, init) => fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), authorization: `Bearer ${token}` } });
  const source: PdfSource = { key: doc.sourceUrl, size: doc.size, read: (begin, end) => fetchRange(doc.sourceUrl, begin, end, undefined, get) };
  const n = page as number;
  try {
    switch (op) {
      case "size": return Response.json(await pageSize(source, n));
      case "words": return Response.json(await pageWords(source, n));
      case "render": return Response.json(await renderRegion(source, n, box as Box, wholeSize !== undefined ? { pageSize: wholeSize as number } : { size: size as number }));
      case "row": return Response.json(await renderRow(source, n, boxes as Box[], size as number));
      default: return Response.json(await ocrRow(source, n, boxes as Box[], size as number));
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error(`page ${op} ${projectId}/${docId} p${n}`, error);
    // A page too slow for the server is drawn by the browser (422 tells it not to ask again).
    if (error instanceof SlowPage) return Response.json({ error: `Page ${n} of ${doc.name} was too slow to draw on the server: ${message}.`, drawHere: true }, { status: 422 });
    return Response.json({ error: `Page ${n} of ${doc.name} could not be ${op === "ocr" ? "read" : "drawn"} on the server (${message}).` }, { status: /no page/.test(message) ? 400 : 500 });
  }
}

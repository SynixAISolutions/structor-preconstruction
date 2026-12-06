import { readPdfPages } from "../../../../lib/pdf-page-text";
import { fetchRange } from "../../../../lib/range-fetch";
import { MAX_READ_PAGES, MAX_SOURCE_BYTES, sourcePath, validId, type DocKind } from "../../../../lib/project-files";

// The text of a batch of pages of a PDF just uploaded to a project (lib/pdf-page-text), read here from byte ranges of the
// stored copy so the browser never has to hold the whole file (5 Dec: Marcel's Whittier upload, "Array buffer allocation
// failed"). The browser asks for every batch, then saves the text and registers the file as before.
export const runtime = "nodejs";
// Its own function, apart from /api/ai and the page route (app/api/project-files/page: a limit no other route has).
export const maxDuration = 280;

const KINDS: DocKind[] = ["drawings", "manual", "other"];
const whole = (n: unknown, min: number, max: number): n is number => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { projectId?: unknown; docId?: unknown; url?: unknown; size?: unknown; kind?: unknown; first?: unknown; last?: unknown } | null;
  const { projectId, docId, url, size, kind, first, last } = body ?? {};
  if (!validId(projectId) || !validId(docId) || typeof url !== "string" || !KINDS.includes(kind as DocKind)) return Response.json({ error: "Name the project, the file and its kind." }, { status: 400 });
  if (!whole(size, 1, MAX_SOURCE_BYTES) || !whole(first, 1, 100_000) || !whole(last, first as number, (first as number) + MAX_READ_PAGES - 1)) return Response.json({ error: `Ask for at most ${MAX_READ_PAGES} pages of a stored PDF.` }, { status: 400 });
  // Only the project's own stored copy of this file, and the store's key is only ever sent to the store.
  let source: URL;
  try { source = new URL(url); } catch { return Response.json({ error: "That isn't a stored file." }, { status: 400 }); }
  if (source.protocol !== "https:" || !source.hostname.endsWith(".blob.vercel-storage.com") || decodeURIComponent(source.pathname) !== `/${sourcePath(projectId, docId)}`) {
    return Response.json({ error: "That isn't this project's stored file." }, { status: 400 });
  }
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const get: typeof fetch = (input, init) => fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), authorization: `Bearer ${token}` } });
  try {
    const read = await readPdfPages(size, (begin, end) => fetchRange(source.toString(), begin, end, undefined, get), kind as DocKind, first, last);
    return Response.json(read);
  } catch (error) {
    console.error(`read ${projectId}/${docId} pages ${first}-${last}`, error);
    return Response.json({ error: `Pages ${first} to ${last} could not be read (${error instanceof Error ? error.message : "unknown error"}).` }, { status: 500 });
  }
}

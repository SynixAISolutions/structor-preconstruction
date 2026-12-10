import { renameForProject } from "../../../../lib/demo-names";
import { mayChangeWork } from "../../../../lib/request-session";
import { validId, type PageText } from "../../../../lib/project-files";
import { readBlocks, saveBlocks } from "../../../../lib/project-files-store";

// A drawing set's sheets laid out in blocks (lib/sheet-blocks), in chunks of pages beside their page text: laid out once
// in a browser, the first time every sheet is read, and kept for everyone (lib/sheet-reference-client).
export const runtime = "nodejs";

const json = (body: unknown, status = 200) => Response.json(body, { status });

/** A chunk's laid-out pages; none yet is an empty list, not an error. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const [projectId, docId, chunk] = [q.get("project"), q.get("doc"), Number(q.get("chunk"))];
  if (!validId(projectId) || !validId(docId) || !Number.isInteger(chunk) || chunk < 0) return json({ error: "Name the project, document and chunk." }, 400);
  const pages = await readBlocks(projectId, docId, chunk);
  return Response.json(renameForProject(projectId, pages ?? []), { headers: { "cache-control": "private, no-cache" } });
}

/** Pages laid out in a browser, put into their chunk; a page laid out again replaces its old blocks. */
export async function POST(request: Request) {
  const refused = await mayChangeWork(request, "store the sheets' layout");
  if (refused) return refused;
  const raw = await request.text();
  if (raw.length > 4_000_000) return json({ error: "Send fewer pages at a time." }, 413);
  let body: { projectId?: unknown; docId?: unknown; chunk?: unknown; pages?: unknown };
  try { body = JSON.parse(raw); } catch { return json({ error: "The request isn't valid JSON." }, 400); }
  const { projectId, docId, chunk } = body;
  if (!validId(projectId) || !validId(docId) || !Number.isInteger(chunk) || (chunk as number) < 0) return json({ error: "Name the project, document and chunk." }, 400);
  const pages = (Array.isArray(body.pages) ? body.pages : []).filter((p: any): p is PageText => Number.isInteger(p?.page) && p.page > 0 && typeof p.text === "string").map(p => ({ page: p.page, text: p.text.slice(0, 200_000) }));
  if (!pages.length) return json({ saved: 0 });
  return json({ saved: await saveBlocks(projectId, docId, chunk as number, pages) });
}

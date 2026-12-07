// Server side of Project files: the per-project index and page text in the private Blob store, and
// byte ranges of the original PDFs. Only reached through /api/project-files, behind the demo password.

import { del, get, list, put } from "@vercel/blob";
import { blobRoot, blocksPath, emptyIndex, filesStillUsed, hashPath, indexPath, MAX_RANGE_BYTES, renameSeries, textPath, textSource, upsertDocument, type DocKind, type PageText, type ProjectFileIndex, type StoredDocument } from "./project-files";
import { BLOCKS_VERSION } from "./sheet-blocks";

async function readJson<T>(pathname: string): Promise<T | null> {
  const result = await get(pathname, { access: "private", useCache: false }).catch(() => null);
  if (!result || result.statusCode !== 200) return null;
  return await new Response(result.stream).json() as T;
}

const writeJson = (pathname: string, value: unknown) =>
  put(pathname, JSON.stringify(value), { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json" });

// ponytail: index cached per server instance for 30 s; range requests read it on every page load.
const cache = new Map<string, { at: number; index: ProjectFileIndex }>();

export async function readIndex(projectId: string, fresh = false): Promise<ProjectFileIndex> {
  const hit = cache.get(projectId);
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.index;
  const index = await readJson<ProjectFileIndex>(indexPath(projectId)) ?? emptyIndex(projectId);
  cache.set(projectId, { at: Date.now(), index });
  return index;
}

async function writeIndex(index: ProjectFileIndex) {
  await writeJson(indexPath(index.projectId), index);
  cache.set(index.projectId, { at: Date.now(), index });
  return index;
}

// ponytail: read-modify-write without a lock; two uploads finishing in the same instant could drop one entry.
export async function registerDocument(doc: StoredDocument) {
  const index = await writeIndex(upsertDocument(await readIndex(doc.projectId, true), doc));
  // A newly stored PDF is remembered by its fingerprint, so an identical upload can reuse it (findCopy).
  if (doc.hash && !doc.textFrom) await writeJson(hashPath(doc.hash), { projectId: doc.projectId, docId: doc.id }).catch(() => null);
  return index;
}

/**
 * The stored copy of a PDF with this fingerprint, size and kind, if it is still there: its upload is still in its
 * project's files and its page text can be read. Null when the copy was removed or never stored.
 */
export async function findCopy(hash: string, size: number, kind: DocKind): Promise<StoredDocument | null> {
  const at = await readJson<{ projectId: string; docId: string }>(hashPath(hash));
  if (!at) return null;
  const copy = (await readIndex(at.projectId, true)).documents.find(d => d.id === at.docId);
  if (!copy || copy.hash !== hash || copy.size !== size || copy.kind !== kind) return null;
  const text = textSource(copy);
  if (copy.textChunks && !(await readText(text.projectId, text.docId, 0))) return null;
  return copy;
}
/** Renames every revision of a file (lib/project-files renameSeries). */
export const renameDocument = async (projectId: string, series: string, name: unknown) => writeIndex(renameSeries(await readIndex(projectId, true), series, name));

export async function updateDocument(projectId: string, docId: string, change: (doc: StoredDocument) => StoredDocument) {
  const index = await readIndex(projectId, true);
  const doc = index.documents.find(d => d.id === docId);
  if (!doc) throw new Error("No such document.");
  return writeIndex(upsertDocument(index, change(doc)));
}

export async function removeDocument(projectId: string, docId: string) {
  const index = await readIndex(projectId, true);
  const doc = index.documents.find(d => d.id === docId);
  if (!doc) return index;
  const next = await writeIndex({ ...index, documents: index.documents.filter(d => d.id !== docId), updatedAt: new Date().toISOString() });
  // A fingerprinted PDF may be reused by other uploads (findCopy), so its stored copy stays; only the entry goes.
  if (!doc.hash && !doc.textFrom) await del([doc.sourceUrl, ...Array.from({ length: doc.textChunks }, (_, n) => [textPath(projectId, docId, n), blocksPath(projectId, docId, n, BLOCKS_VERSION)]).flat()]).catch(() => {});
  return next;
}

/** Every stored blob's pathname under a prefix, all pages of the listing. */
async function pathsUnder(prefix: string): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    out.push(...page.blobs.map(b => b.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}
/** Every other project's files (each project folder's index). */
async function otherProjectsFiles(projectId: string): Promise<StoredDocument[]> {
  const folders: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: "project-files/", mode: "folded", cursor, limit: 1000 });
    folders.push(...page.folders);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  const ids = folders.map(f => f.replace(/^project-files\//, "").replace(/\/$/, "")).filter(id => id && id !== projectId);
  return (await Promise.all(ids.map(id => readIndex(id, true).catch(() => null)))).flatMap(index => index?.documents ?? []);
}

/**
 * Deletes everything a deleted project stored (Danial, 19 Nov: "make sure the delete button deletes the project
 * completely"): its file list, PDFs, page text and their fingerprints, its notes, the bids subcontractors uploaded and its
 * clarification requests. A PDF another project reused stays, with its page text, and that project gets its fingerprint
 * (lib/project-files filesStillUsed). Resolves to how many stored files went and how many stayed for other projects.
 */
export async function removeProject(projectId: string): Promise<{ removed: number; kept: number }> {
  const index = await readIndex(projectId, true);
  const used = filesStillUsed(projectId, index.documents, await otherProjectsFiles(projectId));
  const keep = used.map(u => `${blobRoot(projectId)}/${u.doc.id}/`);
  for (const { doc, usedBy } of used) if (doc.hash) await writeJson(hashPath(doc.hash), { projectId: usedBy.projectId, docId: usedBy.id }).catch(() => null);
  // The fingerprints that point at this project's files, other than the ones handed on.
  const pointers = (await Promise.all(index.documents.filter(d => d.hash && !d.textFrom && !used.some(u => u.doc.id === d.id)).map(async d => {
    const at = await readJson<{ projectId: string; docId: string }>(hashPath(d.hash!));
    return at?.projectId === projectId ? [hashPath(d.hash!)] : [];
  }))).flat();
  const stored = (await Promise.all([`${blobRoot(projectId)}/`, `bid-files/${projectId}/`, `clarifications/${projectId}/`].map(pathsUnder))).flat();
  const gone = [...stored.filter(p => !keep.some(k => p.startsWith(k))), ...pointers];
  for (let i = 0; i < gone.length; i += 100) await del(gone.slice(i, i + 100));
  cache.delete(projectId);
  return { removed: gone.length, kept: used.length };
}

export const saveText = (projectId: string, docId: string, chunk: number, pages: PageText[]) => writeJson(textPath(projectId, docId, chunk), pages);
export const readText = (projectId: string, docId: string, chunk: number) => readJson<PageText[]>(textPath(projectId, docId, chunk));

export const readBlocks = (projectId: string, docId: string, chunk: number) => readJson<PageText[]>(blocksPath(projectId, docId, chunk, BLOCKS_VERSION));
/** Pages laid out in blocks put into their stored chunk, a page laid out again replacing its old blocks. */
export async function saveBlocks(projectId: string, docId: string, chunk: number, pages: PageText[]): Promise<number> {
  const merged = new Map((await readBlocks(projectId, docId, chunk) ?? []).map(p => [p.page, p]));
  for (const p of pages) merged.set(p.page, { page: p.page, text: p.text });
  await writeJson(blocksPath(projectId, docId, chunk, BLOCKS_VERSION), [...merged.values()].sort((a, b) => a.page - b.page));
  return pages.length;
}

/** A byte range of a stored PDF, straight from the private store. */
export async function sourceRange(doc: StoredDocument, range: string | null): Promise<Response> {
  const match = /^bytes=(\d+)-(\d+)$/.exec(range ?? "");
  if (!match) return new Response("Ask for a byte range, e.g. bytes=0-1048575.", { status: 416 });
  const [start, end] = [Number(match[1]), Number(match[2])];
  if (end < start || end - start + 1 > MAX_RANGE_BYTES || end >= doc.size) return new Response("Range too large or outside the file.", { status: 416 });
  const upstream = await fetch(doc.sourceUrl, { headers: { authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`, range: `bytes=${start}-${end}` } });
  if (upstream.status !== 206) { await upstream.body?.cancel(); return new Response("The stored file could not be read.", { status: 502 }); }
  return new Response(upstream.body, {
    status: 206,
    headers: { "content-type": "application/pdf", "content-range": `bytes ${start}-${end}/${doc.size}`, "content-length": String(end - start + 1), "cache-control": "private, max-age=86400, immutable" },
  });
}

"use client";

// Browser side of Project files: list a project's stored documents, upload a PDF once (straight to the
// private store, then its page text), and render any page later from byte ranges of the original —
// no file picker. Every AI reading and source pop-up goes through here.

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { upload } from "@vercel/blob/client";
import { SECTIONS_VERSION, storedSections } from "./manual-sections";
import { aiJob, readTitleBlock } from "./ai-more-client";
import { rfpPages, type RfpFact } from "./rfp";
import type { OwnerBudgetLine } from "./owner-budget";
import { MAX_REQUIREMENT_PAGES, requirementBatches, type FoundRequirement } from "./rfp-requirements";
import { inAiPool } from "./ai-pool";
import { useActiveProject } from "./project-scope";
import { pageTextBoxes, type TextBox } from "./text-anchor";
import { paintPage } from "./pdf-paint";
import { combineTitleReads, fillTitles, needsSecondLook, SHEET_TITLES_VERSION, sheetsNeedingTitles, takeTitleBlock, TITLE_CORNER, TITLE_STRIP, type TitleRead } from "./sheet-titles";
import { freeCanvas, openLocalPdf, PAGES_PER_OPEN, pdfDecoders, retryOnMemory } from "./local-pdf";
import { drawingPages, pageTurn } from "./page-turns";
import { documentKeeper, SWEEP_EVERY_MS } from "./pdf-keeper";
import { keepPageImage, keepPageWords, keptPageImage, keptPageWords, pageImageKey, pageWordsKey } from "./page-image-cache";
import { fetchWholeRange } from "./range-fetch";
import { sha256OfBlob } from "./sha256";
import { pageView, textItems, unpackDrawing, type PackedDrawing, type PageDrawing } from "./page-drawing";
import { vectorsFromOperators } from "./plan-vectors";
import { boundaryGrid, sheetEdges } from "./sheet-areas";
import { symbolsAround, type SymbolRead, type SymbolTarget } from "./tag-symbols";
import {
  chunkFor, emptyIndex, kindForCategory, MAX_RANGE_BYTES, READ_BATCH_PAGES, sourcePath, TEXT_CHUNK,
  textSource, type PageText, type ProjectFileIndex, type StoredDocument, type StoredSheet,
} from "./project-files";

// ── Index (one shared copy per project) ─────────────────────────────────────

const indexes = new Map<string, ProjectFileIndex>();
const loading = new Map<string, Promise<ProjectFileIndex>>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

async function api<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  const body = await response.json().catch(() => ({ error: `Request failed (${response.status}).` }));
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status}).`);
  return body as T;
}

// ── Pages on the server ─────────────────────────────────────────────────────

/**
 * Whether the AI's sheets are drawn, laid out and read by OCR on the server (6 Dec; app/api/project-files/page), so the run
 * never opens a PDF in this tab. On unless this browser is set to do it itself, to compare the two: localStorage
 * "structor-pages" = "browser". The viewer still draws the sheet someone opens here, one at a time.
 */
export function pagesOnServer(): boolean {
  try { return typeof localStorage === "undefined" || localStorage.getItem("structor-pages") !== "browser"; } catch { return true; }
}

/** Largest picture the server draws, in pixels on its longest side (app/api/project-files/page): bigger ones are asked at this size. */
const SERVER_MAX_SIZE = 4000;
/** Page requests this tab keeps going at once: each is a sheet drawn or read on the server, a few seconds to half a minute. */
export const PAGE_CALLS_AT_ONCE = 4;
/** Waits before asking again when the server fails, is busy or ran out of time: about 40 seconds in all. */
export const PAGE_RETRY_MS = [2_000, 8_000, 30_000];
type PageOp = "size" | "words" | "render" | "row" | "ocr" | "drawing" | "symbols" | "gray";
let pageCallsOpen = 0;
const pageCallsWaiting: (() => void)[] = [];

/**
 * A page of a stored PDF drawn, laid out or read on the server. Server errors, 429s and dropped connections are tried again
 * after each wait; other answers (signed out, no such page) fail at once. `get` is the request (the checks give their own).
 */
/**
 * How long this tab waits for the server to draw or OCR-read a page before asking again (a page takes 3 to 25 s there).
 * A page that doesn't come back is asked again, on the server, and never drawn in this tab instead (8 Dec, Marcel: a
 * Vercel instance ran out of memory, two requests hung, and the rule of 6 Dec, "draw everything here for ten minutes after
 * a page that didn't come back", put both Whittier drawing sets and the OCR in his tab, which ran out of memory every
 * time he opened the project). Danial, 8 Dec: the AI does nothing on the estimator's computer, all of it on the servers.
 */
export const pageServerLimits = { drawMs: 120_000 };
const DRAW_OPS = new Set<PageOp>(["render", "row", "ocr", "drawing", "symbols", "gray"]);
/** Whether this tab's sheets are drawn on the server: always, unless the browser is set to draw them itself (pagesOnServer). */
export const drawingOnServer = () => pagesOnServer();

export async function askPageServer<T>(doc: StoredDocument, page: number, op: PageOp, params: Record<string, unknown> = {}, waits: number[] = PAGE_RETRY_MS, get: typeof fetch = (...args) => fetch(...args)): Promise<T> {
  const drawing = DRAW_OPS.has(op);
  if (pageCallsOpen >= PAGE_CALLS_AT_ONCE) await new Promise<void>(resolve => pageCallsWaiting.push(resolve));
  else pageCallsOpen++;
  try {
    for (let attempt = 0; ; attempt++) {
      let failure: Error;
      try {
        // No answer in time (a server instance stuck or gone): asked again below, like a server error.
        const response = await get("/api/project-files/page", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: doc.projectId, docId: doc.id, page, op, ...params }), ...(drawing ? { signal: AbortSignal.timeout(pageServerLimits.drawMs) } : {}) })
          .catch(error => { throw (error as Error)?.name === "TimeoutError" ? new Error(`Page ${page} of ${doc.name ?? "the file"} took over ${pageServerLimits.drawMs / 1000} s on the server.`) : error; });
        const body = await response.json().catch(() => ({ error: `The server answered ${response.status}.` }));
        if (response.ok) return body as T;
        failure = new Error(body.error ?? `The server answered ${response.status}.`);
        // A sheet too big for any server (9 Dec: Whittier Vol 2 p154 ran each server it was asked of out of memory): final.
        if (body.tooBig) throw Object.assign(failure, { final: true, tooBig: true });
        // A page the server gave up on as too slow to draw (422): asked once more, as another instance may manage it.
        if (body.drawHere) { if (attempt >= 1) throw Object.assign(failure, { final: true }); }
        else if (response.status < 500 && response.status !== 429) throw Object.assign(failure, { final: true });
      } catch (error) {
        if ((error as { final?: boolean }).final) throw error;
        failure = error instanceof Error ? error : new Error("The server could not be reached.");
      }
      if (attempt >= waits.length) throw failure;
      await new Promise(resolve => setTimeout(resolve, waits[attempt]));
    }
  } finally {
    // The next request waiting takes this one's place.
    const next = pageCallsWaiting.shift();
    if (next) next(); else pageCallsOpen--;
  }
}

export function loadIndex(projectId: string, fresh = false): Promise<ProjectFileIndex> {
  if (!fresh && indexes.has(projectId)) return Promise.resolve(indexes.get(projectId)!);
  if (!fresh && loading.has(projectId)) return loading.get(projectId)!;
  const request = api<ProjectFileIndex>(`/api/project-files?project=${encodeURIComponent(projectId)}`)
    .then(resplitManuals)
    .then(index => { indexes.set(projectId, index); notify(); return index; })
    .finally(() => loading.delete(projectId));
  loading.set(projectId, request);
  return request;
}

const setIndex = (index: ProjectFileIndex) => { indexes.set(index.projectId, index); notify(); return index; };

/**
 * Splits again, from their stored page text, the project manuals an older splitter split (lib/manual-sections; 19 Nov:
 * Whittier's air barrier section had 1 page of its 8), and saves the sections for everyone before the project's files
 * are shown or read. A manual that can't be split now keeps its sections until the next load.
 */
async function resplitManuals(index: ProjectFileIndex): Promise<ProjectFileIndex> {
  let next = index;
  for (const doc of index.documents.filter(d => d.kind === "manual" && (d.sectionsVersion ?? 1) < SECTIONS_VERSION)) {
    try { next = await saveSections(doc); } catch { /* split again on the next load */ }
  }
  return next;
}
const saveSections = async (doc: StoredDocument) => api<ProjectFileIndex>("/api/project-files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "update", projectId: doc.projectId, docId: doc.id, document: { sections: storedSections(await readStoredText(doc)), sectionsVersion: SECTIONS_VERSION } }) });

/** Splits a manual again from its stored text (after OCR saved its scanned pages) and shows the new sections everywhere. */
export async function resplitManual(doc: StoredDocument): Promise<StoredDocument[]> {
  return setIndex(await saveSections(doc)).documents;
}

/**
 * A PDF's SHA-256, in hex, read 8 MB at a time (lib/sha256): the whole file in one buffer failed on Marcel's Whittier
 * volumes (4 Dec, "Array buffer allocation failed"). Undefined if even that fails: the file is then stored without
 * looking for an earlier copy, rather than not stored at all.
 */
async function fingerprint(file: File): Promise<string | undefined> {
  try { return await sha256OfBlob(file); }
  catch (error) { console.warn(`${file.name}: no fingerprint, stored without looking for a copy`, error); return undefined; }
}

/** Deletes everything a deleted project stored (lib/project-delete, lib/project-files-store removeProject). A PDF another project reuses stays for it. */
export async function removeProjectFiles(projectId: string): Promise<{ removed: number; kept: number }> {
  const result = await api<{ removed: number; kept: number }>("/api/project-files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "remove-project", projectId }) });
  indexes.delete(projectId);
  notify();
  return result;
}

/** A project's stored documents as last loaded in this tab, or null before the first load. */
export const storedDocuments = (projectId: string): StoredDocument[] | null => indexes.get(projectId)?.documents ?? null;

// ── Uploads in progress ──
// The AI run after an upload (lib/auto-scopes) waits for every upload in this tab to finish, title blocks included,
// and a pause after the last one for the next file (28 Oct: a run that started mid-upload saw 51 of 205 sheets, none
// titled, and no project manual, so it set 4 bid packages).
export const UPLOAD_SETTLE_MS = 60_000;
let uploading = 0, lastUploadAt = 0;

// Uploads go on in the background once their window is closed (app/ui/upload-banner shows them on every page), and
// the tab asks before closing while one runs.
export type UploadActivity = { key: string; name: string; progress: UploadProgress | null };
let activity: UploadActivity[] = [];
const activityListeners = new Set<() => void>();
const setActivity = (next: UploadActivity[]) => { activity = next; activityListeners.forEach(l => l()); };
const subscribeActivity = (listener: () => void) => { activityListeners.add(listener); return () => { activityListeners.delete(listener); }; };
/** The uploads running in this tab, oldest first. */
export const useUploads = (): UploadActivity[] => useSyncExternalStore(subscribeActivity, () => activity, () => activity);
const holdTab = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
/** What an upload is doing, as the window and the banner say it. */
export const uploadProgressText = (p: UploadProgress) => p.stage === "uploading" ? `Uploading ${Math.round((p.done / Math.max(1, p.total)) * 100)}%` : p.stage === "reading" ? `Reading page ${p.done} of ${p.total}${p.uploaded !== undefined && p.uploaded < 100 ? ` · uploading ${p.uploaded}%` : ""}` : p.stage === "title-blocks" ? `Reading title blocks ${p.done} of ${p.total}` : `Saving page text ${p.done + 1} of ${p.total}`;
/** Milliseconds until this tab's uploads have settled: Infinity while one runs, 0 once the last ended a pause ago. */
export const uploadsSettleIn = (now = Date.now()): number => uploading ? Infinity : Math.max(0, lastUploadAt + UPLOAD_SETTLE_MS - now);

/** The open project's stored documents; `ready` is false until the first load answers. */
export function useProjectDocuments(projectId?: string) {
  const active = useActiveProject();
  const id = projectId ?? active;
  const index = useSyncExternalStore(subscribe, () => indexes.get(id), () => undefined);
  useEffect(() => { if (!indexes.has(id)) loadIndex(id).catch(() => setIndex(emptyIndex(id))); }, [id]);
  const refresh = useCallback(() => loadIndex(id, true), [id]);
  return { documents: index?.documents ?? [], ready: !!index, refresh };
}

// ── Upload ──────────────────────────────────────────────────────────────────

/** `uploaded`: while pages are read during the upload, how much of the file has been sent, in percent. */
export type UploadProgress = { stage: "uploading" | "reading" | "saving" | "title-blocks"; done: number; total: number; uploaded?: number };

type PagesRead = { pageCount: number; pages: PageText[]; sheets: StoredSheet[] };
type ReadSource = { projectId: string; docId: string; url: string; size: number; kind: StoredDocument["kind"] };

/** Read requests the browser keeps going at once while the server reads an upload's pages. */
const READS_AT_ONCE = 3;
/** Waits before asking again for a batch the server failed to read (a busy or restarting server, a dropped connection). */
export const READ_RETRY_MS = [5_000, 15_000];

/**
 * Every page's text, and for drawings the sheet number each text layer prints, read by the server from the stored copy a
 * batch at a time (app/api/project-files/read, 5 Dec). A batch the server fails to read is asked for again after a pause,
 * then in halves, so one slow or broken stretch of a large set doesn't fail the whole upload. `ask` is the request
 * (the checks give their own).
 */
export async function readOnServer(source: ReadSource, onPage: (done: number, total: number) => void, ask: (first: number, last: number) => Promise<PagesRead> = (first, last) => api<PagesRead>("/api/project-files/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...source, first, last }) }), waits: number[] = READ_RETRY_MS): Promise<{ pages: PageText[]; sheets: StoredSheet[] }> {
  const batch = READ_BATCH_PAGES[source.kind];
  const askAgain = async (first: number, last: number): Promise<PagesRead> => {
    for (let attempt = 0; ; attempt++) {
      try { return await ask(first, last); }
      catch (error) {
        if (attempt >= waits.length) throw error;
        await new Promise(resolve => setTimeout(resolve, waits[attempt]));
      }
    }
  };
  const head = await askAgain(1, batch);
  const total = head.pageCount;
  const pages: PageText[] = new Array(total), sheets: StoredSheet[] = [];
  let done = 0;
  const take = (got: PagesRead) => {
    for (const page of got.pages) if (!pages[page.page - 1]) { pages[page.page - 1] = page; done++; }
    sheets.push(...got.sheets);
    onPage(done, total);
  };
  take(head);
  const queue: { first: number; last: number }[] = [];
  const afterHead = (head.pages.at(-1)?.page ?? 0) + 1;
  for (let first = afterHead; first <= total; first += batch) queue.push({ first, last: Math.min(total, first + batch - 1) });
  await Promise.all(Array.from({ length: Math.min(READS_AT_ONCE, queue.length) }, async () => {
    for (let range = queue.shift(); range; range = queue.shift()) {
      let got: PagesRead;
      try { got = await askAgain(range.first, range.last); }
      catch (error) {
        // Halves of a batch that kept failing; a single page that can't be read fails the upload with the server's reason.
        if (range.first === range.last) throw error;
        const middle = Math.floor((range.first + range.last) / 2);
        queue.push({ first: range.first, last: middle }, { first: middle + 1, last: range.last });
        continue;
      }
      const upTo = got.pages.at(-1)?.page;
      if (!upTo || upTo < range.first) throw new Error(`The server read none of pages ${range.first} to ${range.last}.`);
      take(got);
      // The server stops early on pages with a lot of text; the rest of the batch is asked for again.
      if (upTo < range.last) queue.push({ first: upTo + 1, last: range.last });
    }
  }));
  for (let i = 0; i < total; i++) pages[i] ??= { page: i + 1, text: "" };
  sheets.sort((a, b) => a.page - b.page);
  return { pages, sheets: source.kind === "drawings" ? sheets : [] };
}

/**
 * Stores a PDF in the open project's files: the original goes straight to the private store, then
 * its page text, then the index entry. `revisionOf` makes it the next revision of that document.
 */
export async function uploadProjectPdf(args: { projectId: string; file: File; category: string; revisionOf?: StoredDocument; onProgress?: (progress: UploadProgress) => void }): Promise<StoredDocument> {
  const key = crypto.randomUUID();
  setActivity([...activity, { key, name: args.file.name, progress: null }]);
  if (!uploading++) window.addEventListener("beforeunload", holdTab);
  const onProgress = (progress: UploadProgress) => { setActivity(activity.map(a => a.key === key ? { ...a, progress } : a)); args.onProgress?.(progress); };
  try { return await storePdf({ ...args, onProgress }); }
  finally {
    if (!--uploading) window.removeEventListener("beforeunload", holdTab);
    lastUploadAt = Date.now();
    setActivity(activity.filter(a => a.key !== key));
    notify();
  }
}

async function storePdf(args: Parameters<typeof uploadProjectPdf>[0]): Promise<StoredDocument> {
  const { projectId, file, category, revisionOf } = args;
  const header = await file.slice(0, 1024).text();
  if (!/\.pdf$/i.test(file.name) || !header.includes("%PDF-")) throw new Error(`${file.name} is not a PDF.`);
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
  const kind = revisionOf?.kind ?? kindForCategory(category);
  // The same PDF stored before (the same drawing set uploaded to another project) is reused, not stored again.
  const hash = await fingerprint(file);
  const reused = !hash ? null : await api<{ reused: boolean; document?: StoredDocument; index?: ProjectFileIndex }>("/api/project-files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
    op: "reuse", projectId, hash, size: file.size, kind,
    document: { id, name: file.name, category: revisionOf?.category ?? category, series: revisionOf?.series ?? id, revision: (revisionOf?.revision ?? 0) + 1 },
  }) }).catch(() => null);
  if (reused?.reused && reused.document && reused.index) { setIndex(reused.index); return reused.document; }
  // The file is sent first, then the server reads its pages from the stored copy (5 Dec): reading them here, while it
  // uploaded, needed a block of memory as long as the whole file, and Marcel's busy tab didn't have one.
  const stored = await upload(sourcePath(projectId, id), file, {
    access: "private", handleUploadUrl: "/api/project-files/upload", contentType: "application/pdf", multipart: file.size > 20 * 1024 * 1024,
    onUploadProgress: event => args.onProgress?.({ stage: "uploading", done: event.loaded, total: event.total }),
  });
  const { pages, sheets } = await readOnServer({ projectId, docId: id, url: stored.url, size: file.size, kind }, (done, total) => args.onProgress?.({ stage: "reading", done, total, uploaded: 100 }));
  const chunks = Math.ceil(pages.length / TEXT_CHUNK);
  let saved = 0, nextChunk = 0;
  await Promise.all(Array.from({ length: Math.min(6, chunks) }, async () => {
    for (let n = nextChunk++; n < chunks; n = nextChunk++) {
      await api("/api/project-files/text", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, docId: id, chunk: n, pages: pages.slice(n * TEXT_CHUNK, (n + 1) * TEXT_CHUNK) }) });
      args.onProgress?.({ stage: "saving", done: Math.min(++saved, chunks - 1), total: chunks });
    }
  }));
  const document: StoredDocument = {
    id, projectId, name: file.name, category: revisionOf?.category ?? category, kind, series: revisionOf?.series ?? id, revision: (revisionOf?.revision ?? 0) + 1,
    size: file.size, pageCount: pages.length, uploadedAt: new Date().toISOString(), sourcePath: stored.pathname, sourceUrl: stored.url,
    textChunk: TEXT_CHUNK, textChunks: chunks, sheets, hash,
    sections: kind === "manual" ? storedSections(pages) : [], ...(kind === "manual" ? { sectionsVersion: SECTIONS_VERSION } : {}),
  };
  setIndex(await api<ProjectFileIndex>("/api/project-files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "register", projectId, document }) }));
  if (kind !== "drawings") return document;
  // Sheet number, title and issue date from each title block (most sheets have no text layer).
  const titleProgress = (done: number, total: number) => args.onProgress?.({ stage: "title-blocks", done, total });
  const named = { ...document, sheets: pagesOnServer() ? await readTitleBlocksOnServer(document, document.sheets, titleProgress) : await readTitleBlocks(file, document.sheets, titleProgress) };
  await updateProjectDocument(named).catch(() => null);
  return named;
}

/**
 * One sheet's title block read by the AI from pictures drawn on the server: the right-hand strip, then the lower-right
 * corner when the strip gave no number or no title (lib/sheet-titles).
 */
async function titleOnServer(doc: StoredDocument, page: number): Promise<TitleRead> {
  return twoLooks(region => askPageServer<{ image: string }>(doc, page, "render", { box: region.box, pageSize: region.pageSize }).then(r => r.image));
}

/** One sheet's title block from a picture drawn on the server (never in this tab: 8 Dec, renderStoredRegion behind). */
async function titleFromStored(doc: StoredDocument, page: number): Promise<TitleRead> {
  return twoLooks(region => renderStoredRegion(doc, page, region.box, region.size, true));
}

/** The strip read by the AI, and the corner too when the strip gave no number or no title. */
async function twoLooks(draw: (region: typeof TITLE_STRIP) => Promise<string>): Promise<TitleRead> {
  const strip = await readTitleBlock(await draw(TITLE_STRIP));
  return needsSecondLook(strip) ? combineTitleReads(strip, await draw(TITLE_CORNER).then(readTitleBlock).catch(() => strip)) : strip;
}

/**
 * Every sheet's title block read by the AI, six at a time, the strip drawn on the server from the stored copy (6 Dec), so
 * the browser doesn't open the file it has just sent. A sheet that can't be drawn or read keeps its text layer's number.
 */
async function readTitleBlocksOnServer(doc: StoredDocument, sheets: StoredSheet[], onProgress: (done: number, total: number) => void): Promise<StoredSheet[]> {
  const out = sheets.map(s => ({ ...s }));
  let done = 0, next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < out.length) {
      const sheet = out[next++];
      try { takeTitleBlock(sheet, await titleOnServer(doc, sheet.page)); }
      catch { /* keep what the text layer gave; the sheet can be named in List of drawings */ }
      onProgress(++done, out.length);
    }
  }));
  return out;
}

/**
 * Reads every sheet's title block (right-hand strip, lower half) with the AI, six at a time. The file is opened afresh for
 * every PAGES_PER_OPEN sheets, so it holds only what those sheets need (lib/local-pdf), and each sheet is drawn in its turn
 * (lib/page-turns): six drawn at once took 3.3 GB on Project 1's set (11 Nov, on the live site).
 */
async function readTitleBlocks(file: File, sheets: StoredSheet[], onProgress: (done: number, total: number) => void): Promise<StoredSheet[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = (await import("./pdf-worker")).pdfWorkerSrc();
  const out = sheets.map(s => ({ ...s }));
  let done = 0, gaveUp = false;
  for (let start = 0; start < out.length; start += PAGES_PER_OPEN) {
    const run = out.slice(start, start + PAGES_PER_OPEN);
    let next = 0, task: ReturnType<typeof openLocalPdf<typeof pdfjs>> | null = null;
    try {
      // A run that can't be opened even after a pause keeps the text layer's sheet numbers (4 Dec: the file is stored by
      // then, and failing here reported a stored file as not stored), and so do the runs after it (5 Dec): a tab without
      // the memory to open the file won't find it a minute later, and each run waited a minute to find out.
      const pdf = gaveUp ? null : await retryOnMemory(async () => { task = openLocalPdf(pdfjs, file); try { return await task.promise; } catch (error) { await task.destroy(); task = null; throw error; } })
        .catch(error => { gaveUp = true; console.warn(`${file.name}: title blocks from ${start + 1} on left to the text layer`, error); return null; });
      if (!pdf) { done += run.length; onProgress(done, out.length); continue; }
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (next < run.length) {
          const sheet = run[next++];
          try {
            // Six sheets wait on the AI at once, but each is drawn in its turn.
            const [strip, corner] = await pageTurn(async () => {
              const page = await pdf.getPage(sheet.page);
              const view = page.getViewport({ scale: 1 });
              const scale = 2200 / Math.max(view.width, view.height);
              const viewport = page.getViewport({ scale });
              // Render the whole sheet, then copy out the title-block strip (right 8.5%, lower half) and the lower-right corner.
              const full = document.createElement("canvas");
              full.width = Math.ceil(viewport.width); full.height = Math.ceil(viewport.height);
              await paintPage(page, full, full.getContext("2d")!, viewport);
              page.cleanup();
              const cut = ({ box: [x, y, w, h] }: typeof TITLE_STRIP) => {
                const canvas = document.createElement("canvas");
                const left = Math.floor(full.width * x), top = Math.floor(full.height * y);
                canvas.width = Math.min(full.width - left, Math.ceil(full.width * w)); canvas.height = Math.min(full.height - top, Math.ceil(full.height * h));
                canvas.getContext("2d")!.drawImage(full, left, top, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
                const jpeg = canvas.toDataURL("image/jpeg", 0.8);
                freeCanvas(canvas);
                return jpeg;
              };
              const both = [cut(TITLE_STRIP), cut(TITLE_CORNER)];
              freeCanvas(full);
              return both;
            }, true);
            const first = await readTitleBlock(strip);
            takeTitleBlock(sheet, needsSecondLook(first) ? combineTitleReads(first, await readTitleBlock(corner).catch(() => first)) : first);
          } catch { /* keep what the text layer gave; the sheet can be named in List of drawings */ }
          onProgress(++done, out.length);
        }
      }));
    } finally { await (task as { destroy: () => Promise<void> } | null)?.destroy(); }
  }
  return out;
}

/**
 * Reads again the title blocks of a stored drawing set's sheets that have no number or no title (Danial, 7 Dec:
 * Whittier's 431 sheets had no title, and 207 no number, as they were stored on a day the browser couldn't read them;
 * lib/sheet-titles), six at a time, and saves what it finds every 25 sheets, so the titles appear as they come. Each
 * sheet is drawn on the server; one the server can't draw is left blank and tried again on a later load (8 Dec: drawing
 * them in this tab ran Marcel's out of memory). Only blanks are filled: a number or title typed meanwhile
 * stays. Once every sheet was tried, and at most one in ten failed, the set is marked read (titlesVersion); a run the AI
 * kept failing is tried again on a later load. A sheet too big for the server to draw (isTooBig) isn't a failure: it is
 * left blank for good (9 Dec: Whittier Vol 2 p154 was its set's last blank sheet and was asked for on every load). Returns how many sheets got a number or a title.
 */
/** Whether a page failed because it is too big for the server to draw (askPageServer), not for a reason that may pass. */
export const isTooBig = (error: unknown): boolean => !!error && typeof error === "object" && (error as { tooBig?: boolean }).tooBig === true;

export async function readMissingSheetTitles(doc: StoredDocument, onProgress: (done: number, total: number) => void): Promise<number> {
  const todo = sheetsNeedingTitles(doc);
  const reads = new Map<number, TitleRead>();
  let done = 0, next = 0, failed = 0, tooBig = 0;
  const save = async (finished: boolean) => {
    const latest = storedDocuments(doc.projectId)?.find(d => d.id === doc.id) ?? doc;
    setIndex(await api<ProjectFileIndex>("/api/project-files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      op: "update", projectId: doc.projectId, docId: doc.id,
      document: { sheets: fillTitles(latest.sheets, reads), ...(finished ? { titlesVersion: SHEET_TITLES_VERSION } : {}) },
    }) }));
  };
  onProgress(0, todo.length);
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < todo.length) {
      const sheet = todo[next++];
      try { reads.set(sheet.page, await titleFromStored(doc, sheet.page)); }
      // A sheet too big for the server counts as tried: its title is left for someone to type, not asked for on every load.
      catch (error) { if (isTooBig(error)) tooBig++; else failed++; }
      onProgress(++done, todo.length);
      if (done % 25 === 0) await save(false).catch(() => null);
    }
  }));
  if (tooBig) console.warn(`${doc.name}: ${tooBig} sheet${tooBig === 1 ? "" : "s"} too big to draw on the server; their titles are left blank`);
  await save(failed <= todo.length / 10);
  return [...reads.values()].filter(r => r.sheet || r.title).length;
}

export async function removeProjectDocument(doc: StoredDocument) {
  setIndex(await api<ProjectFileIndex>("/api/project-files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "remove", projectId: doc.projectId, docId: doc.id }) }));
}

/** Renames a file: every revision takes the new name (the server keeps names unique and adds ".pdf"). */
export async function renameProjectDocument(doc: StoredDocument, name: string) {
  return setIndex(await api<ProjectFileIndex>("/api/project-files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "rename", projectId: doc.projectId, series: doc.series, name }) }));
}

/** Deletes a whole file: every revision, newest first, so a failure part-way leaves the older ones listed. */
export async function removeProjectFile(revisions: StoredDocument[]) {
  for (const doc of [...revisions].sort((a, b) => b.revision - a.revision)) await removeProjectDocument(doc);
}

/** Saves what was read from pages after upload (sheet titles, sections). */
export async function updateProjectDocument(doc: StoredDocument) {
  return setIndex(await api<ProjectFileIndex>("/api/project-files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "update", projectId: doc.projectId, docId: doc.id, document: doc }) }));
}

// ── Reading stored documents ────────────────────────────────────────────────

const textCache = new Map<string, Promise<PageText[]>>();
/** Bumped when a document's stored text changes (OCR saved), so the next read skips the browser's cached copy. */
const textVersion = new Map<string, number>();

/** Page text of a stored document; only the chunks covering `pages` are fetched. */
export async function readStoredText(doc: StoredDocument, pages?: { first: number; last: number }): Promise<PageText[]> {
  const first = chunkFor(pages?.first ?? 1, doc.textChunk), last = chunkFor(Math.min(pages?.last ?? doc.pageCount, doc.pageCount), doc.textChunk);
  const chunks = await Promise.all(Array.from({ length: last - first + 1 }, (_, i) => {
    const key = `${doc.id}:${first + i}`;
    const version = textVersion.get(doc.id);
    const at = textSource(doc);
    if (!textCache.has(key)) textCache.set(key, api<PageText[]>(`/api/project-files/text?project=${at.projectId}&doc=${at.docId}&chunk=${first + i}${version ? `&v=${version}` : ""}`).catch(error => { textCache.delete(key); throw error; }));
    return textCache.get(key)!;
  }));
  return chunks.flat().filter(p => !pages || (p.page >= pages.first && p.page <= pages.last));
}

/**
 * Saves the text OCR read off a scanned page into Project files, once for everyone (the server merges it into the
 * stored chunk and refuses a page that has its own text layer). The next read of that chunk fetches it fresh.
 */
export async function savePageOcrText(doc: StoredDocument, page: number, text: string): Promise<void> {
  const chunk = chunkFor(page, doc.textChunk);
  const at = textSource(doc);
  await api("/api/project-files/text", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: at.projectId, docId: at.docId, chunk, page, text }) });
  textVersion.set(doc.id, (textVersion.get(doc.id) ?? 0) + 1);
  textCache.delete(`${doc.id}:${chunk}`);
}

type PdfDoc = { getPage: (n: number) => Promise<any>; numPages: number };
type OpenPdf = PdfDoc & { destroy: () => Promise<void> };

/** The stored PDFs open now: each is closed once idle while no page is being drawn in the tab (lib/pdf-keeper). */
const keeper = documentKeeper<OpenPdf>({ busy: drawingPages });
let sweeping: ReturnType<typeof setInterval> | null = null;
const handles = new Map<string, Promise<PdfDoc>>();

/** The open document behind a stored PDF, opened again if it was closed; asking for it counts as using it. */
function liveStoredPdf(doc: StoredDocument): Promise<OpenPdf> {
  const pdf = keeper.use(doc.id, () => loadStoredPdf(doc));
  sweeping ??= setInterval(() => {
    keeper.sweep();
    if (!keeper.open().length && sweeping) { clearInterval(sweeping); sweeping = null; }
  }, SWEEP_EVERY_MS);
  return pdf;
}

/** Ids of the stored PDFs open in this tab now, for the memory checks. */
export const storedPdfsOpen = () => keeper.open();

/**
 * Opens a stored PDF without downloading it: pdf.js asks for the byte ranges each page needs. What comes back can be
 * kept and used for the life of the tab: the document behind it is closed when the tab stops using it (lib/pdf-keeper),
 * giving back the memory as large as the file that pdf.js holds for it, and opened again for the next page asked of it.
 */
export function openStoredPdf(doc: StoredDocument): Promise<PdfDoc> {
  let handle = handles.get(doc.id);
  if (!handle) {
    const made = liveStoredPdf(doc).then(pdf => ({ numPages: pdf.numPages, getPage: (n: number) => liveStoredPdf(doc).then(open => open.getPage(n)) }));
    made.catch(() => { if (handles.get(doc.id) === made) handles.delete(doc.id); });
    handles.set(doc.id, made);
    handle = made;
  }
  return handle;
}

function loadStoredPdf(doc: StoredDocument): Promise<OpenPdf> {
  return (async () => {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = (await import("./pdf-worker")).pdfWorkerSrc();
    const transport = new pdfjs.PDFDataRangeTransport(doc.size, null);
    const url = `/api/project-files/source?project=${encodeURIComponent(doc.projectId)}&doc=${encodeURIComponent(doc.id)}`;
    // Each range in one answer, read in 4 MB slices and tried again on a server error (lib/range-fetch).
    // ponytail: the slices are read one after another; in parallel if large sheets feel slow.
    transport.requestDataRange = (begin: number, end: number) => {
      fetchWholeRange(url, begin, end, MAX_RANGE_BYTES).then(bytes => transport.onDataRange(begin, bytes), error => console.error(error));
    };
    const task = pdfjs.getDocument({ ...pdfDecoders(pdfjs.version), range: transport, rangeChunkSize: 1 << 20, disableAutoFetch: true, disableStream: true });
    const pdf = await task.promise;
    // Closing ends the document's pdf.js worker, with the buffer it keeps as long as the file.
    return { numPages: pdf.numPages, getPage: (n: number) => pdf.getPage(n), destroy: () => task.destroy() };
  })();
}

const textBoxes = new Map<string, Promise<TextBox[]>>();

/**
 * Every piece of a stored page's text with its box, 0 to 1 from the page's top-left in the orientation the
 * page is rendered (rotated sheets included), for pinning highlights to the words (lib/text-anchor).
 */
export function readPageTextBoxes(doc: StoredDocument, pageNumber: number): Promise<TextBox[]> {
  const key = `${doc.id}:${pageNumber}`;
  if (!textBoxes.has(key)) {
    // Kept in the browser once read (lib/page-image-cache): finding a highlight then doesn't need the PDF at all.
    const job = keptPageWords<TextBox>(pageWordsKey(doc.id, pageNumber)).then(async kept => {
      if (kept) return kept;
      let boxes: TextBox[];
      if (pagesOnServer()) boxes = (await askPageServer<{ boxes: TextBox[] }>(doc, pageNumber, "words")).boxes;
      else {
        const page = await (await openStoredPdf(doc)).getPage(pageNumber);
        boxes = pageTextBoxes((await page.getTextContent()).items, page.getViewport({ scale: 1 }));
        page.cleanup();
      }
      void keepPageWords(pageWordsKey(doc.id, pageNumber), boxes);
      return boxes;
    });
    job.catch(() => textBoxes.delete(key));
    textBoxes.set(key, job);
  }
  return textBoxes.get(key)!;
}

/**
 * A stored page's text boxes and its width over its height as rendered, for laying the sheet out in blocks
 * (lib/sheet-blocks). The boxes come from the browser's kept copy when there is one; the page is opened for its size.
 */
export async function readPageLayout(doc: StoredDocument, pageNumber: number): Promise<{ boxes: TextBox[]; aspect: number }> {
  if (pagesOnServer()) {
    const kept = await keptPageWords<TextBox>(pageWordsKey(doc.id, pageNumber));
    if (kept) {
      const { width, height } = await askPageServer<{ width: number; height: number }>(doc, pageNumber, "size");
      return { boxes: kept, aspect: width / height };
    }
    const { boxes, width, height } = await askPageServer<{ boxes: TextBox[]; width: number; height: number }>(doc, pageNumber, "words");
    void keepPageWords(pageWordsKey(doc.id, pageNumber), boxes);
    return { boxes, aspect: width / height };
  }
  const page = await (await openStoredPdf(doc)).getPage(pageNumber);
  try {
    const viewport = page.getViewport({ scale: 1 });
    const kept = await keptPageWords<TextBox>(pageWordsKey(doc.id, pageNumber));
    const boxes = kept ?? pageTextBoxes((await page.getTextContent()).items, viewport);
    if (!kept) void keepPageWords(pageWordsKey(doc.id, pageNumber), boxes);
    return { boxes, aspect: viewport.width / viewport.height };
  } finally {
    page.cleanup();
  }
}

/** A drawing set's pages already laid out in blocks (app/api/project-files/blocks), by page; pages not laid out yet are missing. */
export async function readStoredBlocks(doc: StoredDocument): Promise<Map<number, string>> {
  const at = textSource(doc);
  const chunks = await Promise.all(Array.from({ length: Math.max(1, Math.ceil(doc.pageCount / doc.textChunk)) }, (_, n) =>
    api<PageText[]>(`/api/project-files/blocks?project=${at.projectId}&doc=${at.docId}&chunk=${n}`).catch(() => [] as PageText[])));
  return new Map(chunks.flat().map(p => [p.page, p.text]));
}

/** Pages laid out in this browser, saved for everyone: 25 pages a request, well under a request's size even for dense sheets. */
export async function saveStoredBlocks(doc: StoredDocument, pages: PageText[]): Promise<void> {
  const at = textSource(doc);
  const byChunk = new Map<number, PageText[]>();
  for (const p of pages) { const n = chunkFor(p.page, doc.textChunk); byChunk.set(n, [...(byChunk.get(n) ?? []), p]); }
  for (const [chunk, list] of byChunk) for (let i = 0; i < list.length; i += 25) {
    await api("/api/project-files/blocks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: at.projectId, docId: at.docId, chunk, pages: list.slice(i, i + 25) }) });
  }
}

const renders = new Map<string, Promise<{ image: string; aspect: number }>>();
/** Page renders kept for the viewer and the AI, newest last: each is a JPEG of up to a few megabytes. */
const RENDERS_KEPT = 16;

/**
 * The small pictures of pages drawn so far in this tab (a thumbnail, at most 1,000 pixels), by page: the large viewer
 * shows one at once, scaled up, while the sharp page is drawn (Danial, 10 Dec: "enlarged drawings in Upload check load
 * slowly"). A few dozen small JPEGs, newest last.
 */
const smallPages = new Map<string, { size: number; image: string; aspect: number }>();
const SMALL_SIZE = 1000, SMALL_KEPT = 60;
/** A page already drawn small in this tab, to show while the sharp one comes; null when there is none. */
export function drawnSmall(docId: string, pageNumber: number): { size: number; image: string; aspect: number } | null {
  return smallPages.get(`${docId}:${pageNumber}`) ?? null;
}
function keepSmall(docId: string, pageNumber: number, size: number, drawn: { image: string; aspect: number }) {
  if (size > SMALL_SIZE) return;
  const key = `${docId}:${pageNumber}`, had = smallPages.get(key);
  if (had && had.size >= size) return;
  smallPages.delete(key);
  smallPages.set(key, { size, ...drawn });
  if (smallPages.size > SMALL_KEPT) smallPages.delete(smallPages.keys().next().value!);
}

/**
 * A page of a stored PDF as a JPEG data URL, longest side `size` pixels. A page drawn before, in this browser, comes from the
 * kept images (lib/page-image-cache) without fetching or drawing anything. Pages are drawn a few at a time in the whole tab
 * (lib/page-turns); a reader working through many sheets passes `behind`, so a page someone opens doesn't wait for it.
 */
export function renderStoredPage(doc: StoredDocument, pageNumber: number, size = 2000, behind = false): Promise<{ image: string; aspect: number }> {
  const key = `${doc.id}:${pageNumber}:${size}`;
  if (!renders.has(key)) {
    const job = keptPageImage(pageImageKey(doc.id, pageNumber, size)).then(kept => kept ?? drawStoredPage(doc, pageNumber, size, behind).then(drawn => {
      void keepPageImage(pageImageKey(doc.id, pageNumber, size), drawn.image, drawn.aspect);
      return drawn;
    })).then(result => { keepSmall(doc.id, pageNumber, size, result); return result; });
    job.catch(() => renders.delete(key));
    renders.set(key, job);
    if (renders.size > RENDERS_KEPT) renders.delete(renders.keys().next().value!);
  }
  return renders.get(key)!;
}

/**
 * Starts drawing a page someone is about to open (a pointer resting on a link to it), so it is ready or nearly so by the
 * click. Only the latest such page waits for its turn: moving across a list of links doesn't queue a page per link.
 */
let warming: string | null = null;
export function warmStoredPage(doc: StoredDocument, pageNumber: number, size = 2000): void {
  const key = `${doc.id}:${pageNumber}:${size}`;
  if (renders.has(key) || warming === key) return;
  warming = key;
  setTimeout(() => { if (warming === key) { warming = null; renderStoredPage(doc, pageNumber, size).catch(() => {}); } }, 150);
}
/** Stops warming a page the pointer has left before its drawing started. */
export const coolStoredPage = (doc: StoredDocument, pageNumber: number, size = 2000) => { if (warming === `${doc.id}:${pageNumber}:${size}`) warming = null; };

/** Draws a page of a stored PDF in its turn (lib/page-turns): the PDF's bytes for it are fetched, then it is painted. */
async function drawStoredPage(doc: StoredDocument, pageNumber: number, size: number, behind: boolean): Promise<{ image: string; aspect: number }> {
  // On the server, the AI's sheets (8 Dec) and, since 9 Dec, the sheet someone opens to look at too (Danial: "move the 3D
  // model and Drawing Flip to servers too"): a dense Whittier sheet drawn here took over a gigabyte. Never here instead.
  if (drawingOnServer()) return askPageServer(doc, pageNumber, "render", { box: [0, 0, 1, 1], size: Math.min(size, SERVER_MAX_SIZE) });
  {
    return openStoredPdf(doc).then(pdf => pageTurn(async () => {
      const page = await pdf.getPage(pageNumber);
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: size / Math.max(original.width, original.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser cannot render a drawing page.");
      await paintPage(page, canvas, context, viewport);
      page.cleanup();
      const image = canvas.toDataURL("image/jpeg", 0.82);
      freeCanvas(canvas);
      return { image, aspect: original.width / original.height };
    }, behind));
  }
}

type Box = [number, number, number, number];

/**
 * One part of a page, `box` = [x, y, width, height] in 0–1 page fractions, as a JPEG with longest side `size`. Drawn in
 * its turn like a whole page (lib/page-turns): drawing a part still reads the whole page. `behind` as in renderStoredPage.
 */
export async function renderStoredRegion(doc: StoredDocument, pageNumber: number, box: Box, size = 2000, behind = false): Promise<string> {
  // On the server only, for the AI and for someone looking (8-9 Dec); here only when the browser is set to draw.
  if (drawingOnServer()) return (await askPageServer<{ image: string }>(doc, pageNumber, "render", { box, size: Math.min(size, SERVER_MAX_SIZE) })).image;
  const pdf = await openStoredPdf(doc);
  return pageTurn(async () => {
    const page = await pdf.getPage(pageNumber);
    const original = page.getViewport({ scale: 1 });
    const [x, y, w, h] = box;
    const scale = size / Math.max(w * original.width, h * original.height);
    const viewport = page.getViewport({ scale, offsetX: -x * original.width * scale, offsetY: -y * original.height * scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(w * original.width * scale); canvas.height = Math.ceil(h * original.height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot render a drawing page.");
    await paintPage(page, canvas, context, viewport);
    page.cleanup();
    const image = canvas.toDataURL("image/jpeg", 0.82);
    freeCanvas(canvas);
    return image;
  }, behind);
}

/**
 * One part of a page as gray pixels, 0 black to 255 white, drawn at `pxPerPt` pixels per page point: what the facade reader
 * (lib/facade-regions) splits into areas. No JPEG in between, which would blur the thin lines it follows. Drawn in its turn
 * like renderStoredRegion; nothing is kept.
 */
export async function renderStoredGray(doc: StoredDocument, pageNumber: number, box: Box, pxPerPt: number, behind = false): Promise<{ width: number; height: number; data: Uint8Array }> {
  // On the server (9 Dec), sent gzipped: an elevation's gray pixels are mostly white.
  if (drawingOnServer()) {
    const gray = await askPageServer<{ width: number; height: number; data: string }>(doc, pageNumber, "gray", { box, pxPerPt });
    return { width: gray.width, height: gray.height, data: Uint8Array.from(atob(gray.data), c => c.charCodeAt(0)) };
  }
  const pdf = await openStoredPdf(doc);
  return pageTurn(async () => {
    const page = await pdf.getPage(pageNumber);
    const original = page.getViewport({ scale: 1 });
    const [x, y, w, h] = box;
    const viewport = page.getViewport({ scale: pxPerPt, offsetX: -x * original.width * pxPerPt, offsetY: -y * original.height * pxPerPt });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(w * original.width * pxPerPt); canvas.height = Math.ceil(h * original.height * pxPerPt);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("This browser cannot render a drawing page.");
    try {
      await paintPage(page, canvas, context, viewport);
      page.cleanup();
      const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data, data = new Uint8Array(canvas.width * canvas.height);
      for (let i = 0; i < data.length; i++) data[i] = (rgba[i * 4] * 299 + rgba[i * 4 + 1] * 587 + rgba[i * 4 + 2] * 114) / 1000;
      return { width: canvas.width, height: canvas.height, data };
    } finally { freeCanvas(canvas); }
  }, behind);
}

/** A part of a page cut from a strip (renderStoredRow): the JPEG, its size in pixels, and the box it shows, as drawn. */
export type RowPart = { image: string; width: number; height: number; box: Box };

/**
 * Several parts of one row of a page (the same y and height, as lib/text-anchor ocrTiles cuts a sheet for OCR), drawn as one
 * strip and cut apart, so the page is drawn once instead of once per part. Measured 13 Nov on Whittier sheets at 300 dpi:
 * a row of six tiles of a sheet with 240,000 drawing steps drew in 5.2 s as one strip, 34 s one tile at a time.
 * Each part starts on the strip's own pixel grid and its box is given back as drawn, so OCR's word positions map onto the
 * page exactly; against the same box drawn alone, at most 0.02% of the pixels differed, by a level or two of 255.
 * `size` is the longest side of the first part, as in renderStoredRegion; `behind` as in renderStoredPage.
 */
export async function renderStoredRow(doc: StoredDocument, pageNumber: number, boxes: Box[], size = 2000, behind = false): Promise<RowPart[]> {
  // On the server only (8-9 Dec), eight parts a request.
  if (drawingOnServer()) {
    const parts: RowPart[] = [];
    for (let i = 0; i < boxes.length; i += 8) parts.push(...await askPageServer<RowPart[]>(doc, pageNumber, "row", { boxes: boxes.slice(i, i + 8), size: Math.min(size, SERVER_MAX_SIZE) }));
    return parts;
  }
  const pdf = await openStoredPdf(doc);
  return pageTurn(async () => {
    const page = await pdf.getPage(pageNumber);
    const { width: W, height: H } = page.getViewport({ scale: 1 });
    const [, y, w0, h] = boxes[0];
    const scale = size / Math.max(w0 * W, h * H);
    const x0 = Math.min(...boxes.map(b => b[0])), x1 = Math.max(...boxes.map(b => b[0] + b[2]));
    const strip = document.createElement("canvas");
    strip.width = Math.ceil((x1 - x0) * W * scale); strip.height = Math.ceil(h * H * scale);
    try {
      const context = strip.getContext("2d");
      if (!context) throw new Error("This browser cannot render a drawing page.");
      await paintPage(page, strip, context, page.getViewport({ scale, offsetX: -x0 * W * scale, offsetY: -y * H * scale }));
      page.cleanup();
      return boxes.map(([x, , w]) => {
        const left = Math.round((x - x0) * W * scale), width = Math.min(Math.ceil(w * W * scale), strip.width - left), height = strip.height;
        const part = document.createElement("canvas");
        part.width = width; part.height = height;
        part.getContext("2d")!.drawImage(strip, left, 0, width, height, 0, 0, width, height);
        const image = part.toDataURL("image/jpeg", 0.82);
        freeCanvas(part);
        return { image, width, height, box: [x0 + left / (W * scale), y, width / (W * scale), height / (H * scale)] as Box };
      });
    } finally { freeCanvas(strip); }
  }, behind);
}

/**
 * A page cut into `cols` × `rows` slightly overlapping tiles, each a JPEG with longest side `size`, so
 * small print (level markers, room tags) is legible without one huge image. Boxes are 0–1 page fractions.
 */
export async function renderStoredTiles(doc: StoredDocument, pageNumber: number, cols: number, rows: number, size = 2000, overlap = 0.06, behind = false): Promise<{ image: string; box: Box }[]> {
  const w = Math.min(1, 1 / cols + overlap), h = Math.min(1, 1 / rows + overlap);
  const boxes: Box[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) boxes.push([Math.min(1 - w, Math.max(0, c / cols - overlap / 2)), Math.min(1 - h, Math.max(0, r / rows - overlap / 2)), w, h]);
  const tiles: { image: string; box: Box }[] = [];
  for (const box of boxes) tiles.push({ image: await renderStoredRegion(doc, pageNumber, box, size, behind), box });
  return tiles;
}

// ── A sheet's own text and lines, for the readers that work them out ────────────────────────────────────────────────

const drawings = new Map<string, Promise<PageDrawing>>();
const DRAWINGS_KEPT = 4;

/**
 * A stored sheet's own text and lines (lib/page-drawing) for the 3D model's, the facade's and Drawing Flip's readers: read
 * on the server (9 Dec: each of them opened the whole drawing set in this tab to read one sheet), or here when the browser
 * is set to draw (pagesOnServer). `lines: false` gives its text alone (tag search: a 207,000-line sheet's lines are 1.9 MB
 * gzipped), `clips` adds the sheet's clip outlines, `edges` the lines its areas are filled between, `grid` the grid they are
 * filled on (built from the edges where the sheet is read: a dense sheet's edges are too many for the server to send).
 * The last few are kept: a reader often asks for the same sheet twice.
 */
export function readPageDrawing(doc: StoredDocument, pageNumber: number, options: DrawingOptions = {}): Promise<PageDrawing> {
  const key = `${doc.id}:${pageNumber}:${options.lines === false ? "t" : "l"}${options.clips ? "c" : ""}${options.edges ? "e" : ""}${options.grid ? "g" : ""}`;
  if (!drawings.has(key)) {
    const job = drawingOnServer()
      ? askPageServer<PackedDrawing>(doc, pageNumber, "drawing", { lines: options.lines !== false, clips: options.clips === true, edges: options.edges === true, grid: options.grid === true }).then(unpackDrawing)
      : pageDrawingHere(doc, pageNumber, options);
    job.catch(() => drawings.delete(key));
    drawings.set(key, job);
    while (drawings.size > DRAWINGS_KEPT) drawings.delete(drawings.keys().next().value!);
  }
  return drawings.get(key)!;
}

type DrawingOptions = { lines?: boolean; clips?: boolean; edges?: boolean; grid?: boolean };

async function pageDrawingHere(doc: StoredDocument, pageNumber: number, options: DrawingOptions): Promise<PageDrawing> {
  const [pdfjs, pdf] = await Promise.all([import("pdfjs-dist"), openStoredPdf(doc)]);
  const page = await pdf.getPage(pageNumber);
  try {
    const view = page.getViewport({ scale: 1 }), OPS = pdfjs.OPS as unknown as Record<string, number>;
    const { items } = await pageTurn<{ items: unknown[] }>(() => page.getTextContent(), true);
    const lines = options.lines !== false;
    if (!lines && !options.edges && !options.grid) return { view: pageView(view.width, view.height, view.transform), items: textItems(items), segments: [], curves: [], fills: [] };
    const ops = await pageTurn<{ fnArray: number[]; argsArray: unknown[] }>(() => page.getOperatorList(), true);
    const vectors = lines ? vectorsFromOperators(ops, OPS, view.transform, options.clips === true) : { segments: [], curves: [], fills: [], clips: [] };
    const edges = options.edges || options.grid ? sheetEdges(ops, OPS, view.transform) : [];
    return {
      view: pageView(view.width, view.height, view.transform), items: textItems(items),
      segments: vectors.segments, curves: vectors.curves, fills: vectors.fills,
      ...(options.clips ? { clips: vectors.clips ?? [] } : {}),
      ...(options.edges ? { edges } : {}),
      ...(options.grid ? { grid: edges.length ? boundaryGrid(edges, { width: view.width, height: view.height }) : null } : {}),
    };
  } finally { page.cleanup(); }
}

/** The symbols drawn around tags on a stored sheet (lib/tag-symbols), read on the server, or here when the browser draws. */
export async function readTagSymbols(doc: StoredDocument, pageNumber: number, targets: SymbolTarget[]): Promise<SymbolRead[]> {
  if (!targets.length) return [];
  if (drawingOnServer()) return askPageServer<SymbolRead[]>(doc, pageNumber, "symbols", { targets });
  const [pdfjs, pdf] = await Promise.all([import("pdfjs-dist"), openStoredPdf(doc)]);
  const page = await pdf.getPage(pageNumber);
  try {
    const ops = await pageTurn<{ fnArray: number[]; argsArray: unknown[] }>(() => page.getOperatorList(), true);
    return symbolsAround(ops, pdfjs.OPS as unknown as Record<string, number>, page.getViewport({ scale: 1 }).transform, targets);
  } finally { page.cleanup(); }
}

/** A stored sheet's size in points, as drawn (turned sheets turned): from the server, or here when the browser draws. */
export async function storedPageSize(doc: StoredDocument, pageNumber: number): Promise<{ width: number; height: number }> {
  if (pagesOnServer()) return askPageServer<{ width: number; height: number }>(doc, pageNumber, "size");
  const view = (await (await openStoredPdf(doc)).getPage(pageNumber)).getViewport({ scale: 1 });
  return { width: view.width, height: view.height };
}

/** Reads the owner's budget or an earlier estimate (the first 40 pages) and returns its cost lines, each with its page
 * and quote, for the estimator to tick (lib/owner-budget applyOwnerBudget). */
export async function readOwnerBudget(doc: StoredDocument, signal?: AbortSignal): Promise<{ lines: OwnerBudgetLine[]; model: string }> {
  const pages = (await readStoredText(doc, { first: 1, last: Math.min(doc.pageCount, 40) })).filter(p => p.text.trim()).map(p => ({ page: p.page, text: p.text }));
  if (!pages.length) throw new Error("This file has no text to read. Upload a PDF exported from the spreadsheet, not a scan.");
  const answer = await aiJob<{ lines: OwnerBudgetLine[] }>("budget-lines", { pages }, signal);
  return { lines: answer.lines, model: answer.model };
}

/** Reads an RFP or addendum (up to MAX_REQUIREMENT_PAGES pages) a few pages at a time and returns everything it requires, each line with
 * its page and quote (lib/rfp-requirements). A batch whose answer ran out of room is split; other failures are counted,
 * and the pages that did come back are kept. Throws only when nothing came back. */
export async function readRfpRequirements(doc: StoredDocument, signal?: AbortSignal, onProgress?: (done: number, total: number) => void): Promise<{ found: FoundRequirement[]; model: string; pages: number; failedPages: number; capped: boolean; upTo: number; cost: number | null }> {
  const pages = (await readStoredText(doc, { first: 1, last: Math.min(doc.pageCount, MAX_REQUIREMENT_PAGES) })).filter(p => p.text.trim()).map(p => ({ page: p.page, text: p.text }));
  if (!pages.length) throw new Error("This file has no text to read. Upload a PDF with selectable text, not a scan.");
  const found: FoundRequirement[] = [];
  let model = "", cost: number | null = null, done = 0, failedPages = 0, lastError = "";
  onProgress?.(0, pages.length);
  const read = async (batch: typeof pages): Promise<void> => {
    try {
      const answer = await inAiPool(() => aiJob<{ requirements: FoundRequirement[]; cost?: number | null }>("rfp-requirements", { pages: batch }, signal));
      found.push(...answer.requirements);
      model = answer.model;
      if (typeof answer.cost === "number") cost = (cost ?? 0) + answer.cost;
    } catch (error) {
      if (signal?.aborted) throw error;
      lastError = error instanceof Error ? error.message : "The AI request failed.";
      if (/cut off/i.test(lastError) && batch.length > 1) {
        await Promise.all(requirementBatches(batch, Math.ceil(batch.length / 2)).map(read));
        return;
      }
      failedPages += batch.length;
    }
    done += batch.length;
    onProgress?.(done, pages.length);
  };
  await Promise.all(requirementBatches(pages).map(read));
  if (failedPages === pages.length) throw new Error(lastError);
  return { found, model, pages: pages.length, failedPages, capped: doc.pageCount > MAX_REQUIREMENT_PAGES, upTo: MAX_REQUIREMENT_PAGES, cost };
}

/** Reads a stored RFP and returns the project details it states, each with its page and quote, for the user to accept (lib/rfp applyRfpFacts). */
export async function readRfpFacts(doc: StoredDocument, signal?: AbortSignal): Promise<RfpFact[]> {
  const pages = rfpPages(await readStoredText(doc, { first: 1, last: Math.min(doc.pageCount, 150) }));
  return (await aiJob<{ facts: RfpFact[] }>("rfp-facts", { pages }, signal)).facts;
}

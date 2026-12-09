// Project files that persist (Marcel, 15 Oct: "the project documents are the files" — the AI and every
// source pop-up read what was uploaded in Project files, never a second upload). Each PDF is stored
// once, privately, in the project's Vercel Blob store; its page text is stored beside it in chunks so
// the AI can read it later, and pages are rendered in the browser from byte ranges of the original.
//
// This module is shared by the browser and the server: types, validation and pure lookups only.

export type DocKind = "drawings" | "manual" | "other";

/** One drawing sheet: its PDF page and what its title block says. */
export type StoredSheet = { page: number; sheet: string; title: string; date: string };
/** One project-manual section and its PDF page range. */
export type StoredSection = { section: string; title: string; first: number; last: number };

export type StoredDocument = {
  id: string;
  projectId: string;
  name: string;
  category: string;
  kind: DocKind;
  /** Revisions of the same document share a series (the first upload's id); revision counts 1, 2, 3. */
  series: string;
  revision: number;
  size: number;
  pageCount: number;
  uploadedAt: string;
  /** Private Blob pathname and URL of the original PDF. The URL only works with the store's token. */
  sourcePath: string;
  sourceUrl: string;
  /** Pages of text per stored chunk, and how many chunks there are. */
  textChunk: number;
  textChunks: number;
  sheets: StoredSheet[];
  sections: StoredSection[];
  /** The splitter that found `sections` (lib/manual-sections SECTIONS_VERSION); older manuals are split again on load. */
  sectionsVersion?: number;
  /** The reader that last read this drawing set's missing sheet numbers and titles (lib/sheet-titles SHEET_TITLES_VERSION). */
  titlesVersion?: number;
  /** SHA-256 of the PDF, so an identical upload reuses this stored copy instead of storing it again. */
  hash?: string;
  /**
   * Set by the server when this upload reuses an identical file stored for another upload: that upload's project and
   * id, whose folder holds the page text (the PDF's sourcePath already points there). Never set by the browser.
   */
  textFrom?: { projectId: string; docId: string };
};

export type ProjectFileIndex = { projectId: string; documents: StoredDocument[]; updatedAt: string };
/** `ocr`: read off the page image by OCR because the page has no text layer (a scanned sheet), saved once for everyone. */
export type PageText = { page: number; text: string; ocr?: boolean };
/** A page with less text than this has no real text layer: a scanned or drawn-only sheet. */
export const SCANNED_PAGE_TEXT = 20;

/**
 * A stored chunk with one scanned page's OCR text put in (or replaced), the other pages as they were; null when that
 * page has its own text layer, which OCR text never replaces.
 */
export function withOcrPage(pages: PageText[], page: number, text: string): PageText[] | null {
  const there = pages.find(p => p.page === page);
  if (there && !there.ocr && there.text.trim().length >= SCANNED_PAGE_TEXT) return null;
  const entry: PageText = { page, text: text.slice(0, 200_000), ocr: true };
  return there ? pages.map(p => p.page === page ? entry : p) : [...pages, entry].sort((a, b) => a.page - b.page);
}

export const TEXT_CHUNK = 100;
export const MAX_SOURCE_BYTES = 600 * 1024 * 1024;
/**
 * Pages the server reads per request when a PDF is uploaded (lib/pdf-page-text): a drawing sheet's text can take a second
 * or more, a manual page a few milliseconds (5 Dec, on a local PC: Whittier Vol 2's 190 sheets 37 s, its slowest 25 sheets
 * 9 s; the 624-page project manual 8 s).
 */
export const READ_BATCH_PAGES: Record<DocKind, number> = { drawings: 25, manual: 100, other: 100 };
/** Most pages one read request may ask for, and most text it answers with (a function answers at most 4.5 MB). */
export const MAX_READ_PAGES = 100;
export const MAX_READ_CHARS = 3_000_000;
/** Largest byte range one request returns (functions answer at most 4.5 MB). */
export const MAX_RANGE_BYTES = 4 * 1024 * 1024;
/** Budget: the owner's budget or an earlier estimate (Marcel, 24 Oct: "if you want to upload the budget, you can"). */
export const DOCUMENT_CATEGORIES = ["Drawings", "Specifications", "Reports", "RFP", "Contracts", "Addenda", "Budget", "Other"] as const;

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
export const validId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

export const blobRoot = (projectId: string) => `project-files/${projectId}`;
export const indexPath = (projectId: string) => `${blobRoot(projectId)}/index.json`;
export const sourcePath = (projectId: string, docId: string) => `${blobRoot(projectId)}/${docId}/source.pdf`;
export const textPath = (projectId: string, docId: string, chunk: number) => `${blobRoot(projectId)}/${docId}/text-${chunk}.json`;
/**
 * A drawing set's pages laid out in blocks (lib/sheet-blocks), in the same chunks as its page text and beside it, for the
 * read of every sheet. `version`: the layout rules they were made with (BLOCKS_VERSION); a new version is laid out again.
 */
export const blocksPath = (projectId: string, docId: string, chunk: number, version: number) => `${blobRoot(projectId)}/${docId}/blocks${version}-${chunk}.json`;
/** Which stored copy a PDF's fingerprint points to (lib/project-files-store findCopy). */
export const hashPath = (hash: string) => `file-hashes/${hash}.json`;
export const isHash = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
/** Where a document's page text is stored: its own folder, or the upload whose identical file it reuses. */
export const textSource = (doc: Pick<StoredDocument, "projectId" | "id" | "textFrom">) => doc.textFrom ?? { projectId: doc.projectId, docId: doc.id };

export const kindForCategory = (category: string): DocKind => category === "Drawings" ? "drawings" : category === "Specifications" ? "manual" : "other";
export const revisionLabel = (doc: Pick<StoredDocument, "revision">) => `V${doc.revision}`;

/** "A-101", "a101", "A 10.1" → "A101" / "A10.1": compare sheet numbers the way people write them. */
export const sheetKey = (sheet: string) => sheet.toUpperCase().replace(/[\s_-]+/g, "").replace(/^([A-Z]+)0+(\d)/, "$1$2");

/** The newest revision of every document, in upload order. */
export function latestDocuments(docs: StoredDocument[]): StoredDocument[] {
  const best = new Map<string, StoredDocument>();
  for (const doc of docs) if ((best.get(doc.series)?.revision ?? 0) < doc.revision) best.set(doc.series, doc);
  return docs.filter(doc => best.get(doc.series) === doc);
}

/** Every revision of a document, oldest first. */
export const revisionsOf = (docs: StoredDocument[], series: string) => docs.filter(doc => doc.series === series).sort((a, b) => a.revision - b.revision);

/** Where a sheet number's current version lives (drawingLog): document and PDF page. */
export function findSheet(docs: StoredDocument[], sheet: string): { doc: StoredDocument; sheet: StoredSheet } | null {
  const key = sheetKey(sheet);
  const found = key ? drawingLog(docs).sheets.find(s => s.key === key) : undefined;
  if (!found) return null;
  const { doc, page, sheet: number, title, date } = found.current;
  return { doc, sheet: { page, sheet: number, title, date } };
}

/** The newest project manual (the largest, when a project has several specification PDFs). */
export function findManual(docs: StoredDocument[]): StoredDocument | null {
  return latestDocuments(docs).filter(d => d.kind === "manual").sort((a, b) => b.pageCount - a.pageCount)[0] ?? null;
}

/** A specification section and the volume (stored file) it is printed in. */
export type VolumeSection = StoredSection & { doc: StoredDocument };

/**
 * Every specification section of the project, across all its specification files (Marcel, 24 Oct: the manual
 * can come as "Project manual V1" and "V2", not combined). The newest revision of each file, volumes in name
 * order (Vol 1 before Vol 2), sections in page order. A section found in two volumes counts once, where it
 * runs longer (a table of contents line is one page; the section itself is several).
 */
export function specificationSections(docs: StoredDocument[]): VolumeSection[] {
  const volumes = latestDocuments(docs).filter(d => d.kind === "manual").sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const best = new Map<string, VolumeSection>();
  for (const doc of volumes) for (const s of [...doc.sections].sort((a, b) => a.first - b.first)) {
    const key = s.section.replace(/\s+/g, ""), was = best.get(key);
    if (!was || s.last - s.first > was.last - was.first) best.set(key, { ...s, doc });
  }
  return [...best.values()];
}

/** A section's page range in whichever specification volume holds it, e.g. "09 29 00". */
export function findSection(docs: StoredDocument[], section: string): { doc: StoredDocument; section: StoredSection } | null {
  const key = section.replace(/\s+/g, "");
  const found = specificationSections(docs).find(s => s.section.replace(/\s+/g, "") === key);
  if (!found) return null;
  const { doc, ...stored } = found;
  return { doc, section: stored };
}

export const chunkFor = (page: number, size = TEXT_CHUNK) => Math.floor((page - 1) / size);

/** Validates a document record sent by a browser before it is saved in the index. */
export function parseDocument(raw: unknown, projectId: string): StoredDocument {
  const o = (raw ?? {}) as Record<string, any>;
  const text = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
  const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? v as number : NaN;
  if (!validId(o.id) || !validId(o.series)) throw new Error("A document needs its id and series.");
  const expected = sourcePath(projectId, o.id);
  if (o.sourcePath !== expected) throw new Error("The stored file is not in this project's folder.");
  if (typeof o.sourceUrl !== "string" || !/^https:\/\/[a-z0-9]+\.private\.blob\.vercel-storage\.com\//.test(o.sourceUrl) || !o.sourceUrl.includes(`/${expected}`)) throw new Error("Unknown stored file address.");
  const doc: StoredDocument = {
    id: o.id, projectId, name: text(o.name, 255), category: text(o.category, 40) || "Other", kind: ["drawings", "manual", "other"].includes(o.kind) ? o.kind : "other",
    series: o.series, revision: int(o.revision, 1, 999), size: int(o.size, 1, MAX_SOURCE_BYTES), pageCount: int(o.pageCount, 1, 20_000),
    uploadedAt: text(o.uploadedAt, 40) || new Date().toISOString(), sourcePath: expected, sourceUrl: o.sourceUrl,
    textChunk: int(o.textChunk ?? TEXT_CHUNK, 1, 1000), textChunks: int(o.textChunks, 0, 20_000),
    ...parseSheetsAndSections(o),
    ...(isHash(o.hash) ? { hash: o.hash } : {}),
  };
  if (!doc.name || [doc.revision, doc.size, doc.pageCount, doc.textChunk, doc.textChunks].some(n => !Number.isFinite(n))) throw new Error("The document record is incomplete.");
  return doc;
}

/** A document record's sheets and manual sections, as a browser sends them (after upload, titles and sections may change). */
export function parseSheetsAndSections(o: Record<string, any>): Pick<StoredDocument, "sheets" | "sections" | "sectionsVersion" | "titlesVersion"> {
  const text = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
  const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? v as number : NaN;
  return {
    sheets: (Array.isArray(o.sheets) ? o.sheets : []).slice(0, 20_000).map((s: any) => ({ page: int(s?.page, 1, 20_000), sheet: text(s?.sheet, 40), title: text(s?.title, 200), date: text(s?.date, 40) })).filter((s: StoredSheet) => Number.isFinite(s.page)),
    sections: (Array.isArray(o.sections) ? o.sections : []).slice(0, 5_000).map((s: any) => ({ section: text(s?.section, 20), title: text(s?.title, 200), first: int(s?.first, 1, 20_000), last: int(s?.last, 1, 20_000) })).filter((s: StoredSection) => s.section && Number.isFinite(s.first) && Number.isFinite(s.last)),
    ...(Number.isInteger(o.sectionsVersion) && o.sectionsVersion >= 1 && o.sectionsVersion <= 100 ? { sectionsVersion: o.sectionsVersion as number } : {}),
    ...(Number.isInteger(o.titlesVersion) && o.titlesVersion >= 1 && o.titlesVersion <= 100 ? { titlesVersion: o.titlesVersion as number } : {}),
  };
}

/**
 * A new upload that reuses an identical stored file (Danial, 28 Oct: uploading the same 290 MB drawing set for each
 * test filled the free 1 GB store and got it suspended). It takes the stored copy's PDF, page text, sheets and
 * sections, and its own name, project, id and date; `textFrom` says where the text lives.
 */
export function reuseDocument(copy: StoredDocument, upload: Pick<StoredDocument, "id" | "projectId" | "name" | "category" | "series" | "revision" | "uploadedAt">): StoredDocument {
  return { ...copy, ...upload, textFrom: textSource(copy) };
}

/**
 * A deleted project's stored PDFs that other projects still read (Danial, 19 Nov: "make sure the delete button deletes
 * the project completely"): an upload elsewhere that reused one (reuseDocument) points at this project's folder for its
 * PDF and page text, so that file's folder stays, and the fingerprint is handed to that upload. Every other file goes.
 */
export function filesStillUsed(projectId: string, own: StoredDocument[], others: StoredDocument[]): { doc: StoredDocument; usedBy: StoredDocument }[] {
  return own.filter(d => !d.textFrom).flatMap(doc => {
    const usedBy = others.find(o => o.projectId !== projectId && ((o.textFrom?.projectId === projectId && o.textFrom.docId === doc.id) || o.sourcePath === doc.sourcePath));
    return usedBy ? [{ doc, usedBy }] : [];
  });
}

/** Adds or replaces a document in an index (pure). */
export function upsertDocument(index: ProjectFileIndex, doc: StoredDocument): ProjectFileIndex {
  return { ...index, documents: [...index.documents.filter(d => d.id !== doc.id), doc], updatedAt: new Date().toISOString() };
}

/**
 * A file name as typed when renaming: trimmed, without the characters a file name can't hold, and still a
 * PDF ("Level 1 plan" → "Level 1 plan.pdf"). Throws a message for the person when nothing is left.
 */
export function cleanFileName(raw: unknown): string {
  const name = (typeof raw === "string" ? raw : "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  const base = name.replace(/\.pdf$/i, "").trim();
  if (!base) throw new Error("Give the file a name.");
  if (base.length > 250) throw new Error("A file name can be at most 250 characters.");
  return `${base}.pdf`;
}

/**
 * Renames a file: every revision of the series takes the new name, so the file reads the same in every
 * screen (pure). No two files in a project share a name, the way uploads already work.
 */
export function renameSeries(index: ProjectFileIndex, series: string, raw: unknown): ProjectFileIndex {
  const name = cleanFileName(raw);
  if (!index.documents.some(d => d.series === series)) throw new Error("This file was deleted.");
  if (latestDocuments(index.documents).some(d => d.series !== series && d.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is already a file named ${name}.`);
  return { ...index, documents: index.documents.map(d => d.series === series ? { ...d, name } : d), updatedAt: new Date().toISOString() };
}

export const emptyIndex = (projectId: string): ProjectFileIndex => ({ projectId, documents: [], updatedAt: "" });

// ── List of drawings / Exhibit B ────────────────────────────────────────────

const DISCIPLINES: [RegExp, string][] = [
  [/^CP/, "Code"], [/^CIV|^C\d/, "Civil"], [/^L/, "Landscape"], [/^AQ/, "Aquatics"], [/^AD/, "Architectural demolition"], [/^A/, "Architectural"], [/^K/, "Food service"],
  [/^S/, "Structural"], [/^FP/, "Fire protection"], [/^P/, "Plumbing"], [/^M/, "Mechanical"], [/^E/, "Electrical"], [/^T/, "Technology"], [/^G/, "General"],
];
export const disciplineOf = (sheet: string) => DISCIPLINES.find(([re]) => re.test(sheet.toUpperCase()))?.[1] ?? "Other";

/** `revisions`: how many versions of this sheet were uploaded; the row is the current one (V`revisions`). */
export type RegisterRow = { sheet: string; title: string; discipline: string; date: string; doc: StoredDocument; page: number; revisions: number };

/** Every named sheet at its current version (drawingLog), in the order sheets first appeared. */
export function drawingRegister(docs: StoredDocument[]): RegisterRow[] {
  return drawingLog(docs).sheets.map(s => ({ sheet: s.sheet, title: s.title, discipline: s.discipline, date: s.date, doc: s.current.doc, page: s.current.page, revisions: s.versions.length }));
}

// ── Drawing log ─────────────────────────────────────────────────────────────
// Marcel (22 Oct, and his Procore video of 23 Oct): every drawings upload is a set, and a set may hold
// one sheet or all of them. A sheet number's newest upload is its current version; sheets a set leaves
// out stay as they were, and every earlier version is kept (V1, V2, V3 …).
// ponytail: upload order decides "newest", so uploading an older issue after a newer one makes it current.

/** One uploaded version of a sheet: the page it is on and what its title block says. */
export type SheetVersion = StoredSheet & { version: number; doc: StoredDocument };
export type LogSheet = { key: string; sheet: string; title: string; discipline: string; date: string; current: SheetVersion; versions: SheetVersion[] };
/**
 * What one upload did: sheet numbers it added, sheet numbers it revised, pages with no sheet number
 * (to name before they count), sheet numbers it holds twice (only the first page counts), and how many of
 * its sheets are still current.
 */
export type LogSet = { doc: StoredDocument; added: string[]; revised: string[]; unnamed: number[]; repeated: string[]; current: number };
export type DrawingLog = { sheets: LogSheet[]; sets: LogSet[] };

const uploadOrder = (a: StoredDocument, b: StoredDocument) => a.uploadedAt.localeCompare(b.uploadedAt) || (a.series === b.series ? a.revision - b.revision : 0);

export function drawingLog(docs: StoredDocument[]): DrawingLog {
  const byKey = new Map<string, LogSheet>();
  const sets: LogSet[] = [];
  for (const doc of docs.filter(d => d.kind === "drawings").sort(uploadOrder)) {
    const set: LogSet = { doc, added: [], revised: [], unnamed: [], repeated: [], current: 0 };
    const seen = new Set<string>();
    for (const s of [...doc.sheets].sort((a, b) => a.page - b.page)) {
      const key = sheetKey(s.sheet);
      if (!key) { set.unnamed.push(s.page); continue; }
      if (seen.has(key)) { set.repeated.push(s.sheet); continue; }
      seen.add(key);
      const prior = byKey.get(key);
      const version: SheetVersion = { ...s, version: (prior?.versions.length ?? 0) + 1, doc };
      if (prior) {
        prior.versions.push(version);
        Object.assign(prior, { current: version, sheet: s.sheet, title: s.title || prior.title, date: s.date, discipline: disciplineOf(s.sheet) });
        set.revised.push(s.sheet);
      } else {
        byKey.set(key, { key, sheet: s.sheet, title: s.title, discipline: disciplineOf(s.sheet), date: s.date, current: version, versions: [version] });
        set.added.push(s.sheet);
      }
    }
    sets.push(set);
  }
  const sheets = [...byKey.values()];
  for (const set of sets) set.current = sheets.filter(s => s.current.doc === set.doc).length;
  return { sheets, sets };
}

/**
 * Pages of the newest drawing sets with no sheet number yet. The drawing log leaves them out until they are named, so
 * the Sheets list showed 222 of Whittier's 431 sheets and "page 11" found nothing (Marcel, 7 Dec); they are listed after
 * the sheets, to open and to name.
 */
export type UnnamedPage = { doc: StoredDocument; page: number; title: string };
export const unnamedPages = (docs: StoredDocument[]): UnnamedPage[] =>
  latestDocuments(docs).filter(d => d.kind === "drawings")
    .flatMap(doc => doc.sheets.filter(s => !sheetKey(s.sheet)).sort((a, b) => a.page - b.page).map(s => ({ doc, page: s.page, title: s.title })));
/** Whether a search finds an unnamed page: by "page 11", its title or its file's name. */
export const unnamedMatches = (p: UnnamedPage, query: string) => `page ${p.page} ${p.title} ${p.doc.name}`.toLowerCase().includes(query.trim().toLowerCase());

/**
 * The pages of a drawing set the AI left without a sheet number or a title, every page of the file counted (one missing
 * from its list too), for the upload check's Show unread (Danial, 9 Dec: "in case there are some that the AI missed, so we
 * could still see them"; Whittier Vol 2's FP-003 was too big to draw and kept no title).
 */
export function unreadSheets(doc: StoredDocument): StoredSheet[] {
  if (doc.kind !== "drawings") return [];
  const byPage = new Map(doc.sheets.map(s => [s.page, s]));
  const out: StoredSheet[] = [];
  for (let page = 1; page <= doc.pageCount; page++) {
    const sheet = byPage.get(page) ?? { page, sheet: "", title: "", date: "" };
    if (!sheetKey(sheet.sheet) || !sheet.title.trim()) out.push(sheet);
  }
  return out;
}

/** A file the AI read no text from at all: a scan without a text layer, or a file whose reading failed. */
export const unreadFile = (doc: StoredDocument): boolean => doc.textChunks === 0;

/** The sheet on a document's page, which version that page is, and whether it is the current one. */
export function sheetAt(log: DrawingLog, docId: string, page: number): { sheet: LogSheet; version: SheetVersion; current: boolean } | null {
  for (const sheet of log.sheets) {
    const version = sheet.versions.find(v => v.doc.id === docId && v.page === page);
    if (version) return { sheet, version, current: version === sheet.current };
  }
  return null;
}

/**
 * The document with corrected sheet numbers (and titles): naming the pages an upload could not read, or
 * making a page the next version of a sheet. Save it with updateProjectDocument.
 */
export function withSheetNumbers(doc: StoredDocument, changes: { page: number; sheet: string; title?: string }[]): StoredDocument {
  if (doc.kind !== "drawings") throw new Error("Only drawing sets have sheet numbers.");
  const sheets = [...doc.sheets];
  for (const change of changes) {
    const sheet = change.sheet.trim(), title = change.title?.trim();
    if (!Number.isInteger(change.page) || change.page < 1 || change.page > doc.pageCount) throw new Error(`${doc.name} has no page ${change.page}.`);
    if (!sheetKey(sheet) || sheet.length > 40) throw new Error("Enter a sheet number such as A-101 (up to 40 characters).");
    if (title !== undefined && title.length > 200) throw new Error("Keep the sheet title under 200 characters.");
    const at = sheets.findIndex(s => s.page === change.page);
    const next = { page: change.page, sheet, title: title ?? (at >= 0 ? sheets[at].title : ""), date: at >= 0 ? sheets[at].date : "" };
    if (at >= 0) sheets[at] = next; else sheets.push(next);
  }
  for (const change of changes) {
    const other = sheets.find(s => s.page !== change.page && sheetKey(s.sheet) === sheetKey(change.sheet));
    if (other) throw new Error(`Page ${other.page} of ${doc.name} is already sheet ${other.sheet}.`);
  }
  return { ...doc, sheets: sheets.sort((a, b) => a.page - b.page) };
}

/**
 * Exhibit B, the list of documents a subcontract is priced on (Marcel, 15 Oct): reports and other
 * project documents, every drawing with its date, and every specification section. The dates are what
 * lets a contractor say "you acknowledged these drawings, dated this, so the work is yours".
 */
export function exhibitBRows(docs: StoredDocument[]): string[][] {
  const latest = latestDocuments(docs);
  const day = (iso: string) => iso.slice(0, 10);
  return [
    ["Part", "Number", "Title", "Date", "Document"],
    ...latest.filter(d => d.kind === "other").map(d => ["Documents", "", d.name.replace(/\.pdf$/i, ""), day(d.uploadedAt), `${d.name} (${revisionLabel(d)})`]),
    ...drawingRegister(docs).map(r => ["Drawings", r.sheet, r.title, r.date, `${r.doc.name} (${revisionLabel(r.doc)})`]),
    ...latest.filter(d => d.kind === "manual").flatMap(d => d.sections.map(s => ["Specifications", s.section, s.title, day(d.uploadedAt), `${d.name} (${revisionLabel(d)}), pages ${s.first}–${s.last}`])),
  ];
}

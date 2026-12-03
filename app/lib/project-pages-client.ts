"use client";

// Every page of a project's documents as the memory check reads them (lib/memory-check CheckPage), for the lines a trade's
// own pages don't settle (Danial, 1 Dec: "look for Marcel's lines across the whole project"). On 2626 Penn the package
// setup gave 07 21 00 Thermal Insulation to Waterproofing, so Drywall's reading never saw the pages its seven insulation
// lines are on, and nothing gave it Division 01's green-building pages for its LEED lines.

import { drawingRegister, latestDocuments, type StoredDocument } from "./project-files";
import { readStoredText } from "./project-files-client";
import type { CheckPage } from "./memory-check";

/**
 * Whether a trade's reading looks for the lines its own pages don't settle on the rest of the project. Off (Danial, 3 Dec,
 * "Switch it off"): on 2626 Penn Drywall it added 10 lines for about $0.03, of which one was a line of Marcel's bid form no
 * reading had found (CFMF kickers and boxes, on S0307), four were work 2626 gives to other trades (blocking, firestopping of
 * penetrations, door installs) and five were of little use. Turn it on when it has been measured on another trade or project.
 */
export const SEARCH_REST_OF_PROJECT = false;

/** Pages with less text than this say nothing a line could rest on (a blank or a title page). */
const MIN_TEXT = 40;
const loaded = new Map<string, Promise<CheckPage[]>>();

/**
 * Every page of the project's current specification volumes, drawing sheets and reports, with where each is: its section
 * in a volume, its sheet in a drawing set, the report and page. Front matter outside every section and superseded sheets
 * are left out. Read once for a set of documents (every trade of a run shares it), from the page text the readings load
 * anyway (lib/project-files-client readStoredText caches it); a file that can't be read is left out.
 */
export function projectCheckPages(documents: StoredDocument[]): Promise<CheckPage[]> {
  const docs = latestDocuments(documents);
  const key = docs.map(d => `${d.id}:${d.revision}`).sort().join("|");
  let pages = loaded.get(key);
  if (!pages) {
    pages = loadPages(docs);
    loaded.set(key, pages);
  }
  return pages;
}

async function loadPages(docs: StoredDocument[]): Promise<CheckPage[]> {
  const sheets = new Map(drawingRegister(docs).map(r => [`${r.doc.id}:${r.page}`, r]));
  const wanted = docs.filter(d => d.kind === "manual" || d.kind === "drawings" || (d.kind === "other" && d.category === "Reports"));
  const read = await Promise.all(wanted.map(doc => readStoredText(doc).catch(() => [])));
  return wanted.flatMap((doc, i) => read[i].flatMap((p): CheckPage[] => {
    if (p.text.trim().length < MIN_TEXT) return [];
    // Its file's page count, so a line citing the page can add the file to the run's documents (lib/memory-check).
    const documentPages = doc.pageCount;
    if (doc.kind === "drawings") {
      const row = sheets.get(`${doc.id}:${p.page}`);
      return row ? [{ document: doc.name, page: p.page, text: p.text, where: row.sheet, sheet: row.sheet, documentPages, ...(row.discipline ? { discipline: row.discipline } : {}) }] : [];
    }
    if (doc.kind === "manual") {
      // The narrowest section holding the page, as the trades' readings name it ("07 21 00").
      const section = doc.sections.filter(s => p.page >= s.first && p.page <= s.last).sort((a, b) => (a.last - a.first) - (b.last - b.first))[0];
      return section ? [{ document: doc.name, page: p.page, text: p.text, where: section.section, sheet: null, documentPages }] : [];
    }
    return [{ document: doc.name, page: p.page, text: p.text, where: `${doc.name.replace(/\.pdf$/i, "").slice(0, 44)} p. ${p.page}`, sheet: null, documentPages }];
  }));
}

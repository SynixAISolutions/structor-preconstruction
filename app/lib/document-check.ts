// Structor Check finding document issues by itself (roadmap; the manual said "Structor does not check the documents for
// conflicts on its own"). A scan of the text already read from the project's drawings and project manual, with no AI
// and nothing spent, for the issues an estimator otherwise finds by hand:
//   - a sheet cited on the drawings (a detail callout, a "see" note, the sheet index) that isn't in the set;
//   - a sheet in the set that the drawing index doesn't list;
//   - two pages of one set carrying the same sheet number;
//   - a specification section cited on the drawings or in the manual that the project manual doesn't have.
// Each finding becomes a Structor Check issue awaiting the contractor's review (lib/rfi, origin "check"), keyed so that
// scanning again never brings back one already raised, answered or dismissed. Pure.

import { CSI_DIVISIONS } from "./csi";
import { disciplineOf, sheetKey } from "./project-files";
import type { Severity } from "./rfi";

export type CheckSheet = { page: number; sheet: string; title: string };
export type CheckDoc = { id: string; name: string; kind: string; sheets: CheckSheet[]; sections: { section: string; title: string; first: number; last: number }[] };
export type CheckPage = { docId: string; page: number; text: string };
export type Finding = { key: string; title: string; detail: string; category: string; severity: Severity; source: string; trade: string };

const MAX_PLACES = 6;
/** "A-101 (p. 12), A-102 (p. 13) and 4 more". */
function places(list: string[]): string {
  const unique = [...new Set(list)];
  return unique.length <= MAX_PLACES ? unique.join(", ") : `${unique.slice(0, MAX_PLACES).join(", ")} and ${unique.length - MAX_PLACES} more`;
}
const where = (doc: CheckDoc, page: number) => {
  const sheet = doc.sheets.find(s => s.page === page);
  if (sheet?.sheet) return sheet.sheet;
  const section = doc.sections.find(s => page >= s.first && page <= s.last);
  return section ? `Section ${section.section}` : `${doc.name} p. ${page}`;
};

/** The letters the set's sheet numbers start with ("A", "AD", "FP"…), longest first so "FP" wins over "F". */
function prefixesOf(sheets: CheckSheet[]): string[] {
  const found = new Set<string>();
  for (const s of sheets) { const m = /^([A-Z]{1,3})[-.\s]?\d/.exec(s.sheet.trim().toUpperCase()); if (m) found.add(m[1]); }
  return [...found].sort((a, b) => b.length - a.length);
}

/** Sheet numbers printed in a page's text, in the set's own style (its prefixes, three digits or more). */
export function citedSheets(text: string, prefixes: string[]): string[] {
  if (!prefixes.length) return [];
  const re = new RegExp(`(?<![A-Z0-9.-])(${prefixes.join("|")})[-.]?(\\d{1,2}\\.\\d{2}|\\d{3,4})([A-Z]?)(?![A-Z0-9]|\\.\\d)`, "g");
  const out: string[] = [];
  for (const m of text.toUpperCase().matchAll(re)) out.push(`${m[1]}-${m[2]}${m[3]}`);
  return out;
}

/** Specification sections cited after "Section", "Spec" or "Specification": "09 21 16", "092116", "09-21-16.13". */
export function citedSections(text: string): string[] {
  const out: string[] = [];
  const re = /\b(?:spec(?:ification)?s?\.?|sections?)\s*(?:no\.?\s*)?(\d{2})[\s-]?(\d{2})[\s-]?(\d{2})(?:\.\d{2})?\b/gi;
  // "00 00 00" is a template's placeholder, not a section.
  for (const m of text.matchAll(re)) if (Number(m[1]) <= 49 && `${m[1]}${m[2]}${m[3]}` !== "000000") out.push(`${m[1]} ${m[2]} ${m[3]}`);
  return out;
}
const sectionKey = (section: string) => section.replace(/\D/g, "").slice(0, 6);

/** Every finding in the documents, from their sheets, sections and page text. */
export function findDocumentIssues(docs: readonly CheckDoc[], pages: readonly CheckPage[]): Finding[] {
  const findings: Finding[] = [];
  const drawings = docs.filter(d => d.kind === "drawings" && d.sheets.length);
  const manuals = docs.filter(d => d.sections.length);
  const textOf = new Map<string, CheckPage[]>();
  for (const p of pages) textOf.set(p.docId, [...(textOf.get(p.docId) ?? []), p]);

  // ── The drawings: repeated numbers, the sheet index, sheets cited but missing ──
  const inSet = new Map<string, string>();
  for (const d of drawings) for (const s of d.sheets) if (sheetKey(s.sheet)) inSet.set(sheetKey(s.sheet), s.sheet);
  const prefixes = prefixesOf(drawings.flatMap(d => d.sheets));
  for (const d of drawings) {
    const byKey = new Map<string, number[]>();
    for (const s of d.sheets) if (sheetKey(s.sheet)) byKey.set(sheetKey(s.sheet), [...(byKey.get(sheetKey(s.sheet)) ?? []), s.page]);
    for (const [key, at] of byKey) if (at.length > 1) {
      const number = d.sheets.find(s => sheetKey(s.sheet) === key)!.sheet;
      findings.push({ key: `repeated:${d.id}:${key}`, category: "Sheet numbering", severity: "low", trade: disciplineOf(number),
        title: `Two pages of ${d.name} are numbered ${number}`, source: `${d.name}, pages ${at.join(", ")}`,
        detail: `Pages ${at.join(" and ")} both carry sheet number ${number}. Check which sheet each one is: only the first appears in the drawing log, and a callout to ${number} may mean either.` });
    }
  }
  // The index: the page that names the most of the set's sheets.
  const cites = new Map<string, { sheet: string; at: string[] }>();
  let index: { doc: CheckDoc; page: number; keys: Set<string> } | null = null;
  for (const d of drawings) for (const p of textOf.get(d.id) ?? []) {
    const here = citedSheets(p.text, prefixes);
    const keys = new Set(here.map(sheetKey));
    const own = sheetKey(d.sheets.find(s => s.page === p.page)?.sheet ?? "");
    const known = [...keys].filter(k => inSet.has(k)).length;
    if (known >= 10 && known >= inSet.size * 0.4 && (!index || known > [...index.keys].filter(k => inSet.has(k)).length)) index = { doc: d, page: p.page, keys };
    for (const cited of here) {
      const key = sheetKey(cited);
      if (key === own || inSet.has(key)) continue;
      const entry = cites.get(key) ?? { sheet: cited, at: [] };
      entry.at.push(where(d, p.page));
      cites.set(key, entry);
    }
  }
  // Pages without a number could be any of the cited sheets: until (nearly) every page is named, say so instead.
  const unnamed = drawings.map(d => ({ d, pages: d.sheets.filter(s => !sheetKey(s.sheet)).map(s => s.page) })).filter(u => u.pages.length);
  const unnamedCount = unnamed.reduce((n, u) => n + u.pages.length, 0), total = drawings.reduce((n, d) => n + d.sheets.length, 0);
  const judged = unnamedCount <= Math.max(3, total * 0.02);
  if (!judged) for (const u of unnamed) findings.push({ key: `unnamed:${u.d.id}:${u.pages.length}`, category: "Sheet numbering", severity: "low", trade: "",
    title: `${u.pages.length} pages of ${u.d.name} have no sheet number`, source: `${u.d.name}, pages ${places(u.pages.map(String))}`,
    detail: `Structor couldn't read a sheet number on ${u.pages.length} pages of ${u.d.name}. Name them in Upload check (Project files), then check the documents again: until they are named, sheets cited on the drawings can't be told missing.` });
  // Missing sheets, one issue per discipline, listing each with where it is cited.
  const missingByDiscipline = new Map<string, { sheet: string; at: string[]; fromIndex: boolean }[]>();
  if (judged) for (const [key, { sheet, at }] of cites) {
    const fromIndex = Boolean(index && index.keys.has(key) && at.includes(where(index.doc, index.page)));
    const discipline = disciplineOf(sheet);
    missingByDiscipline.set(discipline, [...(missingByDiscipline.get(discipline) ?? []), { sheet, at, fromIndex }]);
  }
  for (const [discipline, list] of missingByDiscipline) {
    const sheets = list.map(m => m.sheet), one = list.length === 1;
    findings.push({ key: `missing-sheets:${discipline}:${list.map(m => sheetKey(m.sheet)).sort().join(",")}`, category: "Missing sheet", trade: discipline,
      severity: list.some(m => m.at.length > 1 || m.fromIndex) ? "medium" : "low",
      title: one ? `Sheet ${sheets[0]} is cited but isn't in the drawings` : `${list.length} ${discipline.toLowerCase()} sheets are cited but aren't in the drawings`,
      source: one ? `Cited on ${places(list[0].at)}` : `${places(sheets)}`,
      detail: `${list.map(m => `${m.sheet}: ${m.fromIndex ? "listed in the drawing index" : "referred to"}${m.at.length ? ` on ${places(m.at)}` : ""}`).join("; ")}. No uploaded drawing set has ${one ? "it" : "them"}: ${one ? "it" : "each"} may be a sheet still to be issued, a misprint in a callout, or a set not uploaded yet. Ask the architect if it isn't clear.` });
  }
  if (index && judged) {
    const notListed = [...inSet].filter(([k]) => !index!.keys.has(k)).map(([, sheet]) => sheet);
    if (notListed.length) findings.push({ key: `not-in-index:${index.doc.id}:${notListed.map(sheetKey).sort().join(",")}`, category: "Sheet index", severity: "low", trade: "",
      title: `${notListed.length} sheet${notListed.length === 1 ? " isn't" : "s aren't"} in the drawing index`, source: `Index on ${where(index.doc, index.page)}`,
      detail: `The drawing index on ${where(index.doc, index.page)} doesn't list ${places(notListed)}. Check the set is complete and current, and that bidders were told about the added sheets.` });
  }

  // ── The project manual: sections cited but not in it ──
  if (manuals.length) {
    const have = new Set(manuals.flatMap(m => m.sections.map(s => sectionKey(s.section))));
    const missing = new Map<string, { section: string; at: string[] }>();
    for (const d of [...drawings, ...manuals]) for (const p of textOf.get(d.id) ?? []) {
      const own = d.sections.find(s => p.page >= s.first && p.page <= s.last);
      for (const section of citedSections(p.text)) {
        const key = sectionKey(section);
        if (have.has(key) || (own && sectionKey(own.section) === key)) continue;
        const entry = missing.get(key) ?? { section, at: [] };
        entry.at.push(where(d, p.page));
        missing.set(key, entry);
      }
    }
    // One issue per division, listing each section with where it is cited.
    const byDivision = new Map<string, { section: string; at: string[] }[]>();
    for (const [key, entry] of missing) byDivision.set(key.slice(0, 2), [...(byDivision.get(key.slice(0, 2)) ?? []), entry]);
    for (const [division, list] of [...byDivision].sort(([a], [b]) => a.localeCompare(b))) {
      const name = CSI_DIVISIONS[division], one = list.length === 1;
      const fromDrawings = list.some(m => m.at.some(a => !/^Section |p\. \d/.test(a)));
      findings.push({ key: `missing-sections:${division}:${list.map(m => sectionKey(m.section)).sort().join(",")}`, category: "Missing section",
        severity: fromDrawings || list.some(m => m.at.length > 1) ? "medium" : "low", trade: name ? `${division} · ${name}` : "",
        title: one ? `Section ${list[0].section} is cited but isn't in the project manual` : `${list.length} sections of Division ${division} are cited but aren't in the project manual`,
        source: one ? `Cited in ${places(list[0].at)}` : places(list.map(m => m.section)),
        detail: `${list.map(m => `${m.section}: cited in ${places(m.at.slice(0, 3))}`).join("; ")}. The project manual has no such section${one ? "" : "s"}: the work ${one ? "it covers" : "they cover"} may have no specification, or ${one ? "it is" : "they are"} on pages printed as images that haven't been read yet. Ask the architect, or which section governs instead.` });
    }
  }
  return findings;
}

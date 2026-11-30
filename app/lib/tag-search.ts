// Wall, door and window tags on every sheet (Danial, 27 Nov: "when you get to the walls or floors thing where it's labelled
// like A1000 or A10300, take that and search it across all the text read so far; if it matches any, check which sheet it's on
// and see what it is, wall or window or door"; "I need a good accuracy fix for this"). Done the way takeoff tools count tags
// (ConstructConnect Takeoff Boost, Bluebeam): the codes come from the project's own legends and schedules (partition types,
// the door schedule's marks and door types, window types), so a code's family is the legend's, never a guess from its letters;
// every sheet's text is searched for each code as a whole token ("A1" is never found inside "A10" or "SA1"); and each hit is
// checked before it counts: its print size against the family's other tags, the tag symbol drawn around it (lib/tag-symbols),
// not on the legend or schedule itself (a definition, not a use), the same tag printed twice in one spot counted once, and a
// plan told apart from an elevation, section or detail by the sheet's title and discipline. A person then confirms or rejects
// what was found (app/ui/tag-search), and confirmed door and window counts can be a takeoff line's quantity. Free: no AI.
// Pure: boxes from lib/text-anchor pageTextBoxes; lib/tag-search-client runs it over a project's sheets.

import { printedGlazingReferences } from "./glazing-detail-references";
import { sheetKey } from "./project-files";
import type { TextBox } from "./text-anchor";
import type { SymbolKind } from "./tag-symbols";

export type TagFamily = "wall" | "door" | "window";
export const TAG_FAMILIES: readonly TagFamily[] = ["wall", "door", "window"];
export const FAMILY_NAMES: Record<TagFamily, { one: string; many: string }> = { wall: { one: "wall type", many: "Wall types" }, door: { one: "door", many: "Doors" }, window: { one: "window", many: "Windows" } };

/** A sheet as the drawing register lists it (lib/project-files RegisterRow). */
export type TagSheet = { sheet: string; title: string; discipline: string };
/** A page's size in points (pdf.js viewport at scale 1). */
export type PageSize = { width: number; height: number };
/** x, y, width, height, 0 to 1 of the page from its top-left as shown, as lib/text-anchor TextBox. */
export type Area = [number, number, number, number];

/**
 * A code a legend or schedule defines: its family, the code as printed and as compared (codeKey), whether a door code is the
 * door's own mark or its type, the sheet, the row's other words, how it was read, and the part of the sheet it was read in.
 */
export type TagDefinition = { family: TagFamily; code: string; key: string; kind?: "mark" | "type"; sheet: string; what: string; how: "schedule" | "caption" | "legend" | "model"; area?: Area };

const clean = (s: string) => s.toUpperCase().replace(/[‐‑‒–—−]/g, "-").replace(/\s+/g, " ");
const round = (n: number, places = 4) => Math.round(n * 10 ** places) / 10 ** places;

/**
 * A code as compared across sheets: capitals, no spaces, no dot or hyphen where letters meet digits ("SA. 3. 10" and
 * "SA.3.10" are SA3.10, "W-2" is W2, "101-A" is 101A); a dot or hyphen between digits is kept ("1.01" is not "101").
 */
export function codeKey(code: string): string {
  return clean(code).replace(/\s+/g, "").replace(/([A-Z])[.-](?=\d)/g, "$1").replace(/(\d)[.-](?=[A-Z])/g, "$1");
}

/** A printed code: letters and digits with single dots or hyphens between, up to 12 characters ("A1", "101A", "SA.3.10", "W-2"). */
const CODE = /^[A-Z0-9](?:[A-Z0-9]|[.-](?=[A-Z0-9])){0,11}$/;
/** What a schedule's code column or a legend also holds: headings, abbreviations, words. */
const NOT_A_CODE = /^(TYPES?|MARKS?|NO|NUMBER|TAG|ID|SEE|ALL|AND|OR|THE|FOR|AT|TO|OF|ON|IN|BY|EX|EXIST|EXISTING|NEW|TYP|SIM|ETC|NA|NIC|OPT|ALT|REF|VIF|EQ|CL|MIN|MAX|HM|WD|AL|ALUM|GL|SC|HC|DOORS?|WALLS?|WINDOWS?|FRAMES?|GLASS|NOTES?|PAIR|SINGLE|DOUBLE|LEFT|RIGHT|RH|LH|RHR|LHR|FIRE|RATED|HR|REMARKS|SIZE|WIDTH|HEIGHT)$/;

/** Whether a cell or label reads as a tag's code: a letter code only of one or two letters (door types A, B, AA; never a word). */
export function isTagCode(text: string): boolean {
  const t = clean(text).trim();
  // Five digits or more is a specification section ("098129") or a zip code, never a tag.
  if (!CODE.test(t) || NOT_A_CODE.test(t) || /^\d{5,}$/.test(t)) return false;
  return /\d/.test(t) || t.length <= 2;
}

/**
 * What a code's characters alone tell. Letters with digits ("A1", "101A", "W-2") are distinctive; three digits or more ("101")
 * are a number room tags share; a letter or two, or one or two digits, are everywhere on a sheet (grid bubbles, keynotes).
 */
export function codeStrength(code: string): "strong" | "number" | "short" {
  const key = codeKey(code), letters = /[A-Z]/.test(key), digits = (key.match(/\d/g) ?? []).length;
  return letters && digits ? "strong" : !letters && digits >= 3 ? "number" : "short";
}

// ── What a sheet shows ──

export type SheetView = "plan" | "enlarged plan" | "ceiling plan" | "demolition" | "elevation" | "section" | "detail" | "schedule" | "other";
export const VIEW_NAMES: Record<SheetView, string> = { plan: "Plan", "enlarged plan": "Enlarged plan", "ceiling plan": "Ceiling plan", demolition: "Demolition", elevation: "Elevation", section: "Section", detail: "Detail", schedule: "Legend or schedule", other: "Other" };

/** Titles of the sheets that define each family: partition types, the door schedule and door types, window and storefront types. */
const FAMILY_TITLES: Record<TagFamily, RegExp> = {
  wall: /\b(WALL|PARTITION)S?\b[\s,&A-Z]{0,20}?\b(TYPES?|SCHEDULES?|LEGENDS?|ASSEMBL(Y|IES))\b/,
  door: /\bDOORS?\b[\s,&A-Z]{0,30}?\b(SCHEDULES?|TYPES?|LEGENDS?|ELEVATIONS?)\b/,
  window: /\b(WINDOWS?|GLAZING|STOREFRONTS?|CURTAIN ?WALLS?)\b[\s,&A-Z]{0,20}?\b(SCHEDULES?|TYPES?|LEGENDS?|ELEVATIONS?)\b/,
};
const PLAN = /\bPLANS?\b/;

/** The families a sheet's title says it defines ("DOOR AND WINDOW SCHEDULES": doors and windows). A curtain wall is glazing. */
export function definitionFamilies(title: string): TagFamily[] {
  const t = clean(title).replace(/CURTAIN ?WALL/g, "CURTAINWALL");
  return TAG_FAMILIES.filter(f => FAMILY_TITLES[f].test(f === "window" ? t.replace(/CURTAINWALL/g, "CURTAIN WALL") : t));
}
/** A sheet given over to legends or schedules: what is printed on it defines codes, it doesn't use them. A plan with a schedule on it is still a plan. */
export const isDefinitionSheet = (title: string) => definitionFamilies(title).length > 0 && !PLAN.test(clean(title));

/** National CAD Standard sheet types, by the digit after the discipline letters (A-101 a plan, A-201 an elevation), for a sheet whose title wasn't read. */
const NCS_TYPES: Record<string, SheetView> = { "1": "plan", "2": "elevation", "3": "section", "4": "enlarged plan", "5": "detail", "6": "schedule" };

/** What a sheet shows, from its title and discipline: only floor plans count doors and windows (an enlarged plan repeats them). */
export function sheetView(row: TagSheet): SheetView {
  const t = clean(row.title);
  if (/\bDEMO(LITION)?\b/.test(t) || /demolition/i.test(row.discipline)) return "demolition";
  const plan = PLAN.test(t);
  if (plan && /\bREFLECTED\b|\bCEILING\b|\bRCP\b/.test(t)) return "ceiling plan";
  if (plan && /\bENLARGED\b|\bPARTIAL\b|\bBLOW-?UP\b|\bTOILETS?\b|\bRESTROOMS?\b|\bSTAIRS?\b|\bELEVATORS?\b|\bKITCHEN\b/.test(t)) return "enlarged plan";
  if (plan && !/\bSITE\b|\bROOF\b|\bFRAMING\b|\bFOUNDATION\b|\bFURNITURE\b|\bFINISH(ES)?\b|\bSIGNAGE\b|\bKEY\b/.test(t)) return "plan";
  if (isDefinitionSheet(t) || /\bSCHEDULES?\b|\bLEGENDS?\b/.test(t)) return "schedule";
  if (/\bELEVATIONS?\b/.test(t)) return "elevation";
  if (/\bSECTIONS?\b/.test(t)) return "section";
  if (/\bDETAILS?\b/.test(t)) return "detail";
  if (!t.trim()) { const digit = /^[A-Z]{1,3}[-.\s]?(\d)/.exec(clean(row.sheet).trim())?.[1]; if (digit && NCS_TYPES[digit]) return NCS_TYPES[digit]; }
  return "other";
}
const architectural = (discipline: string) => /^architectural/i.test(discipline);

// ── Printed lines and runs of words ──

type Part = { box: TextBox; text: string; start: number; end: number };
type Run = { text: string; parts: Part[]; area: Area };

const unionArea = (areas: Area[]): Area => {
  const x = Math.min(...areas.map(a => a[0])), y = Math.min(...areas.map(a => a[1]));
  return [x, y, Math.max(...areas.map(a => a[0] + a[2])) - x, Math.max(...areas.map(a => a[1] + a[3])) - y];
};
const boxArea = (b: TextBox): Area => [b.x, b.y, b.w, b.h];
const middle = (a: Area) => [a[0] + a[2] / 2, a[1] + a[3] / 2] as const;
const inside = (a: Area, [x, y]: readonly [number, number]) => x >= a[0] && x <= a[0] + a[2] && y >= a[1] && y <= a[1] + a[3];
const grow = (a: Area, by: number): Area => [a[0] - by, a[1] - by, a[2] + 2 * by, a[3] + 2 * by];

/** Printed lines top to bottom (boxes whose middles are within half a line of the line's first), each left to right. */
function linesOf(boxes: readonly TextBox[]): TextBox[][] {
  const out: TextBox[][] = [];
  for (const box of [...boxes].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2) || a.x - b.x)) {
    const line = out.at(-1);
    if (line && Math.abs(line[0].y + line[0].h / 2 - (box.y + box.h / 2)) < Math.max(line[0].h, box.h) / 2) line.push(box); else out.push([box]);
  }
  return out.map(line => line.sort((a, b) => a.x - b.x));
}

/**
 * A line's runs of words: boxes a character or so apart, joined (a space where there is a gap), so a code a PDF split into
 * pieces is found whole. Gaps are measured in the boxes' own character widths, so no page size is needed. Text printed
 * twice over itself (a bold effect) stays apart, and the second copy is counted once later.
 */
function runsOf(line: TextBox[]): Run[] {
  const runs: Run[] = [];
  for (const box of line) {
    const text = clean(box.str).trim();
    if (!text) continue;
    const run = runs.at(-1), last = run?.parts.at(-1);
    const char = Math.max(box.w / text.length, last ? last.box.w / last.text.length : 0);
    const gap = last ? box.x - (last.box.x + last.box.w) : Infinity;
    if (run && last && gap <= 1.2 * char && gap >= -0.3 * char) {
      if (gap > 0.3 * char) run.text += " ";
      run.parts.push({ box, text, start: run.text.length, end: run.text.length + text.length });
      run.text += text;
    } else runs.push({ text, parts: [{ box, text, start: 0, end: text.length }], area: boxArea(box) });
  }
  for (const run of runs) run.area = unionArea(run.parts.map(p => boxArea(p.box)));
  return runs;
}

/** The part of a box holding characters [start, end) of its text, by the share of its width. */
const slice = (p: Part, start: number, end: number): Area => [p.box.x + p.box.w * (start / p.text.length), p.box.y, p.box.w * ((end - start) / p.text.length), p.box.h];

/** Codes in a run: letters and digits, joined by a dot or hyphen ("101-A", "SA.3.10"), or by ". " before a digit ("SA. 3. 10"). */
const TOKEN = /[A-Z0-9]+(?:[.-](?:[A-Z0-9]| \d)[A-Z0-9]*)*/g;
/** Marks around a code that don't change it: "(A1)", "#101", "A1.". */
const WRAP = /^[\s(\[{<"'#*]+|[\s)\]}>"'.,:;*]+$/g;
const bare = (s: string) => s.replace(WRAP, "");

// ── Definitions: the legends and schedules ──

/** Headings over a family's legend or schedule, wherever it is printed (a partition legend is often on the floor plan). "WALL TYPE A1" is a caption, not a heading. */
const FAMILY_HEADINGS: Record<TagFamily, RegExp> = {
  wall: /^(?:(?:INTERIOR|EXTERIOR|TYPICAL) )?(?:WALL|PARTITION) (?:TYPES|TYPE (?:LEGEND|SCHEDULE|KEY)|SCHEDULE|LEGEND|TAGS|ASSEMBLIES)\b/,
  door: /^DOOR(?: (?:AND|&) FRAME)? (?:SCHEDULE|TYPES|LEGEND)\b/,
  window: /^(?:WINDOW|GLAZING|STOREFRONT|CURTAIN ?WALL) (?:SCHEDULE|TYPES|LEGEND)\b/,
};
/** A schedule's code column: MARK, NO., NUMBER, TYPE, TAG; "DOOR NO.", "WINDOW TYPE". A frame or hardware column isn't a tag. */
const HEADER = /^(?:(DOOR|WINDOW|WALL|PARTITION|GLAZING|FRAME|HARDWARE) )?(MARK|NO\.?|NUMBER|NUM\.?|TYPE|TAG|ID|#)$/;
/** A type's caption: "TYPE A1", "PARTITION TYPE 3A", "WINDOW TYPE W1", "DOOR TYPE: B" (never "PARTITION TYPES"). */
const CAPTION = /^(?:(WALL|PARTITION|WINDOW|DOOR|STOREFRONT|GLAZING|CURTAIN ?WALL) )?TYPE(?: ?[:#-] ?| )([A-Z0-9][A-Z0-9.-]{0,11})$/;
const familyOfWord = (word: string | undefined): TagFamily | null =>
  !word ? null : /^(WALL|PARTITION)$/.test(word) ? "wall" : /^DOOR$/.test(word) ? "door" : /^(WINDOW|STOREFRONT|GLAZING|CURTAIN ?WALL)$/.test(word) ? "window" : null;
const wordy = (s: string) => s.split(" ").filter(Boolean).length >= 2 || s.replace(/[^A-Z]/g, "").length >= 6;
/** Left of this, 0 to 1 of the page's width: the title block's strip down the right edge is never read for codes. */
const TITLE_BLOCK = 0.9;
/**
 * A legend or schedule row that names no type (Whittier, 30 Nov): a fire rating keyed by a number ("1 = 1 HOUR") in a
 * partition legend, or a street address or phone number.
 */
const notAType = (family: TagFamily, what: string) => (family === "wall" && /^\d+\s*(HOURS?|HR\.?)\b/.test(clean(what).trim()))
  || /\b\d+\s+[A-Z .]+\b(STREET|ST|AVENUE|AVE|ROAD|RD|BOULEVARD|BLVD|SUITE|PHONE)\b/.test(clean(what)) || /\b(PHONE|FAX|TEL)\b/.test(clean(what))
  // A drafting symbol's key in a legend ("C L  CENTER LINE" on 2626's ID-001, 30 Nov), not a type.
  || /\bCENTER ?LINE\b|\bMATCH ?LINE\b|\bGRID ?LINE\b|\bPROPERTY ?LINE\b/.test(clean(what));
/** A word, not a code: three letters or more, mostly letters ("OFFICE", "CORR."). */
const wordLike = (s: string) => { const t = clean(s).trim(), letters = t.replace(/[^A-Z]/g, "").length; return letters >= 3 && letters >= 0.7 * t.replace(/[\s.]/g, "").length && !isTagCode(t); };

/**
 * The codes a sheet's legends and schedules define, with the part of the sheet each was read in: a schedule's MARK, NO. or
 * TYPE column under a family's heading (or on a sheet whose title names one family), a type's caption ("TYPE A1"), a
 * storefront or window caption (lib/glazing-detail-references), and a legend's rows (a code, then its description) under a
 * family's heading. Nothing is read where the family isn't stated: an unlabelled column of numbers could be anything.
 */
export function readDefinitions(boxes: readonly TextBox[], sheet: TagSheet): TagDefinition[] {
  // The title block down the sheet's right edge holds addresses and phone numbers, never a legend (Whittier, 30 Nov: the
  // consultants' street numbers were read as window types).
  const all = boxes.filter(b => b.str.trim() && b.h > 0 && b.x + b.w / 2 < TITLE_BLOCK);
  const lines = linesOf(all).map(runsOf);
  const runs = lines.flat();
  const byTitle = definitionFamilies(sheet.title), dedicated = isDefinitionSheet(sheet.title);
  // Family headings, and the other tables' headings ("HARDWARE SETS", "ROOM FINISH SCHEDULE", "KEYNOTES-NEW WORK"): a column
  // under one of those isn't a tag's, whatever the sheet's title says. A family heading with a code just left of it is a row
  // of a drawing index ("A-012 PARTITION TYPES" on the cover sheet), not a legend's heading.
  const headings = lines.flatMap(line => line.flatMap((run, i): { run: Run; family: TagFamily | null }[] => {
    const text = run.text.replace(/:$/, "").trim();
    const listed = i > 0 && isTagCode(bare(line[i - 1].text)) && run.area[0] - (line[i - 1].area[0] + line[i - 1].area[2]) < 0.1;
    const family = TAG_FAMILIES.find(f => FAMILY_HEADINGS[f].test(text));
    if (family) return listed ? [] : [{ run, family }];
    return text.length <= 40 && /\b(SCHEDULES?|SETS?|TYPES|LEGENDS?|KEY|ABBREVIATIONS|NOTES|KEY ?NOTES)\b/.test(text) && !/\d{2}/.test(text) ? [{ run, family: null }] : [];
  }));
  /**
   * The family of the heading over a point (the nearest above, within `reach` of the page's height), else, with `byName`, the
   * one family the sheet's title names. A caption on a plan ("WALL TYPE A1" written at a wall) is a use, so it needs a heading.
   */
  const familyAt = (at: Area, reach: number, left: number, right: number, byName: boolean): TagFamily | null => {
    // Nearest first, across as well as down: a door and a window schedule side by side have their headings on one line.
    const off = (h: Area) => at[1] - h[1] + Math.max(0, h[0] - at[0], at[0] - (h[0] + h[2]));
    const over = headings.filter(({ run: { area: h } }) => h[1] < at[1] && at[1] - h[1] <= reach && at[0] >= h[0] - left && at[0] <= h[0] + h[2] + right)
      .sort((a, b) => off(a.run.area) - off(b.run.area))[0];
    return over ? over.family : byName && byTitle.length === 1 ? byTitle[0] : null;
  };
  const out: TagDefinition[] = [];
  const add = (family: TagFamily, code: string, how: TagDefinition["how"], what: string, area: Area, kind?: TagDefinition["kind"]) => {
    if (!isTagCode(code)) return;
    out.push({ family, code: clean(code).trim(), key: codeKey(code), ...(family === "door" ? { kind: kind ?? "type" } : {}), sheet: sheet.sheet, what: what.slice(0, 120), how, area: grow(area, 0.004).map(n => round(n)) as Area });
  };
  /** The other words on a box's row, to its right, up to a wide gap (another table beside it): what the schedule says about the code. */
  const rowOf = (box: TextBox) => {
    const right = all.filter(b => b !== box && b.x > box.x && Math.abs(b.y + b.h / 2 - (box.y + box.h / 2)) < Math.max(b.h, box.h) * 0.6).sort((a, b) => a.x - b.x);
    const out: TextBox[] = [];
    for (const b of right) { if (out.length >= 8 || b.x - ((out.at(-1) ?? box).x + (out.at(-1) ?? box).w) > 0.05) break; out.push(b); }
    return out;
  };

  // A schedule's code column, down to where the table ends (a gap of four rows, or another heading). A door schedule groups its
  // columns under DOOR and FRAME: a TYPE under FRAME is the frame's type, not a door's.
  for (const run of runs) {
    const header = HEADER.exec(run.text);
    if (!header || header[1] === "FRAME" || header[1] === "HARDWARE") continue;
    const [hx, hy, hw, hh] = run.area, hmid = hx + hw / 2;
    const group = runs.find(r => r !== run && r.area[1] < hy && hy - (r.area[1] + r.area[3]) < 1.5 * hh && r.area[0] <= hmid && r.area[0] + r.area[2] >= hmid)?.text ?? "";
    if (/^(FRAME|HARDWARE|GLASS|GLAZING|FIRE|LOUVER)\b/.test(group)) continue;
    const family = familyOfWord(header[1]) ?? familyOfWord(/^(DOOR|WINDOW|WALL|PARTITION)\b/.exec(group)?.[1]) ?? familyAt(run.area, 0.15, 0.45, 0.45, true);
    if (!family) continue;
    const kind = family === "door" ? (header[2] === "TYPE" ? "type" : "mark") : undefined;
    const below = all.filter(b => b.y > hy + hh * 0.5 && Math.abs(b.x + b.w / 2 - hmid) <= Math.max(hw, b.w) * 0.75).sort((a, b) => a.y - b.y);
    let bottom = hy + hh;
    const cells: TextBox[] = [];
    for (const cell of below) {
      if (cell.y - bottom > 4 * Math.max(cell.h, hh)) break;
      const text = clean(cell.str).trim();
      if (HEADER.test(text) || TAG_FAMILIES.some(f => FAMILY_HEADINGS[f].test(text))) break;
      bottom = Math.max(bottom, cell.y + cell.h);
      if (isTagCode(text)) cells.push(cell);
    }
    if (!cells.length) continue;
    const table = unionArea([run.area, ...cells.flatMap(c => [boxArea(c), ...rowOf(c).map(boxArea)])]);
    for (const cell of cells) {
      const what = rowOf(cell).map(b => b.str.trim()).join(" ");
      if (!notAType(family, what)) add(family, cell.str, "schedule", what, table, kind);
    }
  }

  // Captions: "TYPE A1" over a type's drawing, the words under it describing it. "TYPE X" and "TYPE C" in a wall legend are
  // gypsum board, not wall types.
  for (const [i, line] of lines.entries()) for (const run of line) {
    const caption = CAPTION.exec(run.text.replace(/:$/, "").trim());
    if (!caption) continue;
    const family = (dedicated ? familyOfWord(caption[1]) : null) ?? familyAt(run.area, 0.6, 0.1, 0.4, dedicated) ?? (dedicated && byTitle.length === 1 ? byTitle[0] : null);
    if (!family || (family === "wall" && /^[XC]$/.test(caption[2]))) continue;
    const under = lines[i + 1]?.find(r => r.area[1] - (run.area[1] + run.area[3]) < 2 * run.area[3] && r.area[0] < run.area[0] + run.area[2] && r.area[0] + r.area[2] > run.area[0]);
    add(family, caption[2], "caption", under?.text ?? "", run.area, "type");
  }
  for (const glazing of printedGlazingReferences(all)) {
    const box = all.find(b => b.str.trim() === glazing.quote);
    if (box && (dedicated || familyAt(boxArea(box), 0.6, 0.1, 0.4, false) === "window")) add("window", glazing.tag, "caption", glazing.quote, boxArea(box), "type");
  }

  // A legend's rows under a family's heading: a code at the left (often in its tag symbol), its description to its right.
  for (const { run: heading, family } of headings) {
    if (!family) continue;
    const [hx, hy, , hh] = heading.area, stop = headings.filter(o => o.run !== heading && o.run.area[1] > hy && Math.abs(o.run.area[0] - hx) < 0.1).map(o => o.run.area[1]);
    const end = Math.min(hy + 0.5, ...stop);
    const rows: Area[] = [heading.area];
    for (const line of lines) {
      const at = line.findIndex(r => r.area[0] >= hx - 0.05 && r.area[0] <= hx + 0.12), first = line[at];
      if (!first || first.area[1] <= hy + hh * 0.5 || first.area[1] >= end) continue;
      const token = /^[A-Z0-9]+(?:[.-][A-Z0-9]+)*/.exec(first.text)?.[0] ?? "";
      const rest = first.text.slice(token.length);
      // Not a row: "1." or "1)" starts a numbered note, "S = STEEL STUD" keys a code's letters, "3-5/8"" is a size.
      if (!token || (rest && !/^\s/.test(rest)) || /^\s*[=:–-]/.test(rest)) continue;
      const after = line.slice(at + 1).filter(r => r.area[0] - (first.area[0] + first.area[2]) < 0.3);
      const description = rest.trim() ? rest.trim() : after.find(r => r.area[0] - (first.area[0] + first.area[2]) < 0.25)?.text ?? "";
      if (!wordy(description) || !isTagCode(token) || /^(NOTE|SEE)\b/.test(description) || /^[=:–-]/.test(description) || notAType(family, description)) continue;
      add(family, token, "legend", description, unionArea([first.area, ...after.map(r => r.area)]), family === "door" ? "type" : undefined);
      rows.push(first.area, ...after.map(r => r.area));
    }
    if (rows.length > 1) for (const d of out) if (d.how === "legend" && d.family === family && inside(grow(unionArea(rows), 0.01), middle(d.area!))) d.area = grow(unionArea(rows), 0.004).map(n => round(n)) as Area;
  }
  return out;
}

/** Wall types the 3D model's reading already found on the partition type sheet (lib/schematic-model partitionTypes), at no cost. */
export function modelDefinitions(types: { tag: string; description?: string; source?: { sheet?: string } }[] | undefined, partitionSheet = ""): TagDefinition[] {
  return (types ?? []).filter(t => isTagCode(t.tag)).map(t => ({ family: "wall" as const, code: clean(t.tag).trim(), key: codeKey(t.tag), sheet: t.source?.sheet || partitionSheet, what: (t.description ?? "").slice(0, 120), how: "model" as const }));
}

/**
 * The codes that aren't one of the set's own sheet numbers: a drawing index lists sheets with their titles, and "A-023
 * EXTERIOR ASSEMBLIES" read as a legend row is a sheet, not a wall type (Whittier's cover sheet, 30 Nov: 57 of them).
 */
export const notSheetNumbers = (all: TagDefinition[], sheets: Pick<TagSheet, "sheet">[]): TagDefinition[] => {
  const numbers = new Set(sheets.map(s => codeKey(s.sheet)));
  return all.filter(d => !numbers.has(d.key));
};

/** One definition per family and code: a schedule's over a caption's over a legend's over the model's. */
export function mergeDefinitions(all: TagDefinition[]): TagDefinition[] {
  const rank: Record<TagDefinition["how"], number> = { schedule: 0, caption: 1, legend: 2, model: 3 };
  const by = new Map<string, TagDefinition>();
  for (const d of all) {
    const k = `${d.family}:${d.key}`, was = by.get(k);
    if (!was || rank[d.how] < rank[was.how]) by.set(k, { ...d, what: d.what || was?.what || "" });
    else if (!was.what && d.what) by.set(k, { ...was, what: d.what });
  }
  return [...by.values()].sort((a, b) => TAG_FAMILIES.indexOf(a.family) - TAG_FAMILIES.indexOf(b.family) || a.key.localeCompare(b.key, undefined, { numeric: true }));
}

// ── The search ──

type PdfTextItem = { str?: string; transform?: number[]; width?: number; height?: number };
type PdfViewport = { width: number; height: number; convertToViewportPoint: (x: number, y: number) => number[] };

/**
 * Every piece of a page's text with its box, as lib/text-anchor pageTextBoxes, also for text printed at an angle. A CAD sheet
 * is often stored turned (the page rotated, its text turned back to read upright on screen); laid flat from its start point,
 * as pageTextBoxes does, such a box lands a word's length away from the text and its tag symbol. Here it is the text's four
 * corners on the page; upright text gets the same box as pageTextBoxes.
 */
export function tagTextBoxes(items: readonly PdfTextItem[], viewport: PdfViewport): TextBox[] {
  const boxes: TextBox[] = [];
  for (const item of items) {
    if (!item.str?.trim() || !item.transform) continue;
    const [a, b, c, d, e, f] = item.transform, along = Math.hypot(a, b) || 1, up = Math.hypot(c, d) || 1;
    const width = item.width ?? 0, height = item.height || up;
    const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([u, v]) => viewport.convertToViewportPoint(e + (a / along) * u + (c / up) * v, f + (b / along) * u + (d / up) * v));
    const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    boxes.push({ str: item.str, x: x / viewport.width, y: y / viewport.height, w: (Math.max(...xs) - x) / viewport.width, h: (Math.max(...ys) - y) / viewport.height });
  }
  return boxes;
}

/** Where a code is printed: its id (stable across searches of the same sheets), the code as printed, its place and print size, whether it stands alone (a tag) or sits in a sentence (a note mentioning it), and a word printed right above or below a bare number (a room's name). */
export type TagHit = { id: string; key: string; text: string; sheet: string; at: Area; pt: number; alone: boolean; beside?: string };

/** A word right above or below a code, in its column: a room tag prints the name over the number. */
function roomWord(boxes: readonly TextBox[], [x, y, w, h]: Area): string | undefined {
  for (const b of boxes) {
    if (b.x >= x + w || b.x + b.w <= x) continue;
    const above = b.y + b.h <= y + 0.3 * h && b.y + b.h >= y - 1.6 * h, below = b.y >= y + 0.7 * h && b.y <= y + 2.6 * h;
    if ((above || below) && wordLike(b.str)) return clean(b.str).trim().slice(0, 40);
  }
}

/** Every place a sheet prints one of the codes, as a whole token. `page`: the sheet's size, for print sizes in points. */
export function findTags(boxes: readonly TextBox[], sheet: string, keys: ReadonlySet<string>, page: PageSize): TagHit[] {
  if (!keys.size) return [];
  const all = boxes.filter(b => b.str.trim() && b.h > 0), hits: TagHit[] = [];
  for (const line of linesOf(all)) for (const run of runsOf(line)) for (const m of run.text.matchAll(TOKEN)) {
    const key = codeKey(m[0]);
    if (!keys.has(key)) continue;
    const start = m.index ?? 0, end = start + m[0].length;
    const parts = run.parts.filter(p => p.end > start && p.start < end);
    const at = unionArea(parts.map(p => slice(p, Math.max(start, p.start) - p.start, Math.min(end, p.end) - p.start))).map(n => round(n)) as Area;
    const alone = bare(run.text) === m[0] || (parts.length === 1 && bare(parts[0].text) === m[0]);
    const [cx, cy] = middle(at);
    const hit: TagHit = { id: `${key}@${sheetKey(sheet)}@${Math.round(cx * 1000)},${Math.round(cy * 1000)}`, key, text: m[0], sheet, at, pt: round(Math.max(...parts.map(p => p.box.h)) * page.height, 2), alone };
    if (alone && codeStrength(key) === "number") { const word = roomWord(all, at); if (word) hit.beside = word; }
    hits.push(hit);
  }
  return hits;
}

// ── The checks ──

/** A hit as measured on its sheet: the tag symbol around it (lib/tag-symbols), "none" when linework is near but none encloses it, absent when the sheet has no linework there to check. */
export type MeasuredHit = TagHit & { symbol?: SymbolKind | "none" };

/** What lib/tag-symbols symbolsAround needs for each hit: its text box in page points and its print size. */
export const symbolTargets = (hits: TagHit[], page: PageSize) => hits.map(h => ({ box: [h.at[0] * page.width, h.at[1] * page.height, h.at[2] * page.width, h.at[3] * page.height] as [number, number, number, number], size: h.pt }));

/**
 * The hits with the symbols read around them (symbolsAround, in the same order). An outline that also holds a word is a room
 * tag ("OFFICE" over "101" in one box) or a labelled callout, not a tag's symbol.
 */
export function measureHits(hits: TagHit[], reads: { kind: SymbolKind | null; box: [number, number, number, number] | null; vectors: boolean }[], boxes: readonly TextBox[], page: PageSize): MeasuredHit[] {
  return hits.map((hit, i) => {
    const read = reads[i];
    if (!read || !read.vectors) return hit;
    if (!read.kind || !read.box) return { ...hit, symbol: "none" };
    const [x, y, w, h] = [read.box[0] / page.width, read.box[1] / page.height, read.box[2] / page.width, read.box[3] / page.height], slack = 0.001;
    const word = boxes.find(b => b.x >= x - slack && b.x + b.w <= x + w + slack && b.y >= y - slack && b.y + b.h <= y + h + slack && wordLike(b.str));
    return word ? { ...hit, symbol: "none", beside: hit.beside ?? clean(word.str).trim().slice(0, 40) } : { ...hit, symbol: read.kind };
  });
}
/** A hit that passed the checks: its family, how likely it is the tag (0 to 1), and why in a few words. */
export type TagFound = Omit<MeasuredHit, "beside"> & { family: TagFamily; confidence: number; notes: string[] };
export type Dropped = { reason: string; count: number };

/** Hits this likely, or confirmed, are counted until someone looks. */
export const LIKELY = 0.5;
/** Hits less likely than this aren't listed. */
const LISTED = 0.3;
/** A print size this far from the family's usual one is another kind of text (a title, a note). */
const SIZE_RANGE = [0.7, 1.45] as const;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const symbolName = (kind: SymbolKind) => kind;

/**
 * The hits that are tags: not on the legend or schedule that defines them, the same tag in one spot once, each with its family
 * (the definition's; when two families define a code, the symbol decides) and how likely it is the tag, from whether it stands
 * alone, its symbol against the family's usual one (learned from the family's distinctive codes), its print size against the
 * family's usual size, and the sheet's discipline. A short code ("A", "3") counts only inside the family's symbol; a bare
 * number under a room's name is the room's number.
 */
export function verifyTags(args: { definitions: TagDefinition[]; areas: { sheet: string; area: Area }[]; sheets: TagSheet[]; hits: MeasuredHit[] }): { found: TagFound[]; dropped: Dropped[] } {
  const defs = new Map<string, TagDefinition[]>();
  for (const d of args.definitions) defs.set(d.key, [...(defs.get(d.key) ?? []), d]);
  const familiesOf = (key: string) => [...new Set((defs.get(key) ?? []).map(d => d.family))];
  const sheets = new Map(args.sheets.map(s => [sheetKey(s.sheet), s]));
  const areas = new Map<string, Area[]>();
  for (const { sheet, area } of args.areas) areas.set(sheetKey(sheet), [...(areas.get(sheetKey(sheet)) ?? []), area]);
  const drops = new Map<string, number>();
  const drop = (reason: string) => { drops.set(reason, (drops.get(reason) ?? 0) + 1); };

  // Definitions, not uses.
  const uses = args.hits.filter(h => {
    const families = familiesOf(h.key), k = sheetKey(h.sheet), row = sheets.get(k);
    if (!families.length) return false;
    if (row && isDefinitionSheet(row.title) && families.some(f => definitionFamilies(row.title).includes(f))) { drop("On the legend or schedule that defines it"); return false; }
    if ((areas.get(k) ?? []).some(a => inside(a, middle(h.at)))) { drop("In a legend or schedule printed on the sheet"); return false; }
    return true;
  });
  // The same tag printed twice in one spot (a bold effect, two copies of a view stacked): the better reading is kept.
  const better = (h: MeasuredHit) => (h.symbol && h.symbol !== "none" ? 0 : 2) + (h.alone ? 0 : 1);
  const kept: MeasuredHit[] = [];
  for (const h of [...uses].sort((a, b) => better(a) - better(b))) {
    const [x, y] = middle(h.at);
    const twin = kept.find(o => { const [ox, oy] = middle(o.at); return o.key === h.key && sheetKey(o.sheet) === sheetKey(h.sheet) && Math.abs(ox - x) <= 0.6 * Math.max(o.at[2], h.at[2]) && Math.abs(oy - y) <= 0.6 * Math.max(o.at[3], h.at[3]); });
    if (twin) drop("Printed twice in the same spot (counted once)"); else kept.push(h);
  }
  // Each family's usual symbol, from its codes that aren't short standing alone in one.
  const usual = new Map<TagFamily, SymbolKind>();
  for (const family of TAG_FAMILIES) {
    const kinds = kept.filter(h => h.alone && h.symbol && h.symbol !== "none" && codeStrength(h.key) !== "short" && familiesOf(h.key).join() === family).map(h => h.symbol as SymbolKind);
    const counts = [...new Set(kinds)].map(kind => ({ kind, n: kinds.filter(k => k === kind).length })).sort((a, b) => b.n - a.n);
    if (counts[0] && counts[0].n >= 3 && counts[0].n >= 0.6 * kinds.length) usual.set(family, counts[0].kind);
  }
  const placed = kept.map(h => {
    const families = familiesOf(h.key);
    const byShape = families.length > 1 && h.symbol && h.symbol !== "none" ? families.filter(f => usual.get(f) === h.symbol) : [];
    return { h, family: byShape.length === 1 ? byShape[0] : families[0], families, byShape: byShape.length === 1 };
  });
  // Each family's usual print size, from its tags standing alone.
  const sizes = new Map<TagFamily, number>();
  for (const family of TAG_FAMILIES) {
    const pts = placed.filter(p => p.family === family && p.h.alone && p.h.symbol !== "none").map(p => p.h.pt);
    if (pts.length >= 3) sizes.set(family, median(pts));
  }

  const found: TagFound[] = [];
  for (const { h, family, families, byShape } of placed) {
    const one = FAMILY_NAMES[family].one, strength = codeStrength(h.key), row = sheets.get(sheetKey(h.sheet));
    const symbol = h.symbol && h.symbol !== "none" ? h.symbol : null, own = usual.get(family);
    const other = symbol ? TAG_FAMILIES.find(f => f !== family && usual.get(f) === symbol && own !== symbol) : undefined;
    if (strength === "short" && (!symbol || (own && own !== symbol))) { drop("A short code outside its tag symbol"); continue; }
    // A number printed with a room's name is the room's, boxed or not, unless it sits in the family's own symbol.
    if (strength === "number" && h.beside && (!symbol || symbol !== own)) { drop("A room number, printed with the room's name"); continue; }
    let c = 0.55;
    const notes: string[] = [];
    if (!h.alone) { c -= 0.25; notes.push("In a note, not a tag"); }
    if (symbol) {
      c += 0.25;
      if (other) { c -= 0.35; notes.push(`Drawn in a ${symbolName(symbol)} like the ${FAMILY_NAMES[other].one} tags`); }
      else if (own && own !== symbol) { c -= 0.1; notes.push(`Drawn in a ${symbolName(symbol)}; the other ${one} tags are in a ${symbolName(own)}`); }
      else if (own) c += 0.1;
      if (strength === "short" && !own) { c -= 0.2; notes.push("A short code: check it"); }
    } else if (h.symbol === "none") {
      if (own && h.alone) { c -= 0.15; notes.push("Not inside a tag symbol"); }
      if (strength === "number" && h.alone) { c -= 0.15; notes.push("A number outside a tag symbol"); }
    } else notes.push("No linework here to check its symbol");
    const usualPt = sizes.get(family);
    if (usualPt && h.alone && (h.pt < usualPt * SIZE_RANGE[0] || h.pt > usualPt * SIZE_RANGE[1])) { c -= 0.25; notes.push(`Printed ${h.pt > usualPt ? "larger" : "smaller"} than the other ${one} tags`); }
    if (strength === "number" && h.beside) { c -= 0.2; notes.push(`Printed with the room name ${h.beside}`); }
    if (row && !architectural(row.discipline)) { c -= 0.3; notes.push(`On a ${row.discipline.toLowerCase() || "non-architectural"} sheet`); }
    if (families.length > 1) {
      const rest = families.filter(f => f !== family).map(f => FAMILY_NAMES[f].one).join(" and ");
      if (byShape) notes.push(`Also a ${rest} code: its symbol says ${one}`); else { c -= 0.15; notes.push(`Also a ${rest} code`); }
    }
    c = round(Math.max(0, Math.min(1, c)), 2);
    if (c < LISTED) { drop("Too unlikely to list (a note, an odd size, another discipline)"); continue; }
    const { beside: _beside, ...hit } = h;
    found.push({ ...hit, family, confidence: c, notes });
  }
  return { found, dropped: [...drops].map(([reason, count]) => ({ reason, count })) };
}

// ── The result, the review and the counts ──

/** Bumped when the search changes, so an older result is shown as such. */
export const TAG_SEARCH_VERSION = 1;
export type TagReview = { status: "confirmed" | "rejected"; by: string; at: string };
/**
 * One search of a project's sheets. `key`: a short name for the sheets searched (lib/tag-search-client tagSearchKey), so a
 * search of other sheets shows as out of date. `total`: the sheets in the set; `searched`: those whose words held a code;
 * `scanned`: those without words to search. `sheets`: the sheets with codes found or defined, with what each shows.
 */
export type TagSearchResult = {
  version: number; at: string; key: string; total: number; searched: number; scanned: number; failed: string[];
  sheets: (TagSheet & { view: SheetView })[]; definitions: TagDefinition[]; found: TagFound[]; dropped: Dropped[];
};
/** The project's "tag-search" draft: the last search and the team's review of what it found, by hit id. */
export type TagSearchState = { result: TagSearchResult | null; reviews: Record<string, TagReview> };
export const TAG_SEARCH_KEY = "tag-search";
export const EMPTY_TAG_SEARCH: TagSearchState = { result: null, reviews: {} };

/** A new search, keeping the review of every hit found again (ids are the code, sheet and spot). */
export function withResult(state: TagSearchState, result: TagSearchResult): TagSearchState {
  const ids = new Set(result.found.map(h => h.id));
  return { result, reviews: Object.fromEntries(Object.entries(state.reviews).filter(([id]) => ids.has(id))) };
}

/** Confirms or rejects hits, or (null) puts them back to be checked. */
export function reviewTags(state: TagSearchState, ids: string[], status: TagReview["status"] | null, by: string, at = new Date().toISOString()): TagSearchState {
  const reviews = { ...state.reviews };
  for (const id of ids) if (status) reviews[id] = { status, by, at }; else delete reviews[id];
  return { ...state, reviews };
}

/** Whether a hit counts: confirmed, or likely and not rejected. */
export const counts = (hit: Pick<TagFound, "confidence">, review?: TagReview) => review ? review.status === "confirmed" : hit.confidence >= LIKELY;

export type TagSheetHits = TagSheet & { view: SheetView; counted: boolean; hits: TagFound[]; found: number; confirmed: number; rejected: number };
/**
 * One code's row in the review: where it is, and the count. Doors are counted on floor plans; windows on floor plans, or on
 * elevations when no plan tags them; a wall type is a list of the sheets it is used on, no count. `found`: hits that count
 * (confirmed, or likely and not rejected) on the counted sheets; for a wall type, the sheets. `open`: hits nobody has
 * reviewed yet.
 */
export type TagRow = { family: TagFamily; key: string; code: string; kind?: TagDefinition["kind"]; what: string; definedOn: string; sheets: TagSheetHits[]; found: number; confirmed: number; basis: "plans" | "elevations" | "sheets"; open: number; best: number };

export function tagRows(state: TagSearchState): TagRow[] {
  const result = state.result;
  if (!result) return [];
  const order = new Map(result.sheets.map((s, i) => [sheetKey(s.sheet), i]));
  const info = new Map(result.sheets.map(s => [sheetKey(s.sheet), s]));
  return result.definitions.map(def => {
    const hits = result.found.filter(h => h.key === def.key && h.family === def.family);
    const bySheet = new Map<string, TagFound[]>();
    for (const h of hits) bySheet.set(sheetKey(h.sheet), [...(bySheet.get(sheetKey(h.sheet)) ?? []), h]);
    const sheets = [...bySheet].sort((a, b) => (order.get(a[0]) ?? 0) - (order.get(b[0]) ?? 0)).map(([k, list]): TagSheetHits => {
      const s = info.get(k) ?? { sheet: list[0].sheet, title: "", discipline: "", view: "other" as const };
      const review = (h: TagFound) => state.reviews[h.id];
      return { ...s, counted: false, hits: list, found: list.filter(h => counts(h, review(h))).length, confirmed: list.filter(h => review(h)?.status === "confirmed").length, rejected: list.filter(h => review(h)?.status === "rejected").length };
    });
    const onArchitectural = (view: SheetView) => sheets.filter(s => s.view === view && architectural(s.discipline));
    const basis = def.family === "wall" ? "sheets" : def.family === "window" && !onArchitectural("plan").some(s => s.found) && onArchitectural("elevation").some(s => s.found) ? "elevations" : "plans";
    const counted = basis === "sheets" ? sheets : onArchitectural(basis === "plans" ? "plan" : "elevation");
    for (const s of counted) s.counted = true;
    return {
      family: def.family, key: def.key, code: def.code, ...(def.kind ? { kind: def.kind } : {}), what: def.what, definedOn: def.sheet, sheets, basis,
      found: basis === "sheets" ? counted.filter(s => s.found).length : counted.reduce((n, s) => n + s.found, 0),
      confirmed: basis === "sheets" ? counted.filter(s => s.confirmed).length : counted.reduce((n, s) => n + s.confirmed, 0),
      open: hits.filter(h => !state.reviews[h.id]).length, best: hits.reduce((m, h) => Math.max(m, h.confidence), 0),
    };
  });
}

/** A family's totals: its codes, the codes found anywhere, and (doors and windows) the count, by door marks when the schedule has them. */
export function familyTotals(rows: TagRow[], family: TagFamily): { codes: number; onSheets: number; found: number; confirmed: number; open: number } {
  const own = rows.filter(r => r.family === family);
  const marks = own.filter(r => r.kind === "mark"), counted = family === "door" && marks.some(r => r.found || r.confirmed) ? marks : own;
  return {
    codes: own.length, onSheets: own.filter(r => r.sheets.length).length,
    found: family === "wall" ? own.filter(r => r.found).length : counted.reduce((n, r) => n + r.found, 0),
    confirmed: family === "wall" ? own.filter(r => r.confirmed).length : counted.reduce((n, r) => n + r.confirmed, 0),
    open: own.reduce((n, r) => n + r.open, 0),
  };
}

/** A count offered as a takeoff line's quantity: confirmed tags only, in EA. */
export type TagQuantity = { key: string; value: number; unit: "EA"; label: string; basis: string };

const sheetList = (sheets: TagSheetHits[]) => { const names = sheets.filter(s => s.counted && s.confirmed).map(s => s.sheet); return names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.join(", "); };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/**
 * The confirmed counts a takeoff line can take as its quantity: each door or window code the line names ("door type D1",
 * "W-2"), else, for a line about doors or windows in general, the family's confirmed total (door marks when the schedule has
 * them, so a door is never counted by its mark and its type).
 */
export function tagQuantities(text: string, rows: TagRow[], at = new Date().toISOString()): TagQuantity[] {
  const counted = rows.filter(r => r.family !== "wall" && r.confirmed > 0);
  if (!counted.length) return [];
  const words = clean(text), named = new Set([...words.matchAll(TOKEN)].map(m => codeKey(m[0])));
  const offer = (key: string, value: number, label: string, what: string, sheets: string): TagQuantity => ({ key, value, unit: "EA", label, basis: `Tags on sheets: ${what} confirmed on ${sheets} (${day(at)}).`.slice(0, 300) });
  // A line naming a door or window code takes that code's count, or none yet: never the family's total.
  const codes = rows.filter(r => r.family !== "wall" && named.has(r.key) && codeStrength(r.key) !== "short");
  if (codes.length) return codes.filter(r => r.confirmed > 0).map(r => offer(r.key, r.confirmed, `${r.confirmed} EA · ${r.code}`, `${FAMILY_NAMES[r.family].one} ${r.kind === "mark" ? "mark" : "type"} ${r.code}, ${r.confirmed}`, sheetList(r.sheets) || "the plans"));
  const out: TagQuantity[] = [];
  for (const family of ["door", "window"] as const) {
    if (!(family === "door" ? /\bDOORS?\b/ : /\bWINDOWS?\b|\bSTOREFRONTS?\b/).test(words)) continue;
    const own = counted.filter(r => r.family === family), marks = own.filter(r => r.kind === "mark"), use = marks.length ? marks : own;
    const total = use.reduce((n, r) => n + r.confirmed, 0);
    if (!total) continue;
    const sheets = [...new Set(use.flatMap(r => r.sheets.filter(s => s.counted && s.confirmed).map(s => s.sheet)))];
    const by = marks.length ? (use.length === 1 ? "door mark" : "door marks") : use.length === 1 ? "type" : "types";
    out.push(offer(family, total, `${total} EA · all ${FAMILY_NAMES[family].many.toLowerCase()}`, `${total} ${family}${total === 1 ? "" : "s"} (${use.length} ${by})`, sheets.length > 4 ? `${sheets.slice(0, 4).join(", ")} and ${sheets.length - 4} more` : sheets.join(", ")));
  }
  return out;
}

/** The family a trade's takeoff opens on: doors for doors, frames and hardware, windows for glazing, wall types for framing and drywall. */
export function familyForTrade(code: string, name: string): TagFamily | null {
  const c = code.replace(/\D/g, "");
  if (/^08(1|3|7)/.test(c) || /\bdoors?\b|hardware|frames?/i.test(name)) return "door";
  if (/^08(4|5|6|8)/.test(c) || /window|glazing|glass|storefront|curtain/i.test(name)) return "window";
  if (/^092|^0540/.test(c) || /drywall|framing|partition|gypsum|metal stud/i.test(name)) return "wall";
  return null;
}

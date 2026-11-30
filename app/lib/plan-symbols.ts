// Symbols on the drawings, understood from their legends and found on the floor plans for the 3D model (Danial, 27 Nov:
// "any way we can make our AI understand what each symbol means?", then "have our AI show these symbols on the 3D model
// too, add a check box for this as well", and "do it the way it's already doing"). Found the way doors and walls are
// (lib/door-detection, wall-detection): from the PDF's own vector lines and printed words, so no AI and no cost.
//
// A legend is a SYMBOLS or LEGEND heading over rows of a drawn symbol with its name printed to its right (a Revit legend's
// title can sit under it instead). Each row becomes a symbol type: its name as printed, what it is and the trade that
// installs it (a table of the usual ones; a name the table doesn't know keeps its printed name and no trade), and how to
// recognise it: its drawn shape, its strokes and paper size, and any letters printed inside it. A copy on a plan is the same
// strokes, turned a quarter turn or mirrored, with the same letters inside. Symbols print at one paper size whatever the
// plan's scale, so a copy is looked for at the legend's size: a little either way for a drawing with detail, very little for
// a plain shape (a bare square is too common to guess at), any size the letters' print height gives for one with letters.
// Door, wall, window and room tags are the tag reader's (lib/tag-placement); grid bubbles, section marks, line types and
// hatches aren't installed, so their rows are left out. Pure: page points in, feet in the level's frame out, as levelDoors.

import type { Curve, Point, Segment } from "./plan-vectors";
import { STANDARD_TRADES } from "./procurement";
import { planArea, type PlanSource } from "./schematic-model";
import type { TextBox } from "./text-anchor";

export type SymbolShape = "circle" | "square" | "rectangle" | "diamond" | "hexagon" | "triangle" | "mark";
/** Where the 3D model shows a symbol: on the floor, on a wall at hand height, or high (exit signs, detectors). */
export type SymbolMount = "floor" | "wall" | "high";
/**
 * A symbol type as the model keeps it (the drawing it was found by stays out: the model is saved for everyone). `trade` and
 * `furnishedBy` are lib/procurement STANDARD_TRADES ids; `trade` is "" when the legend's name doesn't say.
 */
export type SymbolType = { key: string; name: string; what: string; trade: string; furnishedBy?: string; shape: SymbolShape; letters: string; source: PlanSource };
/** A legend entry with the drawing its copies are found by. */
export type LegendSymbol = SymbolType & {
  /** Its strokes, centred on its box and divided by the box's larger side, so they read the same at any paper size. */
  strokes: Stroke[];
  /** Its box on the legend sheet in points: its paper size, and where no copy is looked for on that sheet. */
  box: Box;
  /** Its letters' middle (same units as `strokes`) and print height in points, when it has letters. */
  lettersAt?: Point; letterHeight?: number;
  /** Only an outline: nothing inside it, no letters. */
  plain: boolean;
};
/** A copy of a symbol on a level's plan: its type's key and where it is, in feet in the level's frame (y down, as on the plan). */
export type SchematicSymbol = { type: string; at: Point; planArea?: number; outsidePlan?: boolean; excluded?: boolean };

type Stroke = [Point, Point];
type Box = [number, number, number, number];
type Drawing = { segments: Segment[]; curves: Curve[]; fills?: Point[][] };
type Frame = { widthFeet: number; heightFeet: number };
type Run = { text: string; x: number; y: number; r: number; b: number; h: number };

/** The usual symbols: what each is, the trade that installs it and who furnishes it when that's another trade. Most specific first. */
const KNOWN: { re: RegExp; what: string; trade: string; furnishedBy?: string; mount: SymbolMount }[] = [
  // Marcel's bid forms: Drywall installs the fire extinguisher cabinets and toilet accessories Specialties furnishes (lib/part-scope).
  { re: /\bFIRE\s*EXT\w*\.?\s.*\bCAB|\bF\.?E\.?C\.?(?![A-Z])/, what: "A fire extinguisher in a cabinet in or on the wall", trade: "drywall", furnishedBy: "specialties", mount: "wall" },
  { re: /\bFIRE\s*EXT\w*/, what: "A fire extinguisher on a wall bracket", trade: "specialties", mount: "wall" },
  { re: /\bACCESS\s*(PANEL|DOOR|HATCH)/, what: "An access door in a wall or ceiling, to reach what is behind it; furnished by the trade that needs the access", trade: "drywall", mount: "wall" },
  { re: /\bGRAB\s*BAR|\bTOILET\s*ACCESSOR|\bPAPER\s*TOWEL|\bSOAP\s*DISPENSER|\bHAND\s*DRYER|\bNAPKIN|\bMIRROR\b/, what: "A toilet accessory", trade: "drywall", furnishedBy: "specialties", mount: "wall" },
  { re: /\bDEFIBRILLATOR|\bA\.?E\.?D\.?(?![A-Z])/, what: "A defibrillator cabinet", trade: "specialties", mount: "wall" },
  { re: /\bKNOX\s*BOX|\bKEY\s*BOX/, what: "A key box for the fire department", trade: "specialties", mount: "wall" },
  { re: /\bFLOOR\s*SINK/, what: "A floor sink: a drain basin set in the floor", trade: "plumbing", mount: "floor" },
  { re: /\b(FLOOR|TRENCH|AREA)\s*DRAIN/, what: "A drain set in the floor", trade: "plumbing", mount: "floor" },
  { re: /\bROOF\s*DRAIN|\bOVERFLOW\s*DRAIN/, what: "A roof drain", trade: "plumbing", mount: "floor" },
  { re: /\bCLEAN\s*-?\s*OUT/, what: "A cleanout: an opening into the drain pipe", trade: "plumbing", mount: "floor" },
  { re: /\bHOSE\s*BIBB?|\bWALL\s*HYDRANT/, what: "A hose connection", trade: "plumbing", mount: "wall" },
  { re: /\bEYE\s*WASH|\bEMERGENCY\s*SHOWER/, what: "An emergency eyewash or shower", trade: "plumbing", mount: "wall" },
  { re: /\bDRINKING\s*FOUNTAIN|\bWATER\s*COOLER|\bBOTTLE\s*FILL/, what: "A drinking fountain", trade: "plumbing", mount: "wall" },
  { re: /\bLAVATORY|\bWATER\s*CLOSET|\bURINAL|\bSINK\b|\bSHOWER\b|\bWATER\s*HEATER|\bHOSE\s*VALVE/, what: "A plumbing fixture", trade: "plumbing", mount: "wall" },
  { re: /\bEXIT\s*(SIGN|LIGHT)|\bILLUMINATED\s*EXIT/, what: "A lit exit sign", trade: "electrical", mount: "high" },
  { re: /\bEMERGENCY\s*(LIGHT|FIXTURE|BATTERY)|\bEGRESS\s*LIGHT/, what: "An emergency light", trade: "electrical", mount: "high" },
  // A fire alarm is electronic safety (28 31 00), not the sprinklers of Fire protection (lib/bid-sheet-import).
  { re: /\bSMOKE\s*(DETECTOR|ALARM)/, what: "A smoke detector on the fire alarm", trade: "security", mount: "high" },
  { re: /\bHEAT\s*DETECTOR|\bCARBON\s*MONOXIDE|\bCO\s*DETECTOR|\bDUCT\s*DETECTOR/, what: "A fire alarm detector", trade: "security", mount: "high" },
  { re: /\bPULL\s*STATION/, what: "A fire alarm pull station", trade: "security", mount: "wall" },
  { re: /\bHORN|\bSTROBE/, what: "A fire alarm horn or strobe", trade: "security", mount: "high" },
  { re: /\bFIRE\s*ALARM/, what: "A fire alarm device", trade: "security", mount: "wall" },
  { re: /\bCARD\s*READER|\bACCESS\s*CONTROL|\bCAMERA|\bCCTV|\bINTRUSION|\bDOOR\s*CONTACT|\bPANIC\s*BUTTON/, what: "A security or access control device", trade: "security", mount: "wall" },
  { re: /\bSPRINKLER|\bFIRE\s*DEPARTMENT\s*CONNECTION|\bF\.?D\.?C\.?(?![A-Z])|\bSTANDPIPE|\bFIRE\s*HOSE/, what: "A fire sprinkler part", trade: "fire-protection", mount: "high" },
  { re: /\bTHERMOSTAT|\bTEMPERATURE\s*SENSOR|\bHUMIDISTAT|\bCO2\s*SENSOR/, what: "A thermostat or sensor for the heating and cooling", trade: "mechanical", mount: "wall" },
  { re: /\bDIFFUSER|\bGRILLE|\bREGISTER\b|\bEXHAUST\s*FAN|\bUNIT\s*HEATER|\bCABINET\s*HEATER/, what: "An air device or heater", trade: "mechanical", mount: "high" },
  { re: /\bDATA\b|\bTELEPHONE|\bVOICE\b|\bCOMMUNICATION|\bWIRELESS\s*ACCESS|\bCATV|\bCABLE\s*TV|\bSPEAKER|\bCLOCK\b|\bINTERCOM/, what: "A data, telephone or sound outlet", trade: "low-voltage", mount: "wall" },
  { re: /\bFLOOR\s*BOX|\bPOKE\s*-?\s*THRU/, what: "A floor box for power or data", trade: "electrical", mount: "floor" },
  { re: /\bRECEPTACLE|\bOUTLET|\bDUPLEX|\bQUADRUPLEX|\bGFCI|\bSWITCH|\bDIMMER|\bOCCUPANCY\s*SENSOR|\bPANEL\s*BOARD|\bPANELBOARD|\bDISCONNECT|\bJUNCTION\s*BOX/, what: "An electrical device", trade: "electrical", mount: "wall" },
  { re: /\bLIGHT(ING)?\b|\bLUMINAIRE|\bDOWNLIGHT/, what: "A light fixture", trade: "electrical", mount: "high" },
  { re: /\bDOWNSPOUT|\bGUTTER|\bSCUPPER/, what: "A downspout or scupper", trade: "thermal", mount: "wall" },
  { re: /\bBOLLARD/, what: "A bollard", trade: "steel", mount: "floor" },
  { re: /\bSIGN(AGE)?\b/, what: "A sign", trade: "signage", mount: "wall" },
];
/**
 * Rows that aren't installed things: tags (the tag reader's), references, grid and section marks, line types, hatches,
 * life-safety notes and title-block fields. Asked only of names the table doesn't know, so an "ACCESS DOOR" stays.
 */
const NOT_INSTALLED = /\b(TAGS?|MARKS?|MARKERS?|KEY\s*NOTES?|SECTIONS?|ELEVATIONS?|DETAILS?|CALLOUTS?|GRIDS?|NORTH|REVISIONS?|REVISED|MATCH\s*LINES?|DATUMS?|SPOT|REFERENCES?|CENTER\s*LINES?|BREAKS?|DIMENSIONS?|PROPERTY|CLOUDS?|VIEWS?|LEADERS?|WALLS?|PARTITIONS?|LINES?|HATCH\w*|MATERIALS?|NUMBERS?|TYPES?|DOORS?|WINDOWS?|ROOMS?|SHEETS?|DRAWINGS?|LEVELS?|TITLES?|PATH|TRAVEL|DISTANCE|BARRIERS?|RATED|RATINGS?|OCCUPAN\w*|LOAD|CAPACITY|BOUNDARY|LIMITS?|AREAS?|SCALE|ARROW|DRAWN|CHECKED|APPROVED|DATES?|ISSUED?|PROJECT|JOB|SEAL|STAMP|CONSULTANTS?|ARCHITECTS?|ENGINEERS?|OWNER|CLIENT|PHASE|COPYRIGHT)\b/;
const LEGEND = /\b(SYMBOLS?|LEGENDS?)\b/;
/**
 * Legends of other things: hatches, line types, finishes, wall, door and window types, and keynotes (a keynote's tag beside
 * "PROVIDE FIRE EXTINGUISHER CABINET" is a note's number, not the cabinet's symbol). "SEE LEGEND ON G-001" is a note.
 */
const OTHER_LEGEND = /\b(MATERIALS?|HATCH\w*|LINE\s*TYPES?|LINETYPES?|FINISH\w*|WALL\s*TYPES?|PARTITION\w*|DOORS?|WINDOWS?|KEY\s*NOTES?|KEYED|SHEET\s*NOTES?|SEE|REFER|PER)\b/;
/** A note, not a symbol's name: numbered, or telling someone to do something. */
const NOTE = /^\(?\d{1,3}[.)]\s|\b(SHALL|PROVIDE|INSTALL|REMOVE|RELOCATE|PATCH|REPAIR|CONTRACTOR|REFER)\b/;
/** A heading that starts another part of the sheet. */
const SECTION = /\b(NOTES?|ABBREVIATIONS?|SCHEDULES?|LEGENDS?|SYMBOLS?|GENERAL|INDEX|KEY\s*PLAN)\b/;

/** In points: the most a symbol spans, the farthest its name is printed to its right, and what one is at the least. */
const MAX_SYMBOL = 72, NAME_REACH = 180, MIN_SYMBOL = 2.5;

const dist = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const len = ([a, b]: Stroke) => dist(a, b);
const mid = (r: { y: number; b: number }) => (r.y + r.b) / 2;
const squeeze = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const upperShare = (t: string) => { const letters = t.replace(/[^A-Za-z]/g, ""); return letters ? letters.replace(/[^A-Z]/g, "").length / letters.length : 0; };
const bezier = (c: Curve, t: number): Point => [0, 1].map(k => (1 - t) ** 3 * c.from[k] + 3 * (1 - t) ** 2 * t * c.c1[k] + 3 * (1 - t) * t ** 2 * c.c2[k] + t ** 3 * c.to[k]) as Point;
const grow = ([x0, y0, x1, y1]: Box, by: number): Box => [x0 - by, y0 - by, x1 + by, y1 + by];
const inBox = ([x, y]: Point, [x0, y0, x1, y1]: Box) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
const unitOf = ([x0, y0, x1, y1]: Box) => Math.max(x1 - x0, y1 - y0);

function toSegment(p: Point, [a, b]: Stroke): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
const side = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
const strokeGap = (s: Stroke, t: Stroke) => side(s[0], s[1], t[0]) * side(s[0], s[1], t[1]) < 0 && side(t[0], t[1], s[0]) * side(t[0], t[1], s[1]) < 0 ? 0
  : Math.min(toSegment(s[0], t), toSegment(s[1], t), toSegment(t[0], s), toSegment(t[1], s));
function boxOf(strokes: Stroke[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const [x, y] of s) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}
/** Points along each stroke, `step` apart at most, ends included. */
function samples(strokes: Stroke[], step: number): Point[] {
  const out: Point[] = [];
  for (const [a, b] of strokes) {
    const n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let i = 0; i <= n; i++) out.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
  }
  return out;
}
/** The share of the points within `tol` of some stroke. */
const coverage = (points: Point[], strokes: Stroke[], tol: number) => points.length ? points.filter(p => strokes.some(s => toSegment(p, s) <= tol)).length / points.length : 0;

/** Every stroke on the sheet: lines, curves as 8 short lines (as door swings are read), and the sides of small solid shapes (arrowheads). */
export function strokesOf(drawing: Drawing): Stroke[] {
  const out: Stroke[] = [];
  for (const s of drawing.segments) if (s.a[0] !== s.b[0] || s.a[1] !== s.b[1]) out.push([s.a, s.b]);
  for (const c of drawing.curves) {
    const pts = Array.from({ length: 9 }, (_, i) => bezier(c, i / 8));
    for (let i = 0; i < 8; i++) out.push([pts[i], pts[i + 1]]);
  }
  for (const fill of drawing.fills ?? []) fill.forEach((p, i) => out.push([p, fill[(i + 1) % fill.length]]));
  return out;
}

/** Strokes by the grid cells their boxes cover, for finding the strokes near a place without reading them all. */
type Index = { cell: number; cells: Map<string, number[]>; strokes: Stroke[] };
function indexOf(strokes: Stroke[], cell: number): Index {
  const cells = new Map<string, number[]>();
  strokes.forEach(([a, b], i) => {
    for (let x = Math.floor(Math.min(a[0], b[0]) / cell); x <= Math.floor(Math.max(a[0], b[0]) / cell); x++) {
      for (let y = Math.floor(Math.min(a[1], b[1]) / cell); y <= Math.floor(Math.max(a[1], b[1]) / cell); y++) {
        const k = x + "," + y, list = cells.get(k);
        if (list) list.push(i); else cells.set(k, [i]);
      }
    }
  });
  return { cell, cells, strokes };
}
function strokesNear(index: Index, box: Box): Stroke[] {
  const seen = new Set<number>(), out: Stroke[] = [];
  for (let x = Math.floor(box[0] / index.cell); x <= Math.floor(box[2] / index.cell); x++) {
    for (let y = Math.floor(box[1] / index.cell); y <= Math.floor(box[3] / index.cell); y++) {
      for (const i of index.cells.get(x + "," + y) ?? []) {
        if (seen.has(i)) continue;
        seen.add(i);
        const s = index.strokes[i], [x0, y0, x1, y1] = boxOf([s]);
        if (x1 >= box[0] && x0 <= box[2] && y1 >= box[1] && y0 <= box[3]) out.push(s);
      }
    }
  }
  return out;
}

/**
 * Strokes that touch or nearly touch (within `tol`), gathered into groups. A crowded patch (hatching, text drawn as lines)
 * goes in as one group, which is too big to be a symbol.
 */
function clusters(strokes: Stroke[], tol: number): Stroke[][] {
  const parent = strokes.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const join = (i: number, j: number) => { const a = find(i), b = find(j); if (a !== b) parent[a] = b; };
  const index = indexOf(strokes, Math.max(4 * tol, 6));
  const boxes = strokes.map(s => grow(boxOf([s]), tol));
  for (const list of index.cells.values()) {
    if (list.length > 400) { for (const i of list) join(i, list[0]); continue; }
    for (let m = 0; m < list.length; m++) for (let n = m + 1; n < list.length; n++) {
      const i = list[m], j = list[n], p = boxes[i], q = boxes[j];
      if (p[2] < q[0] || q[2] < p[0] || p[3] < q[1] || q[3] < p[1] || find(i) === find(j)) continue;
      if (strokeGap(strokes[i], strokes[j]) <= tol) join(i, j);
    }
  }
  const groups = new Map<number, Stroke[]>();
  strokes.forEach((s, i) => { const root = find(i), group = groups.get(root); if (group) group.push(s); else groups.set(root, [s]); });
  return [...groups.values()];
}

/** The page's words joined into runs along their lines (a gap wider than `gap` text heights starts the next), in points. */
function textRuns(boxes: readonly TextBox[], page: { width: number; height: number }, gap: number): Run[] {
  const pieces = boxes.filter(b => b.str.trim() && b.h > 0 && b.w > 0)
    .map(b => ({ text: b.str.trim(), x: b.x * page.width, y: b.y * page.height, r: (b.x + b.w) * page.width, b: (b.y + b.h) * page.height, h: b.h * page.height }))
    .sort((p, q) => mid(p) - mid(q) || p.x - q.x);
  const lines: Run[][] = [];
  for (const p of pieces) {
    let line: Run[] | undefined;
    for (let i = lines.length - 1; i >= 0 && mid(p) - mid(lines[i][0]) < 2 * p.h; i--) {
      if (Math.abs(mid(lines[i][0]) - mid(p)) < Math.max(lines[i][0].h, p.h) / 2) { line = lines[i]; break; }
    }
    if (line) line.push(p); else lines.push([p]);
  }
  const runs: Run[] = [];
  for (const line of lines) {
    let run: Run | null = null;
    for (const p of line.sort((a, b) => a.x - b.x)) {
      if (run && p.x - run.r <= gap * Math.max(run.h, p.h)) {
        run.text += (p.x - run.r > 0.15 * p.h ? " " : "") + p.text;
        run.r = Math.max(run.r, p.r); run.y = Math.min(run.y, p.y); run.b = Math.max(run.b, p.b); run.h = Math.max(run.h, p.h);
      } else { if (run) runs.push(run); run = { ...p }; }
    }
    if (run) runs.push(run);
  }
  return runs;
}

const headingLike = (r: Run) => r.text.length <= 60 && r.text.split(/\s+/).length <= 7 && upperShare(r.text) >= 0.8;
const isLegendHeading = (r: Run) => headingLike(r) && LEGEND.test(r.text.toUpperCase()) && !OTHER_LEGEND.test(r.text.toUpperCase());

/** The runs of a legend's rows: under its heading (or over it, for a title printed below), until a wide gap or the next heading in its column. */
function legendRows(heading: Run, runs: Run[], below: boolean): Run[] {
  const left = heading.x - 4 * 72, right = heading.r + 8 * 72, maxGap = Math.max(4 * heading.h, 0.6 * 72);
  const rows: Run[] = [];
  let edge = below ? heading.b : heading.y;
  const sorted = runs.filter(r => r !== heading && r.x >= left && r.x <= right && (below ? r.y >= heading.b - 0.2 * heading.h : r.b <= heading.y + 0.2 * heading.h))
    .sort((p, q) => below ? p.y - q.y : q.b - p.b);
  for (const r of sorted) {
    if ((below ? r.y - edge : edge - r.b) > maxGap) break;
    if (headingLike(r) && SECTION.test(r.text.toUpperCase()) && r.r >= heading.x - 72 && r.x <= heading.r + 72) break;
    rows.push(r);
    edge = below ? Math.max(edge, r.b) : Math.min(edge, r.y);
  }
  return rows;
}

/** A row's lines: lines of one column (same left edge) close under each other are one block, a name printed on two lines. */
function textBlocks(rows: Run[]): Run[][] {
  const blocks: Run[][] = [];
  for (const r of [...rows].sort((p, q) => p.y - q.y || p.x - q.x)) {
    const block = blocks.find(b => { const last = b[b.length - 1]; return Math.abs(last.x - r.x) <= 0.6 * r.h && r.y - last.b <= 0.6 * r.h && r.y >= last.y && Math.abs(last.h - r.h) <= 0.3 * Math.max(last.h, r.h); });
    if (block) block.push(r); else blocks.push([r]);
  }
  return blocks;
}

const span = (lines: Run[]) => ({ x: Math.min(...lines.map(l => l.x)), y: Math.min(...lines.map(l => l.y)), r: Math.max(...lines.map(l => l.r)), b: Math.max(...lines.map(l => l.b)), h: Math.max(...lines.map(l => l.h)) });
/** Not a lone line or a straight dash: a symbol has at least three strokes or a bend. */
function drawn(strokes: Stroke[]): boolean {
  if (strokes.length >= 3) return true;
  const [a, b] = strokes[0];
  return strokes.some(s => s.some(p => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / (dist(a, b) || 1) > 0.5));
}

/** The outlines a symbol can have, in its own units (half width `hw`, half height `hh`), most telling first. */
function outlines(hw: number, hh: number): [SymbolShape, Stroke[]][] {
  const ring = (pts: Point[]): Stroke[] => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
  const round = Math.abs(hw - hh) <= 0.06;
  return [
    ...(round ? [["circle", ring(Array.from({ length: 32 }, (_, i) => [hw * Math.cos(i * Math.PI / 16), hh * Math.sin(i * Math.PI / 16)] as Point))]] as [SymbolShape, Stroke[]][] : []),
    [round ? "square" : "rectangle", ring([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]])],
    ["diamond", ring([[0, -hh], [hw, 0], [0, hh], [-hw, 0]])],
    ["hexagon", ring([[-hw / 2, -hh], [hw / 2, -hh], [hw, 0], [hw / 2, hh], [-hw / 2, hh], [-hw, 0]])],
    ["hexagon", ring([[0, -hh], [hw, -hh / 2], [hw, hh / 2], [0, hh], [-hw, hh / 2], [-hw, -hh / 2]])],
    ["triangle", ring([[-hw, hh], [hw, hh], [0, -hh]])], ["triangle", ring([[-hw, -hh], [hw, -hh], [0, hh]])],
    ["triangle", ring([[-hw, -hh], [-hw, hh], [hw, 0]])], ["triangle", ring([[hw, -hh], [hw, hh], [-hw, 0]])],
  ];
}

/** A drawing's outline, and whether that outline is all there is to it. `strokes` in symbol units. */
function shapeOf(strokes: Stroke[], hw: number, hh: number): { shape: SymbolShape; outline: boolean } {
  const own = samples(strokes, 1 / 24);
  for (const [shape, outline] of outlines(hw, hh)) {
    if (coverage(samples(outline, 1 / 24), strokes, 0.05) >= 0.9) return { shape, outline: coverage(own, outline, 0.05) >= 0.95 };
  }
  return { shape: "mark", outline: false };
}

/** What a legend row's name is: a known symbol (what it is, its trade), an annotation to leave out (null), or a name to keep as printed. */
function described(name: string): { what: string; trade: string; furnishedBy?: string } | null {
  const upper = name.toUpperCase();
  if (NOTE.test(upper) || upper.split(/\s+/).length > 10) return null;
  const known = KNOWN.find(k => k.re.test(upper));
  if (known) return { what: known.what, trade: known.trade, ...(known.furnishedBy ? { furnishedBy: known.furnishedBy } : {}) };
  return NOT_INSTALLED.test(upper) ? null : { what: "", trade: "" };
}

/** Where the 3D model puts a symbol of this type (from the table; a name it doesn't know goes on the wall). */
export function symbolMount(type: Pick<SymbolType, "name">): SymbolMount {
  return KNOWN.find(k => k.re.test(type.name.toUpperCase()))?.mount ?? "wall";
}

/**
 * The symbol types a sheet's legends define, from its text boxes (lib/text-anchor pageTextBoxes, 0-1 of the page) and vector
 * lines (lib/plan-vectors, in points), as described at the top. `page` in points. Empty when the sheet has no legend.
 */
export function legendSymbols(boxes: readonly TextBox[], drawing: Drawing, page: { width: number; height: number }, source: PlanSource): LegendSymbol[] {
  const runs = textRuns(boxes, page, 1), letterRuns = textRuns(boxes, page, 0.35);
  // The sheet's own title ("SYMBOLS AND ABBREVIATIONS") sits in the title block down the right edge, over fields, not symbols.
  const headings = runs.filter(r => isLegendHeading(r) && r.x < 0.88 * page.width);
  if (!headings.length) return [];
  const sheetStrokes = strokesOf(drawing).filter(s => len(s) <= MAX_SYMBOL && len(s) > 0);
  const index = indexOf(sheetStrokes, MAX_SYMBOL);
  const found: LegendSymbol[] = [];
  for (const heading of headings) {
    for (const below of [true, false]) {
      const rows = legendRows(heading, runs, below).filter(r => !isLegendHeading(r));
      if (!rows.length) continue;
      const entries = legendEntries(rows, heading, index, letterRuns, source);
      if (entries.length) { found.push(...entries); break; }
    }
  }
  return mergeLegends([], found);
}

/** A legend's entries: each symbol drawn left of a row's name (see legendSymbols). */
function legendEntries(rows: Run[], heading: Run, index: Index, letterRuns: Run[], source: PlanSource): LegendSymbol[] {
  const bodyH = [...rows.map(r => r.h)].sort((a, b) => a - b)[Math.floor(rows.length / 2)];
  const region: Box = [Math.min(heading.x, ...rows.map(r => r.x)) - NAME_REACH, Math.min(heading.y, ...rows.map(r => r.y)) - MAX_SYMBOL / 2,
    Math.max(heading.r, ...rows.map(r => r.r)), Math.max(heading.b, ...rows.map(r => r.b)) + MAX_SYMBOL / 2];
  const inRegion = strokesNear(index, region).filter(s => s.every(p => inBox(p, region)));
  const groups = clusters(inRegion, Math.max(1, 0.25 * bodyH)).map(strokes => ({ strokes, box: boxOf(strokes) }))
    .filter(g => { const w = g.box[2] - g.box[0], h = g.box[3] - g.box[1]; return Math.max(w, h) >= MIN_SYMBOL && w <= MAX_SYMBOL && h <= MAX_SYMBOL && drawn(g.strokes); });
  // A row's text inside a drawing is the symbol's letters, not a name.
  const blocks = textBlocks(rows.filter(r => !groups.some(g => inBox([(r.x + r.r) / 2, mid(r)], g.box))));
  const byBlock = new Map<number, typeof groups>();
  for (const g of groups) {
    const gy = (g.box[1] + g.box[3]) / 2;
    let best = -1, bestGap = Infinity;
    blocks.forEach((lines, i) => {
      const s = span(lines), gap = s.x - g.box[2];
      if (gap < 0.15 * s.h || gap > NAME_REACH || gy < s.y - 0.75 * s.h || gy > s.b + 0.75 * s.h || gap >= bestGap) return;
      best = i; bestGap = gap;
    });
    if (best >= 0) byBlock.set(best, [...(byBlock.get(best) ?? []), g]);
  }
  const entries: LegendSymbol[] = [], nameAt: number[] = [];
  // In reading order: blocks are made top to bottom.
  for (const [i, gs] of [...byBlock].sort((a, b) => a[0] - b[0])) {
    const lines = blocks[i], ys = gs.map(g => (g.box[1] + g.box[3]) / 2);
    // Drawings one above another beside a block of lines: each line is its own row with its own symbol.
    const parts = lines.length > 1 && Math.max(...ys) - Math.min(...ys) > 0.9 * span(lines).h
      ? gs.map(g => ({ gs: [g], name: [lines.reduce((p, q) => Math.abs(mid(q) - (g.box[1] + g.box[3]) / 2) < Math.abs(mid(p) - (g.box[1] + g.box[3]) / 2) ? q : p)] }))
      : [{ gs, name: lines }];
    for (const part of parts) {
      const box = boxOf(part.gs.flatMap(g => g.strokes)), unit = unitOf(box);
      const strokes = inRegion.filter(s => s.every(p => inBox(p, grow(box, 0.02 * unit))));
      const name = part.name.map(l => l.text).join(" ").replace(/\s+/g, " ").replace(/^[-–:.,;\s]+|[-–:.,;\s]+$/g, "");
      const words = name.replace(/[^A-Za-z ]/g, " ").split(/\s+/).filter(w => w.length >= 3);
      const about = words.length ? described(name) : null;
      if (!about) continue;
      const inside = letterRuns.filter(r => inBox([(r.x + r.r) / 2, mid(r)], grow(box, 0.1 * unit)) && squeeze(r.text));
      const letters = squeeze(inside.map(r => r.text).join(""));
      // Only a number inside: a door, room or keynote tag, the tag reader's.
      if (/^\d+$/.test(letters)) continue;
      const center: Point = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      const norm = strokes.map(([a, b]): Stroke => [[(a[0] - center[0]) / unit, (a[1] - center[1]) / unit], [(b[0] - center[0]) / unit, (b[1] - center[1]) / unit]]);
      const { shape, outline } = shapeOf(norm, (box[2] - box[0]) / unit / 2, (box[3] - box[1]) / unit / 2);
      const lettersBox = inside.length ? { x: Math.min(...inside.map(r => r.x)), r: Math.max(...inside.map(r => r.r)), y: Math.min(...inside.map(r => r.y)), b: Math.max(...inside.map(r => r.b)) } : null;
      entries.push({
        key: squeeze(name) + (letters ? ":" + letters : ""), name, ...about, shape, letters, source: { ...source, quote: name },
        strokes: norm, box, plain: outline && !letters,
        ...(lettersBox ? { lettersAt: [((lettersBox.x + lettersBox.r) / 2 - center[0]) / unit, ((lettersBox.y + lettersBox.b) / 2 - center[1]) / unit] as Point, letterHeight: Math.max(...inside.map(r => r.h)) } : {}),
      });
      nameAt.push(span(part.name).x);
    }
  }
  // A legend's names line up in columns: a drawing beside some other text (a note by a diagram) stands alone, and is left out
  // when most of the legend lines up.
  const aligned = entries.filter((_, i) => nameAt.filter(x => Math.abs(x - nameAt[i]) <= 0.6 * bodyH).length >= 2);
  return entries.length > 2 && aligned.length >= entries.length / 2 ? aligned : entries;
}

/** Legends read from more than one sheet: each type once, the first sheet's reading kept. */
export function mergeLegends(first: LegendSymbol[], more: LegendSymbol[]): LegendSymbol[] {
  const out = [...first];
  for (const symbol of more) if (!out.some(s => s.key === symbol.key)) out.push(symbol);
  return out;
}

/** The types as the model keeps them: the drawing they were found by left out. */
export const storedSymbolTypes = (legend: LegendSymbol[]): SymbolType[] =>
  legend.map(({ key, name, what, trade, furnishedBy, shape, letters, source }) => ({ key, name, what, trade, ...(furnishedBy ? { furnishedBy } : {}), shape, letters, source }));

/** The sheets whose titles name symbols, legends or abbreviations: general and architectural first, at most eight. */
export function symbolLegendSheets<T extends { sheet: string; title: string; discipline: string }>(register: T[]): T[] {
  const rank = (row: T) => ["General", "Code", "Architectural"].includes(row.discipline) ? 0 : 1;
  return register.filter(row => /\bSYMBOLS?\b|\bLEGENDS?\b|\bABBREVIATIONS?\b/i.test(row.title)).sort((a, b) => rank(a) - rank(b)).slice(0, 8);
}

/** The eight ways a symbol can be turned: four quarter turns, and the same mirrored. Odd ones swap its width and height. */
const TURNS: ((p: Point) => Point)[] = [p => p, ([x, y]) => [-y, x], ([x, y]) => [-x, -y], ([x, y]) => [y, -x], ([x, y]) => [-x, y], ([x, y]) => [-y, -x], ([x, y]) => [x, -y], ([x, y]) => [y, x]];
/** How far a copy may differ in size from its legend drawing: a plain shape, a drawing with detail, one sized by its letters. */
const PLAIN_SCALE = 0.1, DRAWN_SCALE = 0.25, LETTER_SCALE: [number, number] = [0.5, 2];

/**
 * Every copy of the legend's symbols on a sheet, in points: each type's key, the copy's middle, and how well it matched (0-1).
 * Looked for where the type's letters are printed, or among groups of strokes the size of a type without letters; a copy is
 * the type's strokes found there at a quarter turn, mirrored or not (nearly all of its strokes drawn, and nearly all the
 * short strokes there part of it). Not inside `keepOut` (the legend's own drawings on its sheet) and, with `area`, only there.
 */
export function findSymbols(legend: LegendSymbol[], drawing: Drawing, boxes: readonly TextBox[], page: { width: number; height: number }, keepOut: Box[] = [], area?: Box): { type: string; at: Point; score: number }[] {
  if (!legend.length) return [];
  const prepared = legend.map(symbol => {
    const unit = unitOf(symbol.box), w = (symbol.box[2] - symbol.box[0]) / unit, h = (symbol.box[3] - symbol.box[1]) / unit, points = samples(symbol.strokes, 1 / 24);
    return { symbol, unit, w, h, points: TURNS.map(turn => points.map(turn)), strokes: TURNS.map(turn => symbol.strokes.map(([a, b]): Stroke => [turn(a), turn(b)])) };
  });
  const biggest = Math.max(...prepared.map(p => p.unit * (p.symbol.letters ? LETTER_SCALE[1] : 1 + DRAWN_SCALE)));
  const reach = area && grow(area, biggest);
  const strokes = strokesOf(drawing).filter(s => len(s) <= 1.5 * biggest && (!reach || s.every(p => inBox(p, reach))));
  const index = indexOf(strokes, biggest);
  const check = (p: typeof prepared[number], at: Point, scale: number, turn: number): number | null => {
    const u = p.unit * scale, tol = Math.max(0.5, 0.07 * u), [w, h] = turn % 2 ? [p.h, p.w] : [p.w, p.h];
    const box: Box = [at[0] - w * u / 2 - tol, at[1] - h * u / 2 - tol, at[0] + w * u / 2 + tol, at[1] + h * u / 2 + tol];
    // Its own strokes, no longer than its box's diagonal: a wall running through it can't stand in for its sides.
    const near = strokesNear(index, grow(box, tol)).filter(s => len(s) <= 1.45 * u);
    if (!near.length) return null;
    const forward = coverage(p.points[turn].map(([x, y]): Point => [at[0] + x * u, at[1] + y * u]), near, tol);
    if (forward < 0.85) return null;
    const mine = p.strokes[turn].map(([a, b]): Stroke => [[at[0] + a[0] * u, at[1] + a[1] * u], [at[0] + b[0] * u, at[1] + b[1] * u]]);
    const theirs = samples(near, u / 24).filter(q => inBox(q, box));
    const reverse = theirs.length ? coverage(theirs, mine, tol) : 1;
    return reverse >= 0.75 ? (forward + reverse) / 2 : null;
  };
  const candidates: { p: typeof prepared[number]; at: Point; scale: number; turns: number[] }[] = [];
  // Types with letters: where the letters are printed, sized by the letters' print height.
  const byLetters = Map.groupBy(prepared.filter(p => p.symbol.letters), p => p.symbol.letters);
  if (byLetters.size) {
    for (const run of textRuns(boxes, page, 0.35)) {
      const types = byLetters.get(squeeze(run.text));
      if (!types) continue;
      const at: Point = [(run.x + run.r) / 2, mid(run)];
      if (area && !inBox(at, area)) continue;
      for (const p of types) {
        const ratio = p.symbol.letterHeight ? run.h / p.symbol.letterHeight : 1;
        const scale = Math.abs(ratio - 1) <= 0.15 ? 1 : Math.min(LETTER_SCALE[1], Math.max(LETTER_SCALE[0], ratio));
        TURNS.forEach((turn, t) => {
          const off = turn(p.symbol.lettersAt ?? [0, 0]);
          candidates.push({ p, at: [at[0] - off[0] * p.unit * scale, at[1] - off[1] * p.unit * scale], scale, turns: [t] });
        });
      }
    }
  }
  // Types without letters: groups of strokes their size.
  const bare = prepared.filter(p => !p.symbol.letters);
  if (bare.length) {
    const limit = 1.05 * Math.max(...bare.map(p => p.unit)) * (1 + DRAWN_SCALE);
    // As the legend groups a drawing's strokes: a part a point or so apart (an arrow off a sign) is part of it.
    for (const group of clusters(strokes.filter(s => len(s) <= limit), 1.2)) {
      const box = boxOf(group), gw = box[2] - box[0], gh = box[3] - box[1];
      if (Math.max(gw, gh) < MIN_SYMBOL || Math.max(gw, gh) > limit * 1.2) continue;
      const at: Point = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      if (area && !inBox(at, area)) continue;
      for (const p of bare) {
        const band = p.symbol.plain ? PLAIN_SCALE : DRAWN_SCALE;
        for (const swap of [false, true]) {
          const rw = gw / ((swap ? p.h : p.w) * p.unit), rh = gh / ((swap ? p.w : p.h) * p.unit), scale = (rw + rh) / 2;
          if (Math.abs(rw - rh) > 0.2 * scale || Math.abs(scale - 1) > band) continue;
          candidates.push({ p, at, scale: Math.abs(scale - 1) <= 0.12 ? 1 : scale, turns: [0, 1, 2, 3, 4, 5, 6, 7].filter(t => (t % 2 === 1) === swap) });
        }
      }
    }
  }
  const found: { type: string; at: Point; score: number; size: number }[] = [];
  for (const c of candidates) {
    if (keepOut.some(box => inBox(c.at, box))) continue;
    const score = Math.max(0, ...c.turns.map(t => check(c.p, c.at, c.scale, t) ?? 0));
    if (score) found.push({ type: c.p.symbol.key, at: c.at, score, size: c.p.unit * c.scale });
  }
  // The same copy found twice (from its letters at more than one turn, or as two types): the best match stays.
  const kept: typeof found = [];
  for (const f of found.sort((a, b) => b.score - a.score)) {
    if (!kept.some(k => dist(k.at, f.at) < 0.5 * Math.min(k.size, f.size))) kept.push(f);
  }
  return kept.map(({ type, at, score }) => ({ type, at, score: Math.round(score * 100) / 100 }));
}

/**
 * A plan sheet's symbols, in feet in its level's frame (as levelDoors): the legend sheets' types (`legend`) with any legend
 * printed on the plan sheet itself added, then every copy in the plan's area around its outline (0-1 of the sheet), never one
 * of a legend's own drawings. Returns the types with the sheet's own added, and the copies.
 */
export function sheetSymbols(legend: LegendSymbol[], sheet: { drawing: Drawing; boxes: readonly TextBox[]; page: { widthPt: number; heightPt: number }; frame: Frame; outline: Point[]; source: PlanSource }): { legend: LegendSymbol[]; symbols: SchematicSymbol[] } {
  const page = { width: sheet.page.widthPt, height: sheet.page.heightPt };
  const own = legendSymbols(sheet.boxes, sheet.drawing, page, sheet.source), all = mergeLegends(legend, own);
  if (!all.length) return { legend: all, symbols: [] };
  const here = (s: LegendSymbol) => s.source.documentId === sheet.source.documentId && s.source.page === sheet.source.page;
  const keepOut = [...all, ...own].filter(here).map(s => grow(s.box, 0.5 * unitOf(s.box)));
  const { pointsPerFoot, box } = planArea(sheet.page, sheet.frame, sheet.outline);
  const r1 = (n: number) => Math.round(n * 10) / 10 || 0;
  const symbols = findSymbols(all, sheet.drawing, sheet.boxes, page, keepOut, box)
    .map(({ type, at }): SchematicSymbol => ({ type, at: [r1(at[0] / pointsPerFoot), r1(at[1] / pointsPerFoot)] }));
  return { legend: all, symbols };
}

/** A trade's name, from its id (lib/procurement STANDARD_TRADES). */
export const symbolTradeName = (id: string | undefined) => STANDARD_TRADES.find(t => t.id === id)?.name ?? "";
/** Who installs it, and who furnishes it when that's another trade: "Installed by Drywall · furnished by Specialties". */
export function symbolInstaller(type: Pick<SymbolType, "trade" | "furnishedBy">): string {
  const by = symbolTradeName(type.trade), from = symbolTradeName(type.furnishedBy);
  return by ? `Installed by ${by}${from ? ` · furnished by ${from}` : ""}` : "Trade not known";
}
/** How it's drawn: "a circle with SD inside", "a square", "a drawn mark". */
export function symbolLooks(type: Pick<SymbolType, "shape" | "letters">): string {
  const shape = type.shape === "mark" ? "a drawn mark" : `a ${type.shape}`;
  return type.letters ? `${shape} with ${type.letters} inside` : shape;
}
/** Its name and who installs it, for the marker's hover label. */
export const symbolLabel = (type: SymbolType) => `${type.name} · ${symbolInstaller(type)}`;

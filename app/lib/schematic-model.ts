// A schematic 3D model from a new project's drawings (15 Oct, Danial: "I'll have the AI for this [3D]
// built"). Honest scope: a MASSING model per level, labelled "schematic, not measured". It is not a
// traced, measured model like Jelleff's (lib/jelleff-model.ts).
//
// Levels come from the floor-plan sheet titles. The AI reads each plan image for the building outline
// and its room tags, and a section or elevation image for the level elevations (lib/ai-jobs-more
// "plan-outline", "level-heights"). Scale comes from the plan's printed scale when one is read; without
// it the outline is sized so the floor areas add up to the project's building area, and says so.
// People can correct the outline and heights afterwards. Pure functions.

import type { FacadeReading } from "./facade-materials";
import { parseInches } from "./wall-assemblies";
import { doorsFromSwings, swingArcs } from "./door-detection";
import { floorOpenings } from "./floor-openings";
import { compactFloorPlanTitle, printedPlanLevels } from "./floor-plan-label";
import type { SourcedDoorSize } from "./door-schedule-dimensions";
import type { GlazingDimensions } from "./glazing-detail-references";
import type { StructuralSlab } from "./schematic-structural-slabs";
import type { FloorDetailReference } from "./schematic-assembly-drawings";
import type { FloorAssemblyDetail, FloorAssemblyNote, FloorFinishNote } from "./schematic-floor-details";
import type { DimensionSource } from "./section-datums";
import { mergeTags, placeTags, tagOvals, type PartitionType, type PlacedTag } from "./tag-placement";
import type { Curve, Segment } from "./plan-vectors";
import type { SchematicSymbol, SymbolType } from "./plan-symbols";
import type { RegisterRow } from "./project-files";
import { insideRoom, levelRooms, roomLabelPoint, type Room } from "./room-detection";
import { borrowArrows, groupFlights, planFlights, type Flight } from "./stair-detection";
import { hexagonTags, planColumns, planGlazing, planPartitions, planRailings, planWalls } from "./wall-detection";

export type Point = [number, number];
export type PlanSource = { documentId: string; sheet: string; page: number; quote?: string };
export type SchematicPlanArea = { source: PlanSource; frame: Frame; offset: Point; outline?: Point[] };
type SourcedPlanElement = { planArea?: number; outsidePlan?: boolean };
export type SchematicRoom = SourcedPlanElement & { name: string; number: string; at: Point };
export type SchematicLevel = {
  id: string; name: string; order: number;
  /** Feet above the lowest level, and floor-to-floor height. */
  elevation: number; height: number;
  /** Which readings support this level and its height, when present. */
  vertical?: LevelVertical;
  /** Footprint in feet, x right, y down as on the plan. */
  outline: Point[];
  rooms: SchematicRoom[];
  source: PlanSource;
  /** Area sheets joined in the level's shared coordinates. Area 0 uses the primary outline. */
  planAreas?: SchematicPlanArea[];
  /** The view is valid in isolation. Its position relative to the building grid needs review. */
  alignmentUnverified?: boolean;
  unplacedPlans?: PlanSource[];
  floorAssemblies?: FloorAssemblyNote[];
  structuralSlab?: StructuralSlab;
  floorReferences?: FloorDetailReference[];
  /** How the size was found: the printed scale, or the building area. */
  sizing: string;
  /**
   * The source sheet image in feet: a point at image fraction [fx, fy] is [fx * widthFeet, fy * heightFeet]
   * (fromFraction / toFraction). Kept from the build, so a correction drawn on the sheet uses the same
   * calibration after edits and reloads. Missing on models built before 20 Oct.
   */
  frame?: { widthFeet: number; heightFeet: number };
  /**
   * Walls read from the plan's own vector lines (levelWalls), in the same feet as the outline. Missing on
   * models built before 21 Oct; empty when the sheet is a scan or its walls can't be told apart.
   */
  walls?: SchematicWall[];
  /** How the walls were found, or why there are none. */
  wallNote?: string;
  /** Swings and tagged openings read from the plan, in the same feet. Missing on models built before 21 Oct. */
  doors?: SchematicDoor[];
  /** Glass read from the plan's panes (levelGlazing). Missing on models built before 21 Oct. */
  glazing?: SchematicGlazing[];
  /** Operable partitions and guardrails read from the plan (levelPartitions). Missing on models built before 6 Nov. */
  partitions?: SchematicPartition[];
  /** Columns read from the plan (levelColumns). Missing on models built before 6 Nov. */
  columns?: SchematicColumn[];
  /** Where the plan marks the floor open to the level below (levelOpenings). Missing on models built before 6 Nov. */
  openings?: Point[];
  /** Stairs that arrive at this level from the one below, read from its plan (levelFlights, stairsArriving). Missing on models built before 9 Nov. */
  stairs?: SchematicStair[];
  /** Copies of the legends' symbols found on the plan (lib/plan-symbols), in the same feet. Missing on models built before 30 Nov. */
  symbols?: SchematicSymbol[];
};
/**
 * A stair's flights as the plan of the level it arrives at shows them (lib/stair-detection), in feet: each from a to b along
 * the middle of its first and last tread lines, `arrow` the end its walkline arrow points to (down, on this plan).
 */
export type SchematicStair = { flights: { a: Point; b: Point; width: number; risers: number; arrow: "a" | "b" | null }[]; excluded?: boolean; outsidePlan?: boolean };
/** A run of glass from a to b, in feet; `type` from the plan's storefront/window tags (SF-10). */
export type SchematicGlazing = SourcedPlanElement & { a: Point; b: Point; type?: string | null; excluded?: boolean; elevationDetail?: DimensionSource; dimensions?: GlazingDimensions };
/**
 * An operable partition from a to b, in feet, or a guardrail when `kind` is "railing". Kept apart from the walls: each is bought
 * and built as its own item, and has no wall type. Both divide the rooms either side.
 */
export type SchematicPartition = SourcedPlanElement & { a: Point; b: Point; thickness: number; kind?: "railing"; excluded?: boolean };
/** A column at `at`, in feet, with its sides and the angle of `width` in radians. */
export type SchematicColumn = SourcedPlanElement & { at: Point; width: number; depth: number; angle: number; excluded?: boolean };
/** A wall centerline from a to b with its thickness, in feet; `type` is its partition type from the plan's tags. */
export type SchematicWall = SourcedPlanElement & { a: Point; b: Point; thickness: number; type?: string | null; tagRead?: { basis: "printed" | "image" | "continuation"; at?: Point }; tagReview?: boolean; /** The type was set by the estimator for untagged walls, not read from a tag. */ typeSet?: boolean; /** Corrected by the estimator on this wall. */ edited?: boolean; /** Marked by the estimator as not a wall (kept so it can be restored). */ excluded?: boolean };
/**
 * A door opening from a to b, its leaves' hinges and where each leaf swings open to, in feet. "compartment"
 * is a toilet stall's door: toilet partitions, not the door schedule. `thickness` is the host wall's, for the
 * header above the opening.
 */
export type SchematicDoor = SourcedPlanElement & { a: Point; b: Point; width: number; leaves: number; hinges: Point[]; openTo: Point[]; kind: "door" | "compartment"; thickness: number; number?: string | null; excluded?: boolean; basis?: "tagged-gap"; scheduledSize?: SourcedDoorSize };

/**
 * Tiles over a plan's area for reading its tags: about `paperPt` points square on the sheet (small enough
 * that the tag text is legible to the AI: half-sheet tiles misread Jelleff's door numbers), as 0-1 sheet
 * fractions [x, y, w, h].
 */
export function tagTiles(page: { widthPt: number; heightPt: number }, frame: Frame, outline: Point[], paperPt = 400): [number, number, number, number][] {
  const { box } = planArea(page, frame, outline);
  const [x0, y0, x1, y1] = box ? [Math.max(0, box[0]), Math.max(0, box[1]), Math.min(page.widthPt, box[2]), Math.min(page.heightPt, box[3])] : [0, 0, page.widthPt, page.heightPt];
  const cols = Math.max(1, Math.round((x1 - x0) / paperPt)), rows = Math.max(1, Math.round((y1 - y0) / paperPt));
  const w = (x1 - x0) / cols, h = (y1 - y0) / rows, ov = 0.08;
  const tiles: [number, number, number, number][] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const tx0 = Math.max(x0, x0 + c * w - ov * w), ty0 = Math.max(y0, y0 + r * h - ov * h);
    const tx1 = Math.min(x1, x0 + (c + 1) * w + ov * w), ty1 = Math.min(y1, y0 + (r + 1) * h + ov * h);
    tiles.push([tx0 / page.widthPt, ty0 / page.heightPt, (tx1 - tx0) / page.widthPt, (ty1 - ty0) / page.heightPt]);
  }
  return tiles;
}

/**
 * Door numbers and wall types from the tags the AI read on the tiles (each tag at a 0-1 position in its
 * tile), placed on the level's walls and doors through the plan's own tag ovals and leaders.
 */
/** Lines at least this heavy (points) are walls or outlines, never a tag's leader (Jelleff: leaders 0.24-0.48, walls 1.2). */
export const LEADER_MAX_WEIGHT = 1;

export function levelTags(read: { tile: [number, number, number, number]; tags: PlacedTag[] }[], segments: Segment[], curves: Curve[], page: { widthPt: number; heightPt: number }, frame: Frame, walls: SchematicWall[], doors: SchematicDoor[], glazing: SchematicGlazing[] = []): { walls: SchematicWall[]; doors: SchematicDoor[]; glazing: SchematicGlazing[]; tags: PlacedTag[] } {
  const pointsPerFoot = page.widthPt / frame.widthFeet;
  const toFeet = (tile: [number, number, number, number], at: Point): Point => [(tile[0] + at[0] * tile[2]) * frame.widthFeet, (tile[1] + at[1] * tile[3]) * frame.heightFeet];
  const tags = mergeTags(read.flatMap(r => r.tags.map(t => ({ ...t, at: toFeet(r.tile, t.at) }))));
  // Leaders are drawn with the thin pens; a wall's heavy face touching a tag's end is not its leader.
  const lines = segments.filter(s => s.width < LEADER_MAX_WEIGHT).map(s => [[s.a[0] / pointsPerFoot, s.a[1] / pointsPerFoot], [s.b[0] / pointsPerFoot, s.b[1] / pointsPerFoot]] as [Point, Point]);
  const placed = placeTags(tags, walls, doors.filter(d => d.kind === "door"), { ovals: tagOvals(curves, pointsPerFoot), lines }, glazing);
  let k = 0;
  return {
    walls: walls.map((w, i) => ({ ...w, type: placed.wallTypes[i], ...(placed.wallTypes[i] ? { tagRead: { basis: "image" as const } } : {}) })),
    doors: doors.map(d => d.kind === "door" ? { ...d, number: placed.doorNumbers[k++] } : d),
    glazing: glazing.map((g, i) => ({ ...g, type: placed.glazingTypes[i] })),
    tags,
  };
}
/**
 * The enclosed rooms of a level, from its walls, doors, glass and operable partitions as they stand now (the
 * estimator's "Not a wall" and "Not glass" corrections included), named by its room tags. A partition divides:
 * the rooms either side of it have numbers and finishes of their own. Computed, not stored, so a correction
 * reflows the rooms; empty for a level without walls read from its lines.
 */
export function levelSpaces(level: Pick<SchematicLevel, "walls" | "doors" | "glazing" | "partitions" | "rooms" | "openings">): Room[] {
  if (!level.walls?.length) return [];
  return levelRooms({ walls: [...level.walls, ...(level.partitions ?? [])].filter(w => !w.excluded), doors: (level.doors ?? []).filter(d => d.kind === "door" && !d.excluded), glazing: (level.glazing ?? []).filter(g => !g.excluded), tags: level.rooms, openings: level.openings });
}

/**
 * `partitionTypes`: the wall types the partition type sheet lists (read by AI), to describe and check wall types.
 * `symbolTypes`: the symbols the drawings' legends define (lib/plan-symbols), which the levels' `symbols` are copies of.
 */
/** `facade`: the outside walls' materials read from the exterior elevations (lib/facade-materials), kept through rebuilds. */
export type SchematicModel = { levels: SchematicLevel[]; warnings: string[]; builtAt: string; partitionTypes?: PartitionType[]; partitionSheet?: string; floorFinishes?: FloorFinishNote[]; floorDetails?: FloorAssemblyDetail[]; symbolTypes?: SymbolType[]; facade?: FacadeReading };

/** The sheet that schedules the partition (wall) types, by its title; null when the set has none. */
export function partitionTypeSheet<T extends Pick<RegisterRow, "title" | "discipline">>(register: T[]): T | null {
  return register.find(r => r.discipline === "Architectural" && /PARTITION\s*(TYPES?|SCHEDULES?)|WALL\s*TYPES?/i.test(r.title)) ?? null;
}

/** Tiles of a whole sheet that hold enough drawn lines to be worth reading (blank paper is skipped), as 0-1 [x, y, w, h]. */
export function contentTiles(segments: Segment[], page: { widthPt: number; heightPt: number }, cols = 4, rows = 3, minLines = 40): [number, number, number, number][] {
  const out: [number, number, number, number][] = [], ov = 0.08, w = 1 / cols, h = 1 / rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x0 = Math.max(0, c * w - ov * w), y0 = Math.max(0, r * h - ov * h), x1 = Math.min(1, (c + 1) * w + ov * w), y1 = Math.min(1, (r + 1) * h + ov * h);
    const inside = (p: Point) => p[0] >= x0 * page.widthPt && p[0] <= x1 * page.widthPt && p[1] >= y0 * page.heightPt && p[1] <= y1 * page.heightPt;
    if (segments.filter(s => inside(s.a) && inside(s.b)).length >= minLines) out.push([x0, y0, x1 - x0, y1 - y0]);
  }
  return out;
}

const ORDINALS: Record<string, number> = { BASEMENT: 0, GROUND: 1, FIRST: 1, SECOND: 2, THIRD: 3, FOURTH: 4, FIFTH: 5, SIXTH: 6 };
const NOT_A_FLOOR_PLAN = /ENLARGED|REFLECTED|CEILING|FINISH|FF&E|COORDINATION|DEMOLITION|FURNITURE|SIGNAGE|DETAIL|POOL|KITCHEN|ROOF/;

/** The level a plan title names: "LEVEL 01 - FIRST FLOOR PLAN" → 1; "SECOND FLOOR PLAN" → 2; null when none. */
export function levelOfTitle(title: string): number | null {
  const compact = compactFloorPlanTitle(title);
  if (compact) return compact.level;
  const t = title.toUpperCase();
  const basement = /^(?:BASEMENT\s+|LEVEL\s+)?B([1-9]\d?)(?:\s|$)/.exec(t);
  if (basement) return -Number(basement[1]);
  // A lower level printed "LEVEL U1" or named "LOWER LEVEL" (Whittier, Marcel 7 Dec: "the U1 basement") is basement B1.
  const lower = /\bLEVEL\s*U([1-9])\b/.exec(t) ?? /\bLOWER\s+LEVEL\b/.exec(t);
  if (lower) return -Number(lower[1] ?? 1);
  const n = t.match(/\bLEVEL\s*0?(\d{1,2})\b/)?.[1] ?? t.match(/\b(\d{1,2})(?:ST|ND|RD|TH)\s+FLOOR\b/)?.[1];
  if (n !== undefined) return Number(n);
  const word = Object.keys(ORDINALS).find(w => new RegExp(`\\b${w}\\s+(FLOOR|LEVEL)\\b`).test(t));
  return word === undefined ? null : ORDINALS[word];
}

/**
 * Multiple area sheets form a single floor. An overview is only used when no detail plan is listed; with area sheets it is
 * kept as `overall`, for a level whose areas can't all be joined (Whittier's A-110B prints no matchline).
 */
export function levelPlanSheets<T extends Pick<RegisterRow, "sheet" | "title" | "discipline"> & { viewLevel?: number; typicalView?: boolean }>(register: T[]): { level: number; row: T; areas?: T[]; overall?: T }[] {
  const byLevel = new Map<number, T[]>();
  for (const row of register) {
    const title = row.title.toUpperCase();
    const compact = compactFloorPlanTitle(title);
    const architectural = row.discipline === "Architectural" || (row.discipline === "Landscape" && compact?.sheet === row.sheet.toUpperCase());
    if (!architectural || (!compact && !/FLOOR PLAN|AREA PLAN|LEVEL\s*0?\d+\s*-?\s*PLAN/.test(title)) || NOT_A_FLOOR_PLAN.test(title)) continue;
    if (row.viewLevel === undefined && printedPlanLevels(title).length > 1) continue;
    const level = row.viewLevel ?? levelOfTitle(title);
    if (level === null) continue;
    const rows = byLevel.get(level);
    if (rows) rows.push(row);
    else byLevel.set(level, [row]);
  }
  return [...byLevel.entries()].sort((a, b) => a[0] - b[0]).map(([level, rows]) => {
    const parts = new Map<string, T>();
    for (const row of rows) {
      const part = floorPlanArea(row.title);
      if (part && !parts.has(part)) parts.set(part, row);
    }
    const detail = rows.find(row => !row.typicalView && !floorPlanArea(row.title) && !/\bOVERALL\b/i.test(row.title));
    if (detail) return { level, row: detail };
    const [row, ...areas] = [...parts.values()];
    const overall = rows.find(row => !row.typicalView && !floorPlanArea(row.title) && /\bOVERALL\b/i.test(row.title));
    return areas.length ? { level, row, areas, ...(overall ? { overall } : {}) } : { level, row: row ?? rows.find(row => !row.typicalView) ?? rows[0] };
  });
}

export function floorPlanArea(title: string): string | null {
  return /\b(?:AREA|PART)\s+([A-Z]|\d{1,2}|[A-Z]\d{1,2})(?=\s|[-–—]|$)/i.exec(title)?.[1].toUpperCase() ?? null;
}

export function levelFootprints(level: SchematicLevel): Point[][] {
  return [level.outline, ...(level.planAreas ?? []).flatMap(area => area.outline ? [area.outline] : [])];
}

export function planSource(level: SchematicLevel, area = 0): PlanSource {
  return level.planAreas?.[area]?.source ?? level.source;
}

/** The current sheets likely to show level elevations, highest priority first. */
export function heightSheets<T extends Pick<RegisterRow, "title" | "discipline">>(register: T[]): T[] {
  const candidates = register.filter(row => row.discipline === "Architectural");
  return [...new Set([/BUILDING SECTION/i, /WALL SECTION/i, /EXTERIOR ELEVATION/i].flatMap(title => candidates.filter(row => title.test(row.title))))];
}

export function heightSheet<T extends Pick<RegisterRow, "title" | "discipline">>(register: T[]): T | null {
  return heightSheets(register)[0] ?? null;
}

/** The metric drawing ratios read as scales; other "1:n" (a time, 1:7) are not. */
const METRIC_RATIOS = new Set([5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000]);
const INCH = `(?:"|''|”|″|\\s*IN\\.?)`, FOOT = `(?:'|’|′)`;
const IMPERIAL = new RegExp(`(?<![\\d./])((?:\\d+[ -])?\\d+\\s*\\/\\s*\\d+|\\d+(?:\\.\\d+)?)\\s*${INCH}\\s*=\\s*(\\d+)\\s*${FOOT}(?:\\s*-?\\s*(\\d+)\\s*(?:"|''|”|″))?`, "i");

/**
 * Feet per inch of paper from a printed scale. Architectural: 1/8" = 1'-0" → 8, 3/16" = 1'-0" → 5.333.
 * Engineering: 1" = 40'-0" → 40 (public sets' site and concept plans). Metric: 1:50 → 4.167, as US
 * Army Corps and other metric sets print it (22 Oct: a public 1:25 / 1:50 set was otherwise sized by
 * floor area). Null when none is found, or for a detail larger than 3" = 1'-0" or 1:4.
 */
export function feetPerInch(text: string): number | null {
  let ratio: number | null = null;
  const imperial = text.match(IMPERIAL);
  if (imperial) {
    const inches = parseInches(imperial[1].replace(/\s*\/\s*/g, "/"));
    const feet = Number(imperial[2]) + (imperial[3] ? Number(imperial[3]) / 12 : 0);
    ratio = inches && inches > 0 ? feet / inches : null;
  } else {
    const metric = text.match(/(?<![\d.:])1\s*:\s*(\d{1,4})(?![\d.:])/);
    if (metric && METRIC_RATIOS.has(Number(metric[1]))) ratio = Number(metric[1]) / 12;
  }
  return ratio !== null && ratio >= 1 / 3 - 1e-9 && ratio <= 1000 ? Math.round(ratio * 1000) / 1000 : null;
}

export const polygonArea = (pts: Point[]) => Math.abs(pts.reduce((s, [x, y], i) => { const [nx, ny] = pts[(i + 1) % pts.length]; return s + x * ny - nx * y; }, 0)) / 2;

export function openOutline(points: Point[]): Point[] {
  const first = points[0], last = points.at(-1);
  return points.length > 3 && first[0] === last![0] && first[1] === last![1] ? points.slice(0, -1) : points;
}

export function edgesIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const cross = (p: Point, q: Point, r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const overlap = (axis: 0 | 1) => Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis])) <=
    Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis]));
  return overlap(0) && overlap(1) && cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
}
export function footprintValid(points: Point[]): boolean {
  points = openOutline(points);
  if (points.length < 3 || points.some(p => !p.every(Number.isFinite)) || polygonArea(points) < 1) return false;
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    if (j === i + 1 || i === 0 && j === points.length - 1) continue;
    const a = points[i], b = points[(i + 1) % points.length], c = points[j], d = points[(j + 1) % points.length];
    if (edgesIntersect(a, b, c, d)) return false;
  }
  return true;
}

/**
 * A level's outline and rooms in feet, from 0–1 image positions. With a scale the page size gives
 * the feet; without one the outline is scaled to `targetSf` (its share of the building area).
 */
export function toFeet(input: { outline: Point[]; rooms: SchematicRoom[]; page: { widthIn: number; heightIn: number }; feetPerInch: number | null; targetSf: number }): { outline: Point[]; rooms: SchematicRoom[]; sizing: string; frame: { widthFeet: number; heightFeet: number } } {
  let widthFeet: number, heightFeet: number, sizing: string;
  if (input.feetPerInch) {
    widthFeet = input.page.widthIn * input.feetPerInch; heightFeet = input.page.heightIn * input.feetPerInch;
    sizing = `Printed scale, ${input.feetPerInch} ft per inch`;
  } else {
    const aspect = input.page.heightIn / input.page.widthIn;
    const unitArea = polygonArea(input.outline.map(([x, y]) => [x, y * aspect] as Point));
    const k = unitArea > 0 && input.targetSf > 0 ? Math.sqrt(input.targetSf / unitArea) : 100;
    widthFeet = k; heightFeet = aspect * k;
    sizing = input.targetSf > 0 ? "Sized to the building area (no scale read)" : "Proportional only (no scale or building area)";
  }
  const frame = { widthFeet: Math.round(widthFeet * 1000) / 1000, heightFeet: Math.round(heightFeet * 1000) / 1000 };
  const map = (p: Point) => fromFraction(frame, p);
  return { outline: input.outline.map(map), rooms: input.rooms.map(r => ({ ...r, at: map(r.at) })), sizing, frame };
}

type Frame = { widthFeet: number; heightFeet: number };

/**
 * A level's walls from the plan sheet's vector lines (lib/plan-vectors segments, in page points), in the
 * level's frame, so they sit on the outline. Only the area around the read outline counts (title block,
 * key plan and details stay out). Thickness limits are in feet, so walls need a true scale: with the size
 * taken from the building area they are kept but flagged.
 */
/** Page points per foot in a level's frame, and the plan's area on the sheet around the read outline. */
export function planArea(page: { widthPt: number; heightPt: number }, frame: Frame, outline: Point[]) {
  const pointsPerFoot = page.widthPt / frame.widthFeet;
  let box: [number, number, number, number] | undefined;
  if (outline.length >= 3) {
    const xs = outline.map(p => p[0] * page.widthPt), ys = outline.map(p => p[1] * page.heightPt);
    const margin = 0.1 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 20 * pointsPerFoot;
    box = [Math.min(...xs) - margin, Math.min(...ys) - margin, Math.max(...xs) + margin, Math.max(...ys) + margin];
  }
  return { pointsPerFoot, box };
}

/**
 * A level's doors from the plan's swings (lib/door-detection), in the level's frame: the swing arcs in
 * the plan's area, their openings placed against the level's walls (from levelWalls, same frame).
 */
export function levelDoors(segments: Segment[], curves: Curve[], page: { widthPt: number; heightPt: number }, frame: Frame, outline: Point[], walls: SchematicWall[]): SchematicDoor[] {
  const { pointsPerFoot, box } = planArea(page, frame, outline);
  const inside = (p: Point) => !box || (p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3]);
  const swings = swingArcs(segments.filter(s => inside(s.a) && inside(s.b)), curves.filter(c => inside(c.from) && inside(c.to)), pointsPerFoot);
  const r1 = (p: Point): Point => [Math.round(p[0] * 10) / 10 || 0, Math.round(p[1] * 10) / 10 || 0];
  return doorsFromSwings(swings, walls.map(w => ({ ...w, weights: [] }))).map(d => ({
    a: r1(d.a), b: r1(d.b), width: Math.round(d.width * 10) / 10, leaves: d.leaves, hinges: d.hinges.map(r1), openTo: d.openTo.map(r1), kind: d.kind,
    thickness: d.host === null ? 0.4 : walls[d.host].thickness,
  }));
}

export function levelWalls(segments: Segment[], page: { widthPt: number; heightPt: number }, frame: Frame, outline: Point[], printedScale: boolean): { walls: SchematicWall[]; note: string; weight: number | null } {
  const { pointsPerFoot, box } = planArea(page, frame, outline);
  const found = planWalls(segments, pointsPerFoot, box);
  const r1 = (n: number) => Math.round(n * 10) / 10 || 0; // no -0
  const walls = found.walls.map(w => ({ a: [r1(w.a[0]), r1(w.a[1])] as Point, b: [r1(w.b[0]), r1(w.b[1])] as Point, thickness: Math.round(w.thickness * 100) / 100 }));
  return { walls, weight: found.weight, note: found.walls.length && !printedScale ? `${found.note} No printed scale was read, so wall sizes follow the building area; check them.` : found.note };
}

/**
 * A level's glass (storefront, windows, glass partitions) from the plan's panes (wall-detection planGlazing):
 * lighter lines a pane's width apart, never inside a wall or along a door's leaf. Same frame as the walls.
 */
export function levelGlazing(segments: Segment[], page: { widthPt: number; heightPt: number }, frame: Frame, outline: Point[], wallWeight: number | null, walls: SchematicWall[], doors: SchematicDoor[]): SchematicGlazing[] {
  const { pointsPerFoot, box } = planArea(page, frame, outline);
  const leaves = doors.flatMap(d => d.hinges.map((h, i) => [h, d.openTo[i]] as [Point, Point]));
  const r1 = (n: number) => Math.round(n * 10) / 10 || 0;
  const inside = (p: Point) => !box || (p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3]);
  const tags = hexagonTags(segments, pointsPerFoot).filter(t => inside(t.at)).map((t): Point => [t.at[0] / pointsPerFoot, t.at[1] / pointsPerFoot]);
  return planGlazing(segments, pointsPerFoot, wallWeight, walls.map(w => ({ ...w, weights: [] })), box, leaves, tags).map(g => ({ a: [r1(g.a[0]), r1(g.a[1])] as Point, b: [r1(g.b[0]), r1(g.b[1])] as Point }));
}

/** A level's operable partitions and guardrails (wall-detection planPartitions, planRailings), in the same frame as its walls and glass. */
export function levelPartitions(segments: Segment[], page: { widthPt: number; heightPt: number }, frame: Frame, outline: Point[], wallWeight: number | null, walls: SchematicWall[], glazing: SchematicGlazing[]): SchematicPartition[] {
  const { pointsPerFoot, box } = planArea(page, frame, outline), hosts = walls.map(w => ({ ...w, weights: [] }));
  const r1 = (n: number) => Math.round(n * 10) / 10 || 0;
  const read = (p: { a: Point; b: Point; thickness: number }) => ({ a: [r1(p.a[0]), r1(p.a[1])] as Point, b: [r1(p.b[0]), r1(p.b[1])] as Point, thickness: Math.round(p.thickness * 100) / 100 });
  return [...planPartitions(segments, pointsPerFoot, wallWeight, hosts, glazing, box).map(read), ...planRailings(segments, pointsPerFoot, wallWeight, hosts, glazing, box).map(p => ({ ...read(p), kind: "railing" as const }))];
}

/** Where a level's plan marks its floor open to the level below (lib/floor-openings), in the same frame as its walls. */
export function levelOpenings(segments: Segment[], page: { widthPt: number; heightPt: number }, frame: Frame, outline: Point[]): Point[] {
  const { pointsPerFoot, box } = planArea(page, frame, outline), r1 = (n: number) => Math.round(n * 10) / 10 || 0;
  return floorOpenings(segments, pointsPerFoot, box).map(([x, y]) => [r1(x), r1(y)]);
}

/**
 * A level's flights (lib/stair-detection), in the same frame as its walls: `arriving`, the flights drawn whole on its plan,
 * grouped into stairs; `rising`, the flights its plan's cut line crosses that show an UP arrow, which rise from this level to
 * the one above.
 */
export type LevelFlights = { arriving: SchematicStair[]; rising: SchematicStair["flights"] };
export function levelFlights(segments: Segment[], fills: Point[][], page: { widthPt: number; heightPt: number }, frame: Frame, outline: Point[], wallWeight: number | null): LevelFlights {
  const { pointsPerFoot, box } = planArea(page, frame, outline);
  const flights = planFlights(segments, fills, pointsPerFoot, wallWeight, box);
  const kept = (f: Flight) => ({ a: f.a, b: f.b, width: f.width, risers: f.risers, arrow: f.arrow });
  return { arriving: groupFlights(flights.filter(f => !f.cut)).map(group => ({ flights: group.map(kept) })), rising: flights.filter(f => f.cut && f.arrow).map(kept) };
}

/**
 * The stairs arriving at a level, each with the walkline arrow its plan draws; a stair drawn with none takes its direction from
 * the flight rising to it on the plan of the level below (`below`), when there is one. Evenly spaced lines with no direction
 * either way (sections' coursing, bleachers, a tile pattern) aren't stairs.
 */
export function stairsArriving(found: LevelFlights, below: LevelFlights | null): SchematicStair[] {
  return found.arriving.map(stair => stair.flights.some(f => f.arrow) ? stair : { ...stair, flights: borrowArrows(stair.flights, below?.rising ?? []) })
    .filter(stair => stair.flights.some(f => f.arrow));
}

/** A level's columns (wall-detection planColumns), in the same frame as its walls. */
export function levelColumns(segments: Segment[], page: { widthPt: number; heightPt: number }, frame: Frame, outline: Point[], wallWeight: number | null, walls: SchematicWall[]): SchematicColumn[] {
  const { pointsPerFoot, box } = planArea(page, frame, outline), r2 = (n: number) => Math.round(n * 100) / 100 || 0;
  return planColumns(segments, pointsPerFoot, wallWeight, walls.map(w => ({ ...w, weights: [] })), box).map(c => ({ at: [r2(c.at[0]), r2(c.at[1])] as Point, width: r2(c.width), depth: r2(c.depth), angle: Math.round(c.angle * 1000) / 1000 || 0 }));
}
/** Image fraction → feet in a level's frame (to 0.1 ft). */
export const fromFraction = (frame: Frame, [x, y]: Point): Point => [Math.round(x * frame.widthFeet * 10) / 10, Math.round(y * frame.heightFeet * 10) / 10];
/** Feet → image fraction in a level's frame: where to draw a point over the source sheet. */
export const toFraction = (frame: Frame, [x, y]: Point): Point => [x / frame.widthFeet, y / frame.heightFeet];

const side = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
const segmentsCross = (a: Point, b: Point, c: Point, d: Point) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

/** Whether a closed polygon's edges cross each other (neighbouring edges share a corner and don't count). */
export function selfCrossing(pts: Point[]): boolean {
  const n = pts.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (segmentsCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
  }
  return false;
}

/**
 * A read outline made usable: repeated points and a closing repeat of the first point removed; if its
 * edges cross, the points re-ordered around their centre (which fixes a footprint read out of order).
 * Null, with the reason, when it still crosses or has fewer than 4 corners.
 */
export function cleanOutline(points: Point[]): { outline: Point[] | null; note: string } {
  const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) < 0.002 && Math.abs(a[1] - b[1]) < 0.002;
  const pts = points.filter((p, i) => i === 0 || !same(p, points[i - 1]));
  while (pts.length > 1 && same(pts[0], pts[pts.length - 1])) pts.pop();
  if (pts.length < 4) return { outline: null, note: "The outline has fewer than 4 corners." };
  if (!selfCrossing(pts)) return { outline: pts, note: "" };
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const sorted = [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  return selfCrossing(sorted)
    ? { outline: null, note: "The outline's edges cross each other." }
    : { outline: sorted, note: "The outline's points were read out of order and were re-ordered around the building's centre; check the shape." };
}

/** The outline around all the points (monotone chain), counter-clockwise, without repeating the first point. */
function hullOf(points: Point[]): Point[] {
  const pts = [...points].filter(p => p.every(Number.isFinite)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) { while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop(); out.push(p); }
    out.pop();
    return out;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

/**
 * A schematic's outlines made savable (Danial, 7 Dec: Whittier's schematic stopped at "Correct crossing or collapsed
 * outlines", so Site render had no model to place). An outline whose edges cross is re-ordered around its centre
 * (cleanOutline); failing that it becomes the outline around all its corners. One that still can't close (fewer than three
 * corners apart) is left as it is, and the save still stops for it. Returns how many outlines changed.
 */
export function repairFootprints(model: SchematicModel): { model: SchematicModel; repaired: number } {
  let repaired = 0;
  const fix = (outline: Point[]): Point[] => {
    if (footprintValid(outline)) return outline;
    const cleaned = cleanOutline(outline).outline;
    const next = cleaned && footprintValid(cleaned) ? cleaned : hullOf(openOutline(outline));
    if (!footprintValid(next)) return outline;
    repaired++;
    return next;
  };
  const levels = model.levels.map(level => ({
    ...level, outline: fix(level.outline),
    ...(level.planAreas ? { planAreas: level.planAreas.map(area => area.outline ? { ...area, outline: fix(area.outline) } : area) } : {}),
  }));
  return { model: repaired ? { ...model, levels } : model, repaired };
}

export type LevelVertical = { basis: "printed" | "image" | "estimated" | "adjusted"; datum?: DimensionSource; upper?: DimensionSource };

/** A level marker read off a section. Image positions are normalized to the image the reading came from. */
export type Marker = { name: string; elevation: number; at?: Point; source?: DimensionSource };
const markerKey = (name: string): number | null => {
  const compact = /^(?:LEVEL\s*)?L(\d{1,2})\b/i.exec(name);
  if (compact) return Number(compact[1]);
  return levelOfTitle(`${name} FLOOR`) ?? levelOfTitle(name) ?? (/\bROOF\b/i.test(name) ? Infinity : null);
};

/** Place known levels at their section datums and fill missing heights without overlapping adjacent levels. */
export function levelHeights(levels: number[], read: Marker[]): { elevations: Map<number, number>; heights: Map<number, number>; vertical: Map<number, LevelVertical>; warnings: string[] } {
  const byLevel = new Map<number, Marker>();
  for (const r of read) {
    if (!Number.isFinite(r.elevation)) continue;
    const key = /\bROOF\b/i.test(r.name) ? Infinity : markerKey(r.name);
    if (key === null) continue;
    const previous = byLevel.get(key);
    if (!previous || (key === Infinity && previous.elevation > r.elevation)) byLevel.set(key, r);
  }
  const elevations = new Map<number, number>(), heights = new Map<number, number>(), vertical = new Map<number, LevelVertical>();
  const warnings: string[] = [];
  if (!levels.length) return { elevations, heights, vertical, warnings };
  const anchors: { index: number; marker: Marker }[] = [];
  const keys = [...levels, ...[...byLevel.keys()].filter(key => key > levels.at(-1)!).sort((a, b) => a - b).slice(0, 1)];
  for (const [index, key] of keys.entries()) {
    const marker = byLevel.get(key), prior = anchors.at(-1);
    if (!marker) continue;
    const rise = prior ? (marker.elevation - prior.marker.elevation) / (index - prior.index) : 14;
    if (rise < 6 || rise > 60) {
      warnings.push(`${marker.name} has an elevation inconsistent with the adjacent levels. Review its source.`);
      continue;
    }
    anchors.push({ index, marker });
  }
  const at = new Map(anchors.map(anchor => [anchor.index, anchor.marker]));
  const position = (i: number) => {
    const exact = at.get(i);
    if (exact) return exact.elevation;
    const lower = anchors.findLast(anchor => anchor.index < i), upper = anchors.find(anchor => anchor.index > i);
    if (lower && upper) {
      const span = (upper.marker.elevation - lower.marker.elevation) / (upper.index - lower.index);
      return lower.marker.elevation + (i - lower.index) * span;
    }
    const nearest = lower ?? upper;
    return nearest ? nearest.marker.elevation + (i - nearest.index) * 14 : i * 14;
  };
  const base = position(0), rounded = (n: number) => Math.round(n * 1000) / 1000;
  if (!at.has(0) && anchors.length) warnings.push(`${levelName(levels[0])}'s elevation was not read. The model uses an estimated base elevation.`);
  let assumed = 0;
  for (const [index, level] of levels.entries()) {
    const here = at.get(index), next = at.get(index + 1);
    if (!here || !next) assumed++;
    elevations.set(level, rounded(position(index) - base));
    heights.set(level, rounded(position(index + 1) - position(index)));
    vertical.set(level, { basis: here && next ? here.source && next.source ? "printed" : "image" : "estimated", datum: here?.source, upper: next?.source });
  }
  if (assumed) warnings.push(`${assumed} floor-to-floor height${assumed === 1 ? " was" : "s were"} not read. Missing spans between datums are divided evenly; outside them each level uses 14 ft.`);
  return { elevations, heights, vertical, warnings };
}

/**
 * One elevation per level from several readings of the same section sheet (the client reads it in
 * tiles so small print is legible; `weights` lets a close-up re-read count more). Each level keeps the
 * value with the most votes (within 0.5 ft); a level whose two best values are within one vote is
 * `disputed`, with where it was read, so the client can read it again close up.
 * Then the set has to make sense, lowest first: each marker 7 to 40 ft per level above the one below
 * (a roof level at least 2 ft). While a pair doesn't fit, its less supported marker is dropped (on a
 * tie, the one that fits fewer of the others) and the warnings say so: a wrong height is worse than
 * the 14 ft default, which levelHeights reports.
 */
export function consensusMarkers(readings: Marker[][], weights: number[] = []): { markers: (Marker & { votes: number })[]; disputed: { name: string; reading: number; at: Point }[]; warnings: string[] } {
  const groups = new Map<number, { name: string; votes: { value: number; weight: number; reading: number; at?: Point }[] }>();
  readings.forEach((reading, r) => {
    const seen = new Set<string>();
    for (const m of reading) {
      const key = markerKey(m.name), id = `${key}|${m.elevation}`;
      if (key === null || !Number.isFinite(m.elevation) || seen.has(id)) continue;
      seen.add(id);
      const group = groups.get(key) ?? { name: m.name.toUpperCase(), votes: [] };
      group.votes.push({ value: m.elevation, weight: weights[r] ?? 1, reading: r, at: m.at });
      groups.set(key, group);
    }
  });
  type Pick = { key: number; name: string; elevation: number; votes: number };
  const disputed: { name: string; reading: number; at: Point }[] = [];
  let picked: Pick[] = [...groups].map(([key, { name, votes }]) => {
    const clusters = votes.map(v => ({ v: v.value, votes: votes.filter(w => Math.abs(w.value - v.value) <= 0.5).reduce((s, w) => s + w.weight, 0) }))
      .sort((a, b) => b.votes - a.votes || a.v - b.v);
    const best = clusters[0], rival = clusters.find(c => Math.abs(c.v - best.v) > 0.5);
    const where = votes.find(v => v.at);
    if (rival && best.votes - rival.votes <= 1 && where?.at) disputed.push({ name, reading: where.reading, at: where.at });
    return { key, name, elevation: best.v, votes: best.votes };
  }).sort((a, b) => a.key - b.key);
  const fits = (x: Pick, y: Pick) => {
    const [lower, upper] = x.key < y.key ? [x, y] : [y, x];
    const rise = upper.elevation - lower.elevation, levels = Number.isFinite(upper.key) ? upper.key - lower.key : 1;
    return rise >= (/ROOF|PARAPET|PENTHOUSE/i.test(upper.name) ? 2 : 7 * levels) && rise <= 40 * levels;
  };
  const warnings: string[] = [];
  for (;;) {
    const i = picked.findIndex((m, n) => n > 0 && !fits(picked[n - 1], m));
    if (i < 0) break;
    const [a, b] = [picked[i - 1], picked[i]];
    const support = (m: Pick) => picked.filter(o => o !== m && fits(o, m)).length;
    const drop = a.votes !== b.votes ? (a.votes < b.votes ? a : b) : support(a) < support(b) ? a : b;
    warnings.push(`${drop.name} read as ${drop.elevation} ft doesn't fit the other level markers and was not used.`);
    picked = picked.filter(m => m !== drop);
  }
  return { markers: picked.map(({ name, elevation, votes }) => ({ name, elevation, votes })), disputed, warnings };
}

export function levelName(level: number): string {
  if (level < 0) return "Basement B" + -level;
  return level === 0 ? "Basement" : `Level ${String(level).padStart(2, "0")}`;
}

/** Moves one outline point (a correction); the result keeps every other value. */
export function moveOutlinePoint(model: SchematicModel, levelId: string, index: number, to: Point, areaIndex = 0): SchematicModel {
  if (!to.every(Number.isFinite)) return model;
  return { ...model, levels: model.levels.map(level => {
    if (level.id !== levelId) return level;
    const area = level.planAreas?.[areaIndex];
    const outline = areaIndex ? area?.outline : level.outline;
    if (!outline?.[index]) return level;
    const moved = outline.map((point, i) => i === index ? to : point);
    if (!areaIndex) return { ...level, outline: moved };
    return { ...level, planAreas: level.planAreas?.map((area, i) => i === areaIndex ? { ...area, outline: moved } : area) };
  }) };
}

/** Sets a level's floor-to-floor height and moves the levels above it. */
/**
 * Gives every wall on a level that no tag typed the estimator's type (typical partitions are usually not
 * tagged; a general note covers them). Tagged walls keep theirs. A blank type clears what this set.
 */
export function setUntaggedWallType(model: SchematicModel, levelId: string, type: string): SchematicModel {
  const t = type.trim().toUpperCase().replace(/\s+/g, "").slice(0, 16);
  return { ...model, levels: model.levels.map(l => l.id !== levelId || !l.walls ? l : {
    ...l, walls: l.walls.map(w => w.edited || (w.type && !w.typeSet) ? w : { ...w, type: t || null, typeSet: !!t }),
  }) };
}

const editLevel = (model: SchematicModel, levelId: string, edit: (l: SchematicLevel) => SchematicLevel): SchematicModel => {
  if (!model.levels.some(l => l.id === levelId)) throw new Error("That level is no longer in the model.");
  return { ...model, levels: model.levels.map(l => l.id === levelId ? edit(l) : l) };
};

/** The estimator's correction of one wall: its type (blank = untyped), or that it is not a wall at all (kept, so it can be restored). */
export function editWall(model: SchematicModel, levelId: string, index: number, change: { type?: string; excluded?: boolean }): SchematicModel {
  return editLevel(model, levelId, l => {
    if (!l.walls?.[index]) throw new Error("That wall is no longer in the model.");
    const t = change.type === undefined ? undefined : change.type.trim().toUpperCase().replace(/\s+/g, "").slice(0, 16);
    return { ...l, walls: l.walls.map((w, i) => i !== index ? w : {
      ...w, ...(t !== undefined ? { type: t || null, typeSet: false, tagRead: undefined, tagReview: undefined, edited: true } : {}), ...(change.excluded !== undefined ? { excluded: change.excluded, outsidePlan: undefined } : {}),
    }) };
  });
}

/** The estimator's correction of one door's number (blank = none). */
export function editDoorNumber(model: SchematicModel, levelId: string, index: number, number: string): SchematicModel {
  return editLevel(model, levelId, l => {
    if (!l.doors?.[index]) throw new Error("That door is no longer in the model.");
    const n = number.trim().toUpperCase().slice(0, 12);
    return { ...l, doors: l.doors.map((d, i) => i === index && d.number !== (n || null) ? { ...d, number: n || null, scheduledSize: undefined } : d) };
  });
}

/** The estimator's correction of one glass run: its type, or that it is not glass. */
export function editGlazing(model: SchematicModel, levelId: string, index: number, change: { type?: string; excluded?: boolean }): SchematicModel {
  return editLevel(model, levelId, l => {
    if (!l.glazing?.[index]) throw new Error("That glass is no longer in the model.");
    const t = change.type === undefined ? undefined : change.type.trim().toUpperCase().replace(/\s+/g, "").slice(0, 16);
    return { ...l, glazing: l.glazing.map((g, i) => i !== index ? g : { ...g, ...(t !== undefined && g.type !== (t || null) ? { type: t || null, elevationDetail: undefined, dimensions: undefined } : {}), ...(change.excluded !== undefined ? { excluded: change.excluded, outsidePlan: undefined } : {}) }) };
  });
}

/** The estimator's correction of one operable partition or guardrail: that it isn't one (kept, so it can be restored). */
export function editPartition(model: SchematicModel, levelId: string, index: number, excluded: boolean): SchematicModel {
  return editLevel(model, levelId, l => {
    if (!l.partitions?.[index]) throw new Error("That partition is no longer in the model.");
    return { ...l, partitions: l.partitions.map((p, i) => i === index ? { ...p, excluded, outsidePlan: undefined } : p) };
  });
}

/** The estimator's correction of one column: that it isn't one (kept, so it can be restored). */
export function editColumn(model: SchematicModel, levelId: string, index: number, excluded: boolean): SchematicModel {
  return editLevel(model, levelId, l => {
    if (!l.columns?.[index]) throw new Error("That column is no longer in the model.");
    return { ...l, columns: l.columns.map((c, i) => i === index ? { ...c, excluded, outsidePlan: undefined } : c) };
  });
}

/** The estimator's correction of one stair: that it isn't one (kept, so it can be restored). */
export function editStair(model: SchematicModel, levelId: string, index: number, excluded: boolean): SchematicModel {
  return editLevel(model, levelId, l => {
    if (!l.stairs?.[index]) throw new Error("That stair is no longer in the model.");
    return { ...l, stairs: l.stairs.map((s, i) => i === index ? { ...s, excluded, outsidePlan: undefined } : s) };
  });
}

/** How far a level's stairs rise: from the floor of the level below it to its own; null for the lowest level. */
export function stairRise(model: SchematicModel, level: SchematicLevel): number | null {
  const below = model.levels.filter(l => l.order < level.order).sort((p, q) => q.order - p.order)[0];
  return below ? Math.round((level.elevation - below.elevation) * 1000) / 1000 : null;
}

/**
 * The estimator's correction of a space's floor: open to the level below (no floor, not counted in the floor area), or
 * given its floor back. Openings are points, as read from the plan's X; opening a space adds a point inside it, giving it
 * a floor removes every opening inside it, the plan's own included. Not for the lowest level, which has nothing below it.
 */
export function setOpenToBelow(model: SchematicModel, levelId: string, space: Pick<Room, "outline" | "holes" | "at">, open: boolean): SchematicModel {
  return editLevel(model, levelId, l => {
    if (l.order === Math.min(...model.levels.map(m => m.order))) throw new Error("The lowest level has no level below it.");
    const kept = (l.openings ?? []).filter(p => !insideRoom(p, space));
    return { ...l, openings: open ? [...kept, roomLabelPoint(space, space.at)] : kept };
  });
}

/** The walls that count: everything read from the plan except what the estimator marked not a wall. */
export const keptWalls = (level: SchematicLevel) => (level.walls ?? []).filter(w => !w.excluded);

/** The longest wall of a type on a level (its index in level.walls, "Untagged" for walls without one), to open in 3D; -1 when none. */
export function longestWallOfType(level: SchematicLevel, type: string): number {
  let best = -1, longest = -1;
  (level.walls ?? []).forEach((w, i) => {
    const length = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    if (!w.excluded && (w.type ?? "Untagged") === type && length > longest) { best = i; longest = length; }
  });
  return best;
}

/** The partition types read again from their sheet (now with each type's layers), in place of those read at build. Walls keep their types. */
/** The facade read from the exterior elevations, put on the model (or taken off with null). */
export function setFacade(model: SchematicModel, facade: FacadeReading | null): SchematicModel {
  const { facade: _old, ...rest } = model;
  return facade ? { ...rest, facade } : rest;
}

export function setPartitionTypes(model: SchematicModel, partitionTypes: PartitionType[], partitionSheet: string): SchematicModel {
  if (!partitionTypes.length) throw new Error(`No wall types were read on ${partitionSheet}.`);
  return { ...model, partitionTypes, partitionSheet };
}

export function setLevelHeight(model: SchematicModel, levelId: string, height: number): SchematicModel {
  if (!(Number.isFinite(height) && height >= 6 && height <= 60)) throw new Error("Use a floor-to-floor height between 6 and 60 ft.");
  const index = model.levels.findIndex(level => level.id === levelId);
  if (index < 0 || model.levels[index].height === height) return model;
  const delta = height - model.levels[index].height;
  return { ...model, levels: model.levels.map((level, i) => {
    if (i < index) return level;
    if (i === index) return { ...level, height, vertical: { basis: "adjusted", datum: level.vertical?.datum } };
    return { ...level, elevation: Math.round((level.elevation + delta) * 1000) / 1000, vertical: { basis: "adjusted" } };
  }) };
}

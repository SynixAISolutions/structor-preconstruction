// Facade materials read from a project's exterior elevations (Marcel, 4 Dec 2026, item 4: "Exterior Model ... with the
// facade finishes", taken from the exterior elevations and their legend: precast, fiber cement, EIFS, CMU, windows,
// railings, the mechanical screen wall). lib/facade-reading-client reads them; app/ui/schematic-exterior shows them on the
// model's outside walls. Every area comes from the elevation drawing itself (lib/facade-regions): nothing is drawn by
// hand. Pure: no browser or AI calls here.

import type { PlanSource, Point } from "./schematic-model";

/** What a material is, for its colour in 3D and its group in the list. Read from its name, never guessed from a picture. */
export type FacadeKind = "brick" | "precast" | "stone" | "cmu" | "concrete" | "eifs" | "fiber-cement" | "metal" | "copper" | "wood"
  | "glass" | "spandrel" | "railing" | "screen" | "louver" | "door" | "other";

/** One facade material as the drawings name it: a legend entry (2626's PCP, EFS, MTL1) or a note (Project 1's brick). */
export type FacadeMaterial = {
  /** The legend tag when it has one (PCP, W1), else the note's words: the key areas refer to. */
  id: string;
  name: string;
  tag?: string;
  /** More of the legend or the note: product, colour, bond ("KEBONY CLICKIN CLADDING SYSTEM 1X6 ..."). */
  note?: string;
  kind: FacadeKind;
  source: PlanSource;
};

/** One exterior elevation view, read: where it is, how it lines up with the model, and its material areas. */
export type FacadeElevation = {
  title: string;
  /** The way the facade faces, in plan degrees: 0 north (up on the plans), 90 east, 180 south, 270 west. */
  facing: number;
  /** "NORTH ANGLED ELEVATION": looks square onto a wing that isn't square to north; its facing comes from the plan. */
  angled: boolean;
  source: PlanSource;
  /** The view on its sheet as page fractions [x, y, width, height]. */
  view: [number, number, number, number];
  /** Printed scale, feet per inch. */
  feetPerInch: number;
  /** The view's size in feet; x runs right from its left edge. */
  width: number; height: number;
  /** The model elevation (feet) at the view's top edge: heights come from its level lines. */
  top: number;
  /** The building's left and right ends in the view, feet from its left edge. */
  building: [number, number];
  /** The material grid over the view: `cell` feet square, rows from the top, runs of material indices (lib encodeGrid). */
  cell: number; cols: number; rows: number; runs: string;
  /** Square feet of each material measured on this elevation (as drawn: an angled wing shows foreshortened here). */
  areas: { material: string; sf: number }[];
  /** The level lines read on it, as evidence of the heights. */
  levels: { name: string; elevation: number }[];
  /** How the areas were named: tags, notes, matching a named area's hatch or band, matching a legend swatch, and not named. */
  named: { tags: number; notes: number; hatch: number; legend?: number; unnamed: number };
};

/** A window, storefront or louver type's size from its schedule or legend sheet (lib/facade-window-types). */
export type OpeningType = { tag: string; width: number; height: number; widthLabel: string; heightLabel: string; source: PlanSource };

export type FacadeReading = {
  elevations: FacadeElevation[]; materials: FacadeMaterial[]; readAt: string; warnings: string[]; cost?: number;
  /** Sizes of the opening types the tags name, from the window schedule or legend sheets. Readings before 5 Dec have none. */
  openingTypes?: OpeningType[];
};

const has = (name: string, pattern: RegExp) => pattern.test(name);

/** A material's kind from its name or note. The first rule that matches wins, so "GLASS RAILING" is a railing. */
export function materialKind(text: string): FacadeKind {
  const t = text.toUpperCase();
  if (has(t, /\bRAIL(?:ING)?S?\b|GUARD ?RAIL|HANDRAIL|BALUSTRADE|PICKET/)) return "railing";
  if (has(t, /SCREEN\s*WALL|MECH(?:ANICAL|\.)?\s+SCREEN|EQUIPMENT\s+SCREEN|\bSCREEN\b/)) return "screen";
  if (has(t, /LOUVER|LOUVRE/)) return "louver";
  if (has(t, /SPANDREL/)) return "spandrel";
  if (has(t, /STOREFRONT|CURTAIN\s*WALL|WINDOW|GLAZ|\bGLASS\b|^W\d+(?:\.\d+)?[A-Z]?$/)) return "glass";
  if (has(t, /\bDOORS?\b|OVERHEAD|COILING/)) return "door";
  if (has(t, /EIFS|EXTERIOR INSULATION AND FINISH/)) return "eifs";
  if (has(t, /FIBER\s*CEMENT|FIBRE\s*CEMENT|HARDIE|CEMENTITIOUS\s+PANEL/)) return "fiber-cement";
  if (has(t, /\bCMU\b|CONCRETE MASONRY|MASONRY UNIT|\bBLOCK\b/)) return "cmu";
  if (has(t, /PRECAST/)) return "precast";
  if (has(t, /CAST\s*STONE|\bSTONE\b|LIMESTONE|GRANITE|MARBLE/)) return "stone";
  if (has(t, /BRICK|FLEMISH|RUNNING BOND|SOLDIER COURSE|MASONRY VENEER/)) return "brick";
  if (has(t, /COPPER/)) return "copper";
  if (has(t, /METAL|ALUMINUM|ALUMINIUM|\bACM\b|ZINC|STEEL|STANDING SEAM|FLAT[- ]LOCK|COPING|PANEL SYSTEM/)) return "metal";
  if (has(t, /WOOD|TIMBER|CEDAR|KEBONY|SIDING/)) return "wood";
  if (has(t, /CONCRETE|\bCIP\b|PARGING|STUCCO|PLASTER/)) return "concrete";
  return "other";
}

/** Colour in 3D, by kind: plain material colours, not the drawing's. */
export const KIND_COLORS: Record<FacadeKind, string> = {
  brick: "#9b4f37", precast: "#d9d3c5", stone: "#d8ccb0", cmu: "#b5afa4", concrete: "#c6c1b5", eifs: "#e7dfcd",
  "fiber-cement": "#7f8b8f", metal: "#8e969c", copper: "#b87a4b", wood: "#9b6c44", glass: "#7ea7c2", spandrel: "#4f6577",
  railing: "#2f3336", screen: "#6c7378", louver: "#7a848b", door: "#6a6a6a", other: "#bab4a9",
};

export const KIND_LABELS: Record<FacadeKind, string> = {
  brick: "Brick", precast: "Precast concrete", stone: "Stone", cmu: "Concrete masonry", concrete: "Concrete", eifs: "EIFS",
  "fiber-cement": "Fiber cement", metal: "Metal", copper: "Copper", wood: "Wood", glass: "Glazing", spandrel: "Spandrel glass",
  railing: "Railing", screen: "Screen wall", louver: "Louver", door: "Door", other: "Other",
};

/** Two materials of one kind get slightly different shades (brick running bond and Flemish bond), in list order. */
export function materialColor(material: FacadeMaterial, materials: FacadeMaterial[]): string {
  const same = materials.filter(m => m.kind === material.kind);
  const base = KIND_COLORS[material.kind], index = same.indexOf(material);
  if (index <= 0) return base;
  const n = parseInt(base.slice(1), 16), shift = index % 2 ? 1 + .14 * Math.ceil(index / 2) : 1 - .12 * Math.ceil(index / 2);
  const channel = (c: number) => Math.max(0, Math.min(255, Math.round(c * shift)));
  return "#" + [n >> 16, (n >> 8) & 255, n & 255].map(channel).map(c => c.toString(16).padStart(2, "0")).join("");
}

/** A note's words to show: upper case, single spaces, without "TYP." and trailing punctuation ("CAST STONE, TYP." is CAST STONE). */
export const materialName = (text: string) => text.toUpperCase().replace(/\s+/g, " ").replace(/[,;]?\s*\bTYP(?:ICAL)?\.?(?=\s|,|$)/g, "").replace(/[\s,.;:-]+$/, "").trim();
/** The same words as a key, punctuation aside, so "BRICK, RUNNING BOND" on one view and "BRICK RUNNING BOND" on another are one. */
export const materialKey = (text: string) => materialName(text).replace(/[^A-Z0-9/&]+/g, " ").replace(/\s+/g, " ").trim();

type SheetRow = { sheet: string; title: string; discipline: string };
const NOT_EXTERIOR = /INTERIOR|DEMOLITION|DEMO\b|ELEVATOR|SHEAR\s*WALL|TECHNOLOGY|CASEWORK|MILLWORK|TOILET|BATH|KITCHEN|UNIT\b|STAIR|DOOR|FRAME|WINDOW\s+(?:TYPES|ELEVATIONS)|STOREFRONT\s+(?:TYPES|ELEVATIONS)|CURTAIN\s*WALL\s+(?:TYPES|ELEVATIONS)|SIGNAGE|EQUIPMENT|PANELBOARD|RISER|FENCE|GATE|RETAINING|SITE\s+WALL|LOBBY|CORRIDOR|ROOM/i;

/**
 * The register's exterior elevation sheets: architectural titles that say ELEVATION and nothing interior. "EXTERIOR
 * ELEVATIONS", "BUILDING ELEVATIONS", "NORTH ELEVATION", "WEST ANGLED ELEVATION" and "EXTERIOR ELEVATIONS - COURTYARD" are
 * in; interior, demolition, elevator, shear-wall and enlarged room elevations are out.
 */
export function exteriorElevationSheets<T extends SheetRow>(register: T[]): T[] {
  return register.filter(row => row.discipline === "Architectural" && /\bELEVATIONS?\b/i.test(row.title) && !NOT_EXTERIOR.test(row.title) &&
    (/EXTERIOR|BUILDING|\b(?:NORTH|SOUTH|EAST|WEST)\b|COURTYARD|FACADE/i.test(row.title) || /^\s*ELEVATIONS?\s*$/i.test(row.title)));
}

const COMPASS: Record<string, number> = { NORTH: 0, EAST: 90, SOUTH: 180, WEST: 270 };

/**
 * The way a view's facade faces, from its title: "NORTH ELEVATION" 0, "SOUTH ELEVATION - EAST" 180 (the south face's east
 * end), "NORTHEAST ELEVATION" 45. The first compass word names the face; a second after a dash only says which part.
 * Null when the title names no direction. `angled` when it says ANGLED: its true facing comes from the plan.
 */
export function elevationFacing(title: string): { facing: number; angled: boolean } | null {
  const t = title.toUpperCase();
  const angled = /\bANGLED?\b|\bSKEW/.test(t);
  const head = t.split(/\s+[-–—]\s+|\s*\(|,/)[0];
  const pair = /\b(NORTH|SOUTH)\s*-?\s*(EAST|WEST)\b/.exec(head);
  if (pair) {
    const a = COMPASS[pair[1]], b = COMPASS[pair[2]];
    return { facing: a === 0 && b === 270 ? 315 : (a + b) / 2, angled };
  }
  const word = /\b(NORTH|SOUTH|EAST|WEST)\b/.exec(head) ?? /\b(NORTH|SOUTH|EAST|WEST)\b/.exec(t);
  return word ? { facing: COMPASS[word[1]], angled } : null;
}

/** Outward direction of a facing, in plan coordinates (x right, y down the sheet, north up). */
export const facingNormal = (facing: number): Point => [Math.sin(facing * Math.PI / 180), -Math.cos(facing * Math.PI / 180)];
/** The viewer's right hand, standing in front of the facade looking at it: an elevation's x runs this way. */
export const facingRight = (facing: number): Point => { const [nx, ny] = facingNormal(facing); return [ny, -nx]; };
/** The facing of an outward normal, degrees 0 to 360. */
export const normalFacing = ([nx, ny]: Point) => ((Math.atan2(nx, -ny) * 180 / Math.PI) + 360) % 360;
export const angleBetween = (a: number, b: number) => { const d = Math.abs(((a - b) % 360 + 360) % 360); return d > 180 ? 360 - d : d; };

/** Where plan points fall across an elevation that faces `facing`: their smallest and largest position along its x. */
export function planSpan(points: Point[], facing: number): [number, number] {
  const [rx, ry] = facingRight(facing);
  let lo = Infinity, hi = -Infinity;
  for (const [x, y] of points) { const u = x * rx + y * ry; if (u < lo) lo = u; if (u > hi) hi = u; }
  return [lo, hi];
}

/**
 * A plan point's place across an elevation, in feet from the view's left edge: the building's ends on the plan (`span`)
 * are laid on its ends on the elevation, so a footprint a few feet off still meets the facade's corners. The stretch is
 * held between 0.8 and 1.25; beyond that the elevation and plan don't describe the same faces.
 */
export function elevationX(point: Point, facing: number, span: [number, number], building: [number, number]): number {
  const [rx, ry] = facingRight(facing), u = point[0] * rx + point[1] * ry;
  const planWidth = span[1] - span[0], drawn = building[1] - building[0];
  const stretch = planWidth > 1 ? Math.max(.8, Math.min(1.25, drawn / planWidth)) : 1;
  return building[0] + (u - span[0]) * stretch;
}

/** Run-length text of a material grid, a row per line: "index*count" runs joined by commas (-1 is no material). */
export function encodeGrid(cells: Int16Array, cols: number, rows: number): string {
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) {
    const runs: string[] = [];
    let value = cells[r * cols], count = 0;
    for (let c = 0; c <= cols; c++) {
      const v = c < cols ? cells[r * cols + c] : NaN;
      if (v === value) { count++; continue; }
      runs.push(count === 1 ? String(value) : `${value}*${count}`);
      value = v; count = 1;
    }
    lines.push(runs.join(","));
  }
  return lines.join(";");
}

export function decodeGrid(runs: string, cols: number, rows: number): Int16Array {
  const cells = new Int16Array(cols * rows).fill(-1);
  runs.split(";").slice(0, rows).forEach((line, r) => {
    let c = 0;
    for (const run of line ? line.split(",") : []) {
      const [value, count = "1"] = run.split("*");
      const v = Number(value), n = Number(count);
      if (!Number.isFinite(v) || !Number.isFinite(n)) continue;
      for (let k = 0; k < n && c < cols; k++) cells[r * cols + c++] = v;
    }
  });
  return cells;
}

const decoded = new WeakMap<FacadeElevation, Int16Array>();
/** The material index at a point of an elevation (x feet from its left edge, z model elevation), or -1. */
export function materialAt(elevation: FacadeElevation, x: number, z: number): number {
  let cells = decoded.get(elevation);
  if (!cells) { cells = decodeGrid(elevation.runs, elevation.cols, elevation.rows); decoded.set(elevation, cells); }
  const c = Math.floor(x / elevation.cell), r = Math.floor((elevation.top - z) / elevation.cell);
  if (c < 0 || r < 0 || c >= elevation.cols || r >= elevation.rows) return -1;
  return cells[r * elevation.cols + c];
}

/** One outside face of the model: an edge of a level's footprint, from its floor to the floor above. */
export type FacadeFace = { level: string; a: Point; b: Point; facing: number; base: number; top: number };

/**
 * The outside faces of every level: each footprint edge 1 ft or longer, facing outward (the footprint is walked either way
 * round; its signed area says which side is out). `levels` give their footprints in plan feet and their floor and height.
 */
export function facadeFaces(levels: { id: string; elevation: number; height: number; outlines: Point[][] }[]): FacadeFace[] {
  return levels.flatMap(level => level.outlines.flatMap(outline => {
    if (outline.length < 3) return [];
    const signed = outline.reduce((s, [x, y], i) => { const [nx, ny] = outline[(i + 1) % outline.length]; return s + x * ny - nx * y; }, 0);
    return outline.flatMap((a, i) => {
      const b = outline[(i + 1) % outline.length], dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
      if (length < 1) return [];
      // y runs down the sheet: a positive signed area walks clockwise as seen, so outward is to the left of travel.
      const normal: Point = signed > 0 ? [dy / length, -dx / length] : [-dy / length, dx / length];
      return [{ level: level.id, a, b, facing: normalFacing(normal), base: level.elevation, top: level.elevation + level.height }];
    });
  }));
}

/** The compass word after a dash in a title ("EAST ELEVATION - SOUTH"): the part of that side the view shows. */
function partOfSide(title: string): number | null {
  const tail = /\s[-–—]\s*(NORTH|SOUTH|EAST|WEST)\b/i.exec(title);
  return tail ? COMPASS[tail[1].toUpperCase()] : null;
}

export type FaceView = { elevation: number; facing: number; span: [number, number] };

/**
 * Which elevation shows each face, and how the face lines up on it.
 * - A face more than 12° off every square direction goes to the angled view named nearest it (2626's "NORTH ANGLED
 *   ELEVATION"), with the face's own facing: an angled elevation looks square onto its wing.
 * - Otherwise the square view nearest within 45°. Two views of one side ("EAST ELEVATION - NORTH" and "- SOUTH" on Project
 *   1's A4.1) share its faces along the side in the order their titles name, in proportion to their drawn widths.
 * Each view's faces then give its plan span, laid onto the building's ends as drawn (elevationX).
 */
export function assignFaces(faces: FacadeFace[], elevations: FacadeElevation[]): (FaceView | null)[] {
  const choice = faces.map(face => {
    if (!outerElevations(elevations).length) return null;
    const offSquare = Math.min(...[0, 90, 180, 270].map(d => angleBetween(face.facing, d)));
    if (offSquare > 12) {
      const angled = elevations.map((e, i) => ({ e, i })).filter(({ e }) => e.angled && !INNER.test(e.title))
        .sort((p, q) => angleBetween(p.e.facing, face.facing) - angleBetween(q.e.facing, face.facing))[0];
      if (angled && angleBetween(angled.e.facing, face.facing) <= 67.5) return { group: `a${angled.i}`, views: [angled.i], facing: face.facing };
    }
    const square = elevations.map((e, i) => ({ e, i })).filter(({ e }) => !e.angled && !INNER.test(e.title) && angleBetween(e.facing, face.facing) <= 45);
    if (!square.length) return null;
    const best = Math.min(...square.map(({ e }) => angleBetween(e.facing, face.facing)));
    const side = square.filter(({ e }) => angleBetween(e.facing, face.facing) === best);
    return { group: `s${side[0].e.facing}`, views: side.map(s => s.i), facing: side[0].e.facing };
  });
  const result: (FaceView | null)[] = faces.map(() => null);
  const groups = new Map<string, number[]>();
  choice.forEach((c, i) => { if (c) groups.set(c.group, [...(groups.get(c.group) ?? []), i]); });
  for (const members of groups.values()) {
    const { views, facing } = choice[members[0]]!;
    const angledGroup = elevations[views[0]].angled;
    // An angled view's faces each have their own facing; the group's x runs along the view's average.
    const groupFacing = angledGroup ? meanFacing(members.map(i => faces[i].facing)) : facing;
    const [rx, ry] = facingRight(groupFacing);
    const along = (i: number) => ((faces[i].a[0] + faces[i].b[0]) / 2) * rx + ((faces[i].a[1] + faces[i].b[1]) / 2) * ry;
    let parts: { view: number; members: number[] }[];
    if (views.length === 1) parts = [{ view: views[0], members }];
    else {
      // Order the views by where their titles put them along the side, then cut the faces in proportion to drawn widths.
      const ordered = [...views].sort((p, q) => sideOrder(elevations[p], groupFacing) - sideOrder(elevations[q], groupFacing));
      const sorted = [...members].sort((p, q) => along(p) - along(q));
      const lo = along(sorted[0]), hi = along(sorted[sorted.length - 1]);
      const widths = ordered.map(v => Math.max(1, elevations[v].building[1] - elevations[v].building[0]));
      const total = widths.reduce((s, w) => s + w, 0);
      let start = 0;
      parts = ordered.map((view, k) => {
        const from = lo + (hi - lo) * start / total, to = lo + (hi - lo) * (start + widths[k]) / total;
        start += widths[k];
        return { view, members: sorted.filter(i => along(i) >= from - 1e-6 && (k === ordered.length - 1 || along(i) < to)) };
      });
    }
    for (const part of parts) {
      if (!part.members.length) continue;
      const span = planSpan(part.members.flatMap(i => [faces[i].a, faces[i].b]), groupFacing);
      for (const i of part.members) result[i] = { elevation: part.view, facing: groupFacing, span };
    }
  }
  return result;
}

/**
 * Views of an inner court ("COURTYARD WEST ELEVATION", Project 1's A4.2) face into a yard the model's outline doesn't hold:
 * their materials are listed, but they aren't laid on the outside faces.
 */
const INNER = /COURT\s*YARD|\bCOURT\b|ATRIUM|LIGHT\s*WELL/i;
const outerElevations = (elevations: FacadeElevation[]) => elevations.filter(e => !INNER.test(e.title));

/** Where a partial view sits along its side, for ordering: the part its title names, measured along the viewer's right. */
function sideOrder(elevation: FacadeElevation, facing: number): number {
  const part = partOfSide(elevation.title);
  if (part === null) return 0;
  const [px, py] = facingNormal(part), [rx, ry] = facingRight(facing);
  return px * rx + py * ry;
}

/** The mean of directions in degrees (on the circle). */
export function meanFacing(facings: number[]): number {
  const x = facings.reduce((s, f) => s + Math.sin(f * Math.PI / 180), 0), y = facings.reduce((s, f) => s + Math.cos(f * Math.PI / 180), 0);
  return ((Math.atan2(x, y) * 180 / Math.PI) + 360) % 360;
}

/** Each material's area over every elevation, largest first. Measured as drawn on the elevations. */
export function facadeTotals(reading: FacadeReading): { material: FacadeMaterial; sf: number; elevations: { title: string; sheet: string; sf: number }[] }[] {
  return reading.materials.map(material => {
    const elevations = reading.elevations.flatMap(e => {
      const sf = e.areas.find(a => a.material === material.id)?.sf ?? 0;
      return sf > 0 ? [{ title: e.title, sheet: e.source.sheet, sf }] : [];
    });
    return { material, sf: elevations.reduce((sum, e) => sum + e.sf, 0), elevations };
  }).filter(row => row.sf > 0).sort((a, b) => b.sf - a.sf);
}

/**
 * Views' boxes on one sheet ([x0, y0, x1, y1], page fractions) trimmed so none overlaps another: the AI's boxes are
 * approximate, and Project 1's A4.1 packs six elevations close, so one view's box can take in its neighbour's notes and
 * ends. Two boxes that overlap are cut at the middle of the overlap, across the way they sit side by side (the shallower
 * overlap).
 */
export function separateViews(boxes: [number, number, number, number][]): [number, number, number, number][] {
  const out = boxes.map(b => [...b] as [number, number, number, number]);
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    const a = out[i], b = out[j];
    const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    if (ox <= 0 || oy <= 0) continue;
    const across = ox / Math.min(a[2] - a[0], b[2] - b[0]) <= oy / Math.min(a[3] - a[1], b[3] - b[1]);
    if (across) {
      const cut = (Math.max(a[0], b[0]) + Math.min(a[2], b[2])) / 2;
      if ((a[0] + a[2]) / 2 <= (b[0] + b[2]) / 2) { a[2] = Math.min(a[2], cut); b[0] = Math.max(b[0], cut); }
      else { b[2] = Math.min(b[2], cut); a[0] = Math.max(a[0], cut); }
    } else {
      const cut = (Math.max(a[1], b[1]) + Math.min(a[3], b[3])) / 2;
      if ((a[1] + a[3]) / 2 <= (b[1] + b[3]) / 2) { a[3] = Math.min(a[3], cut); b[1] = Math.max(b[1], cut); }
      else { b[3] = Math.min(b[3], cut); a[1] = Math.max(a[1], cut); }
    }
  }
  return out;
}

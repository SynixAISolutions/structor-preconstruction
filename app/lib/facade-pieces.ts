// Windows, doors, louvers, railings and screen walls as pieces (Marcel, 4 Dec 2026, item 4: "windows (W1…), railings and
// the mechanical screen wall"). Each piece is one connected area of its material on an elevation's material grid
// (lib/facade-materials), so it comes from the drawing's own lines like the cladding does: a W1 window is the area its W1
// tag names, a storefront the run its note names. Pieces are counted once, on the face of the model their elevation shows
// (a wing drawn foreshortened on a square elevation is counted on its own angled view instead); courtyard views, which
// the model's outline doesn't hold, are counted as drawn. Pure.

import { decodeGrid, elevationX, type FacadeElevation, type FacadeKind, type FacadeMaterial, type FacadeReading, type FaceView, type OpeningType } from "./facade-materials";
import { typeKey } from "./facade-window-types";
import type { Point } from "./schematic-model";

export type PieceKind = "opening" | "railing" | "screen";

/** Which materials are pieces rather than cladding: openings in the wall, and what stands in front of it or on the roof. */
export const PIECE_KIND: Partial<Record<FacadeKind, PieceKind>> = {
  glass: "opening", spandrel: "opening", door: "opening", louver: "opening", railing: "railing", screen: "screen",
};

export const pieceKind = (material: FacadeMaterial | undefined): PieceKind | null => material ? PIECE_KIND[material.kind] ?? null : null;

/** A rectangle on an elevation: `x` feet from its view's left edge, `z` model elevations (bottom, top). */
export type PieceRect = { x: [number, number]; z: [number, number] };

/**
 * One piece as drawn: its box on its elevation, the rectangles that make up its shape (one for a plain window; an L-shaped
 * area gives two), and its square feet as drawn.
 */
export type FacadePiece = PieceRect & { id: string; material: number; kind: PieceKind; elevation: number; rects: PieceRect[]; sf: number };

/** Smallest piece kept, so a sliver of glass between two areas isn't a window: square feet, and its shorter side in feet. */
const MIN_SF: Record<PieceKind, number> = { opening: 3, railing: 2, screen: 4 };
const MIN_SIDE = 1;

/** The pieces drawn on one elevation: each 4-connected area of one piece material on its grid. */
export function elevationPieces(elevation: FacadeElevation, index: number, materials: FacadeMaterial[]): FacadePiece[] {
  const { cols, rows, cell } = elevation, cells = decodeGrid(elevation.runs, cols, rows), seen = new Int32Array(cols * rows).fill(-1);
  const pieces: FacadePiece[] = [], stack: number[] = [];
  const z = (r: number) => elevation.top - r * cell;
  for (let start = 0; start < cells.length; start++) {
    const material = cells[start], kind = material >= 0 ? pieceKind(materials[material]) : null;
    if (seen[start] >= 0 || !kind) continue;
    let count = 0, c0 = cols, c1 = -1, r0 = rows, r1 = -1;
    stack.push(start); seen[start] = start;
    while (stack.length) {
      const i = stack.pop()!, r = Math.floor(i / cols), c = i - r * cols;
      count++; if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r;
      for (const j of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, r > 0 ? i - cols : -1, r < rows - 1 ? i + cols : -1]) {
        if (j >= 0 && seen[j] < 0 && cells[j] === material) { seen[j] = start; stack.push(j); }
      }
    }
    const sf = count * cell * cell, wide = (c1 - c0 + 1) * cell, tall = (r1 - r0 + 1) * cell;
    if (sf < MIN_SF[kind] || Math.min(wide, tall) < MIN_SIDE) continue;
    // Its shape as rectangles: each row's runs, a run carried down while the rows below repeat it exactly.
    const rects: PieceRect[] = [];
    let open = new Map<string, number>();
    for (let r = r0; r <= r1 + 1; r++) {
      const next = new Map<string, number>();
      for (let c = c0; r <= r1 && c <= c1; c++) {
        if (seen[r * cols + c] !== start) continue;
        let e = c;
        while (e + 1 <= c1 && seen[r * cols + e + 1] === start) e++;
        const key = `${c},${e}`;
        next.set(key, open.has(key) ? open.get(key)! : r);
        open.delete(key);
        c = e;
      }
      for (const [key, from] of open) { const [a, b] = key.split(",").map(Number); rects.push({ x: [a * cell, (b + 1) * cell], z: [z(r), z(from)] }); }
      open = next;
    }
    pieces.push({ id: `${index}:${pieces.length}`, material, kind, elevation: index, x: [c0 * cell, (c1 + 1) * cell], z: [z(r1 + 1), z(r0)], rects, sf });
  }
  return pieces;
}

/**
 * How many windows (doors, louvers) a material's pieces are, by its type's size on the schedule: the panes of one window
 * drawn apart (a fixed pane and its sash, each tagged) are one window when together they fit its size, and a run of
 * windows drawn as one area is as many as fit across it. Without a size, each piece is one.
 */
export function openingCount(list: (PieceRect & { elevation: number })[], type?: { width: number; height: number }): number {
  if (!type || type.width <= 0 || type.height <= 0) return list.length;
  const group = list.map((_, i) => i), find = (i: number): number => group[i] === i ? i : (group[i] = find(group[i]));
  const box = list.map(p => ({ x: [...p.x] as [number, number], z: [...p.z] as [number, number] }));
  // Neighbours side by side join while the whole still fits the type's size (a foot to spare each way).
  const order = list.map((_, i) => i).sort((p, q) => list[p].x[0] - list[q].x[0]);
  for (const i of order) for (const j of order) {
    const a = find(i), b = find(j);
    if (a === b || list[i].elevation !== list[j].elevation) continue;
    const p = box[a], q = box[b];
    const overlap = Math.min(p.z[1], q.z[1]) - Math.max(p.z[0], q.z[0]), shorter = Math.min(p.z[1] - p.z[0], q.z[1] - q.z[0]);
    const x: [number, number] = [Math.min(p.x[0], q.x[0]), Math.max(p.x[1], q.x[1])], z: [number, number] = [Math.min(p.z[0], q.z[0]), Math.max(p.z[1], q.z[1])];
    if (overlap < .5 * shorter || x[1] - x[0] > type.width + 1 || z[1] - z[0] > type.height + 1) continue;
    group[b] = a; box[a] = { x, z };
  }
  let count = 0;
  list.forEach((_, i) => {
    if (find(i) !== i) return;
    const across = (box[i].x[1] - box[i].x[0]) / type.width;
    count += across >= 1.5 ? Math.round(across) : 1;
  });
  return count;
}

/** A face of the model as the pieces need it: its plan ends, floor and top, and the elevation that shows it. */
export type PieceFace = { a: Point; b: Point; base: number; top: number; view: FaceView | null };

/** Where one of a piece's rectangles lies on one face: `t` fractions from a to b, `z` model elevations. */
export type PiecePart = { face: number; t: [number, number]; z: [number, number] };
export type PlacedPiece = FacadePiece & { parts: PiecePart[]; counted: boolean; inner: boolean };

const INNER = /COURT\s*YARD|\bCOURT\b|ATRIUM|LIGHT\s*WELL/i;

/**
 * Every piece of the facade with the parts of the model's faces it lies on. A piece is counted when at least half of it
 * lies on faces its own elevation shows, or when its elevation is a courtyard view (listed, not on the model).
 */
export function facadePieces(facade: FacadeReading, faces: PieceFace[]): PlacedPiece[] {
  const spans = faces.map(face => {
    const view = face.view, elevation = view ? facade.elevations[view.elevation] : undefined;
    if (!view || !elevation) return null;
    const xa = elevationX(face.a, view.facing, view.span, elevation.building), xb = elevationX(face.b, view.facing, view.span, elevation.building);
    return { elevation: view.elevation, xa, xb };
  });
  return facade.elevations.flatMap((elevation, index) => elevationPieces(elevation, index, facade.materials).map(piece => {
    const inner = INNER.test(elevation.title), parts: PiecePart[] = [];
    let on = 0, area = 0;
    for (const rect of piece.rects) {
      area += (rect.x[1] - rect.x[0]) * (rect.z[1] - rect.z[0]);
      spans.forEach((span, face) => {
        if (!span || span.elevation !== index || Math.abs(span.xb - span.xa) < .01) return;
        const lo = Math.max(Math.min(span.xa, span.xb), rect.x[0]), hi = Math.min(Math.max(span.xa, span.xb), rect.x[1]);
        const bottom = Math.max(faces[face].base, rect.z[0]), top = Math.min(faces[face].top, rect.z[1]);
        if (hi - lo < .25 || top - bottom < .25) return;
        const t = [(lo - span.xa) / (span.xb - span.xa), (hi - span.xa) / (span.xb - span.xa)].sort((p, q) => p - q) as [number, number];
        parts.push({ face, t, z: [bottom, top] });
        on += (hi - lo) * (top - bottom);
      });
    }
    return { ...piece, parts, inner, counted: inner || on >= .5 * area };
  }));
}

/** Feet as a builder writes them: 7'-4", 3'-0". */
export function feetInches(feet: number): string {
  const inches = Math.round(feet * 12), f = Math.floor(inches / 12), i = inches - f * 12;
  return `${f}'-${i}"`;
}

const median = (values: number[]) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** One row of the pieces list: a material's counted pieces with their size, square feet and, for railings and screens, length. */
export type PieceSummary = {
  material: FacadeMaterial; index: number; kind: PieceKind;
  /**
   * How many are counted (on the model, or on a courtyard view), and how many are drawn only where the model shows another
   * view. Openings with a scheduled size count windows (lib openingCount); the rest count pieces.
   */
  count: number; elsewhere: number;
  /** Pieces counted, as drawn: one window's panes may be two. */
  pieces: number;
  /** The typical piece as measured on the drawings (the middle value), feet. */
  width: number; height: number;
  /** From the type's schedule or legend sheet, when the tag has one. */
  type?: OpeningType;
  /** Square feet: the schedule size times the count where there is one, else as drawn. `drawnSf` is always as drawn. */
  sf: number; sfBasis: "schedule" | "drawn"; drawnSf: number;
  /** Railings and screen walls: their length along the model's faces (courtyard views as drawn), feet. */
  length: number;
};

/**
 * A piece's length along the model: along each wall line it lies on, from its first part's start to its last part's end.
 * The faces of one wall line on two levels are one line, so a screen wall or window across a floor line counts once.
 */
export function pieceLength(piece: PlacedPiece, faces: { a: Point; b: Point }[]): number {
  if (piece.inner || !piece.parts.length) return piece.x[1] - piece.x[0];
  const lines = new Map<string, { length: number; t: [number, number] }>();
  for (const { face, t } of piece.parts) {
    const { a, b } = faces[face], key = [...a, ...b].map(v => Math.round(v * 10)).join(",");
    const line = lines.get(key);
    if (line) line.t = [Math.min(line.t[0], t[0]), Math.max(line.t[1], t[1])];
    else lines.set(key, { length: Math.hypot(b[0] - a[0], b[1] - a[1]), t: [...t] });
  }
  return [...lines.values()].reduce((sum, { length, t }) => sum + (t[1] - t[0]) * length, 0);
}

/**
 * The pieces by material, openings first, then railings, then screen walls, each most numerous first. `faces` are the
 * model's faces the pieces were placed on (facadePieces), for railing and screen lengths along the model.
 */
export function pieceSummaries(facade: FacadeReading, pieces: PlacedPiece[], faces: { a: Point; b: Point }[]): PieceSummary[] {
  const byMaterial = new Map<number, PlacedPiece[]>();
  for (const piece of pieces) byMaterial.set(piece.material, [...(byMaterial.get(piece.material) ?? []), piece]);
  const order: PieceKind[] = ["opening", "railing", "screen"];
  return [...byMaterial].map(([index, all]): PieceSummary => {
    const material = facade.materials[index], kind = all[0].kind, counted = all.filter(p => p.counted);
    const type = kind === "opening" && material.tag ? facade.openingTypes?.find(t => t.tag === typeKey(material.tag!)) : undefined;
    const width = median(counted.map(p => p.x[1] - p.x[0])), height = median(counted.map(p => p.z[1] - p.z[0]));
    const drawn = Math.round(counted.reduce((sum, p) => sum + p.sf, 0));
    const count = kind === "opening" ? openingCount(counted, type) : counted.length;
    const elsewhere = (kind === "opening" ? openingCount(all, type) : all.length) - count;
    return {
      material, index, kind, count, elsewhere: Math.max(0, elsewhere), pieces: counted.length, width, height, ...(type ? { type } : {}),
      sf: type ? Math.round(type.width * type.height * count) : drawn, sfBasis: type ? "schedule" : "drawn", drawnSf: drawn,
      length: Math.round(counted.reduce((sum, p) => sum + pieceLength(p, faces), 0)),
    };
  }).filter(row => row.count > 0 || row.elsewhere > 0)
    .sort((p, q) => order.indexOf(p.kind) - order.indexOf(q.kind) || q.count - p.count || q.sf - p.sf);
}

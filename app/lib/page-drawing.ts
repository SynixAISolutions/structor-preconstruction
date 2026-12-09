// A drawing sheet's own text and lines, read once by pdf.js and handed to the readers that work them out: the 3D model's
// plans, sections, partition types and symbol legends, the facade's elevations and window sizes, Drawing Flip's areas and
// tag search (9 Dec: all of these opened the whole drawing set in the estimator's browser, 227 MB for Whittier Vol 1, and
// read the sheet there; they now get this from the server, lib/server-pages pageDrawing). Packed into plain arrays to travel
// (the densest Whittier sheet: 207,000 lines, 19 MB as JSON, 1.9 MB gzipped), and unpacked into the shapes pdf.js and
// lib/plan-vectors gave before, so the readers see exactly what they saw. Pure: browser and server.

import type { Curve, Point, Segment } from "./plan-vectors";
import { packGrid, unpackGrid, type BoundaryGrid, type PackedGrid } from "./sheet-areas";

/** A piece of a sheet's text as pdf.js gives it: what the readers use of it. */
export type DrawingTextItem = { str: string; transform: number[]; width: number; height: number };
/** A sheet's size in points and its viewport: pdf.js's `getViewport({ scale: 1 })`, as far as the readers use it. */
export type PageView = { width: number; height: number; transform: number[]; convertToViewportPoint: (x: number, y: number) => number[] };
/** A line around a sheet area (lib/sheet-areas sheetEdges). */
export type DrawingEdge = { a: Point; b: Point; width: number };
export type PageDrawing = {
  view: PageView;
  items: DrawingTextItem[];
  segments: Segment[];
  curves: Curve[];
  fills: Point[][];
  clips?: Point[][][];
  edges?: DrawingEdge[];
  /** The grid Drawing Flip fills areas on (lib/sheet-areas boundaryGrid of the edges), null when the sheet has no edges. */
  grid?: BoundaryGrid | null;
};

/** The viewport of a sheet `width` × `height` points drawn with `transform` (pdf.js: a point times the transform). */
export function pageView(width: number, height: number, transform: number[]): PageView {
  const [a, b, c, d, e, f] = transform;
  return { width, height, transform, convertToViewportPoint: (x, y) => [a * x + c * y + e, b * x + d * y + f] };
}

export type PackedDrawing = {
  w: number; h: number; t: number[];
  /** Text: [str, transform, width, height]. */
  i: [string, number[], number, number][];
  /** Lines: [ax, ay, bx, by, width, color]. */
  s: [number, number, number, number, number, string][];
  /** Curves: [from, c1, c2, to as x, y pairs, then width]. */
  c: number[][];
  /** Filled areas, each its points' x, y in turn. */
  f: number[][];
  /** Clip rings, by clip, each ring's points' x, y in turn. */
  k?: number[][][];
  /** Area edges: [ax, ay, bx, by, width]. */
  e?: number[][];
  /** The area grid, built where the sheet was read: a dense sheet's edges are too many to send. */
  g?: PackedGrid | null;
};

const flat = (points: Point[]) => points.flatMap(p => [p[0], p[1]]);
const pairs = (values: number[]): Point[] => {
  const out: Point[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) out.push([values[i], values[i + 1]]);
  return out;
};

export function packDrawing(drawing: PageDrawing): PackedDrawing {
  return {
    w: drawing.view.width, h: drawing.view.height, t: drawing.view.transform,
    i: drawing.items.map(item => [item.str, item.transform, item.width, item.height]),
    s: drawing.segments.map(s => [s.a[0], s.a[1], s.b[0], s.b[1], s.width, s.color]),
    c: drawing.curves.map(c => [...flat([c.from, c.c1, c.c2, c.to]), c.width]),
    f: drawing.fills.map(flat),
    ...(drawing.clips ? { k: drawing.clips.map(rings => rings.map(flat)) } : {}),
    ...(drawing.edges ? { e: drawing.edges.map(e => [e.a[0], e.a[1], e.b[0], e.b[1], e.width]) } : {}),
    ...(drawing.grid !== undefined ? { g: drawing.grid && packGrid(drawing.grid) } : {}),
  };
}

export function unpackDrawing(packed: PackedDrawing): PageDrawing {
  return {
    view: pageView(packed.w, packed.h, packed.t),
    items: packed.i.map(([str, transform, width, height]) => ({ str, transform, width, height })),
    segments: packed.s.map(([ax, ay, bx, by, width, color]) => ({ a: [ax, ay], b: [bx, by], width, color })),
    curves: packed.c.map(v => ({ from: [v[0], v[1]], c1: [v[2], v[3]], c2: [v[4], v[5]], to: [v[6], v[7]], width: v[8] })),
    fills: packed.f.map(pairs),
    ...(packed.k ? { clips: packed.k.map(rings => rings.map(pairs)) } : {}),
    ...(packed.e ? { edges: packed.e.map(([ax, ay, bx, by, width]) => ({ a: [ax, ay] as Point, b: [bx, by] as Point, width })) } : {}),
    ...(packed.g !== undefined ? { grid: packed.g && unpackGrid(packed.g, { width: packed.w, height: packed.h }) } : {}),
  };
}

/** The text items pdf.js gives that hold text (not marked-content markers), as the readers keep them. */
export function textItems(items: readonly unknown[]): DrawingTextItem[] {
  return items.flatMap(item => {
    const t = item as Partial<DrawingTextItem> | null;
    return t && typeof t.str === "string" && Array.isArray(t.transform) ? [{ str: t.str, transform: t.transform, width: t.width ?? 0, height: t.height ?? 0 }] : [];
  });
}

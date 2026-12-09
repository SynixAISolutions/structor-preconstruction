// Every area a scope item covers on a sheet, not just where its words are (Marcel, 4 Dec review, item 3: clicking ACP-1
// should light up every ACP-1 ceiling on the reflected ceiling plan; clicking fluid-applied flooring, every such floor on
// the A12.2 finish plan). No AI, so no credits. A sheet names an area by a tag printed inside it (ACP-1, a floor finish
// code) and draws it with the legend's pattern, so:
//   1. the item's tags: those its words name ("ACP-1"), and those a finish legend gives the words it says ("FF-1  FLUID-
//      APPLIED FLOORING" for "Provide fluid-applied flooring");
//   2. every place the sheet prints each tag on its own, from the text layer (lib/tag-search findTags, so "ACP-1" is never
//      found in "ACP-10"), leaving out the legend's own row (a tag with its description beside it defines it);
//   3. the area around each: the sheet's linework (pdf.js paths: strokes and coloured fills) drawn on a grid of cells, the
//      legend's pattern left out (a ceiling grid or a hatch is a family of evenly spaced parallel lines of a light pen, and
//      would otherwise cut the ceiling into tiles), then filled from the tag outwards. A tag inside its own symbol fills
//      only the symbol, so the fill starts again just outside it. A fill that runs off into the rest of the sheet (a room
//      open through a door) found no area.
// Where no area closes around a tag, the tag itself is marked, as before. Pure: the caller passes pdf.js's operator list and
// text boxes (lib/sheet-areas-client).

import { codeKey, findTags, type TagHit } from "./tag-search";
import { namedTags } from "./finish-schedule";
import type { TextBox } from "./text-anchor";

export type Pt = [number, number];
/** A straight piece of a path in page points, x right and y down as the sheet is shown; `width` 0 for a fill's edge. */
export type Edge = { a: Pt; b: Pt; width: number };
export type PageSize = { width: number; height: number };

type Matrix = [number, number, number, number, number, number];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const apply = (m: Matrix, x: number, y: number): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const CURVE_STEPS = 6;
const WHITE = "#ffffff";

/**
 * The sheet's linework as straight edges: every stroked path, and the outline of every filled one that isn't white (a white
 * fill is a mask behind text; a coloured or patterned fill is a wall's poché or a finish's area). Curves are cut into
 * CURVE_STEPS pieces. `OPS` is pdfjs.OPS and `viewport` page.getViewport({ scale: 1 }).transform, as lib/plan-vectors and
 * lib/tag-symbols read the same operator list (forms included, as tag-symbols does).
 */
export function sheetEdges(ops: { fnArray: number[]; argsArray: unknown[] }, OPS: Record<string, number>, viewport: number[]): Edge[] {
  const strokes = new Set(["stroke", "closeStroke", "fillStroke", "eoFillStroke", "closeFillStroke", "closeEOFillStroke"].map(k => OPS[k]));
  const fills = new Set(["fill", "eoFill", "fillStroke", "eoFillStroke", "closeFillStroke", "closeEOFillStroke"].map(k => OPS[k]));
  const out: Edge[] = [];
  let state = { ctm: [1, 0, 0, 1, 0, 0] as Matrix, width: 1, fill: "#000000" };
  const stack: typeof state[] = [];
  const view = viewport as Matrix;
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], args = ops.argsArray[i] as any[];
    if (fn === OPS.save) stack.push(state);
    else if (fn === OPS.restore) state = stack.pop() ?? state;
    else if (fn === OPS.transform) state = { ...state, ctm: multiply(args as Matrix, state.ctm) };
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(state);
      const m = args?.[0];
      if (m && typeof m[0] === "number") state = { ...state, ctm: multiply([m[0], m[1], m[2], m[3], m[4], m[5]], state.ctm) };
    } else if (fn === OPS.paintFormXObjectEnd) state = stack.pop() ?? state;
    else if (fn === OPS.setLineWidth) state = { ...state, width: Number(args?.[0]) || 0 };
    else if (fn === OPS.setFillRGBColor) state = { ...state, fill: String(args?.[0] ?? "").toLowerCase() };
    else if (fn === OPS.setFillColorN) state = { ...state, fill: "pattern" };
    else if (fn === OPS.constructPath) {
      const paint = args[0], stroked = strokes.has(paint), filled = fills.has(paint) && state.fill !== WHITE;
      if (!stroked && !filled) continue;
      const data: ArrayLike<number> | undefined = Array.isArray(args[1]) ? args[1][0] : args[1];
      if (!data) continue;
      const m = multiply(state.ctm, view);
      const width = stroked ? state.width * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) : 0;
      let start: Pt | null = null, at: Pt | null = null;
      // A filled subpath closes itself.
      const close = () => { if (filled && at && start && (at[0] !== start[0] || at[1] !== start[1])) out.push({ a: at, b: start, width }); };
      for (let j = 0; j < data.length;) {
        const code = data[j];
        if (code === 0) { close(); at = start = apply(m, data[j + 1], data[j + 2]); j += 3; }
        else if (code === 1) { const p = apply(m, data[j + 1], data[j + 2]); if (at) out.push({ a: at, b: p, width }); at = p; j += 3; }
        else if (code === 2 || code === 3) {
          const cubic = code === 2, from = at;
          const c1 = apply(m, data[j + 1], data[j + 2]), c2 = cubic ? apply(m, data[j + 3], data[j + 4]) : c1, to = cubic ? apply(m, data[j + 5], data[j + 6]) : apply(m, data[j + 3], data[j + 4]);
          if (from) {
            let prev = from;
            for (let s = 1; s <= CURVE_STEPS; s++) {
              const t = s / CURVE_STEPS, u = 1 - t;
              const p: Pt = s === CURVE_STEPS ? to : [0, 1].map(k => u * u * u * from[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * to[k]) as Pt;
              out.push({ a: prev, b: p, width }); prev = p;
            }
          }
          at = to; j += cubic ? 7 : 5;
        } else if (code === 4) { if (at && start && (at[0] !== start[0] || at[1] !== start[1])) out.push({ a: at, b: start, width }); at = start; j += 1; }
        else break; // an unknown code: stop reading this path rather than misread it
      }
      close();
    }
  }
  return out;
}

// ── The legend's pattern ──

/** Spacing of a pattern's lines, in points, at most: a 4 ft ceiling grid at 1/4" = 1'-0" is 72 pt apart. */
export const PATTERN_SPACING = 80;
/** Evenly spaced lines it takes to make a pattern: a wall is two faces, a pattern runs on. */
export const PATTERN_LINES = 4;

/**
 * The edges that are a pattern's lines (a ceiling grid, a floor tile pattern, a hatch): parallel lines side by side, at
 * least PATTERN_LINES of them at an even spacing (within 15%) of at most PATTERN_SPACING points, each overlapping the next
 * by half the longer one's length, drawn with the run's lightest pen. A wall's two faces, or a row of rooms (its walls' faces alternate
 * wall thickness and room width), never run evenly that far; nor does a heavier line among the pattern's (a wall face lined
 * up with the grid). Returns a flag per edge.
 */
export function patternEdges(edges: readonly Edge[]): Uint8Array {
  const flags = new Uint8Array(edges.length);
  const groups = new Map<number, number[]>();
  edges.forEach((e, i) => {
    const dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1];
    if (Math.hypot(dx, dy) < 1) return;
    let deg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI) % 180;
    if (deg < 0) deg += 180;
    const g = groups.get(deg);
    if (g) g.push(i); else groups.set(deg, [i]);
  });
  for (const [deg, members] of groups) {
    if (members.length < PATTERN_LINES) continue;
    const r = (deg * Math.PI) / 180, ux = Math.cos(r), uy = Math.sin(r), nx = -uy, ny = ux;
    const rows = members.map(i => {
      const { a, b } = edges[i], ta = a[0] * ux + a[1] * uy, tb = b[0] * ux + b[1] * uy;
      return { i, off: ((a[0] + b[0]) / 2) * nx + ((a[1] + b[1]) / 2) * ny, t0: Math.min(ta, tb), t1: Math.max(ta, tb) };
    }).sort((p, q) => p.off - q.off);
    // Each line's nearest neighbour on the far side that overlaps it.
    const next = new Int32Array(rows.length).fill(-1), gap = new Float64Array(rows.length);
    for (let k = 0; k < rows.length; k++) {
      const p = rows[k];
      for (let j = k + 1, seen = 0; j < rows.length && seen < 300; j++, seen++) {
        const q = rows[j], d = q.off - p.off;
        if (d > PATTERN_SPACING) break;
        if (d < 0.3) continue;
        // Half the longer of the two: a short stroke beside a pattern line (a tag's box) doesn't break the run.
        const overlap = Math.min(p.t1, q.t1) - Math.max(p.t0, q.t0);
        if (overlap >= 0.5 * Math.max(p.t1 - p.t0, q.t1 - q.t0)) { next[k] = j; gap[k] = d; break; }
      }
    }
    // How many evenly spaced lines run on from each, counted from the far end.
    const run = new Int32Array(rows.length).fill(1);
    for (let k = rows.length - 1; k >= 0; k--) {
      const j = next[k];
      if (j < 0) continue;
      run[k] = next[j] >= 0 && Math.abs(gap[k] - gap[j]) <= 0.15 * Math.max(gap[k], gap[j]) ? 1 + run[j] : 2;
    }
    const marked = new Uint8Array(rows.length);
    for (let k = 0; k < rows.length; k++) {
      if (run[k] < PATTERN_LINES || marked[k]) continue;
      const chain: number[] = [];
      for (let j = k, n = 0; j >= 0 && n < run[k]; j = next[j], n++) chain.push(j);
      const pen = Math.min(...chain.map(j => edges[rows[j].i].width));
      for (const j of chain) {
        marked[j] = 1;
        if (edges[rows[j].i].width <= Math.max(pen * 1.5, pen + 0.2)) flags[rows[j].i] = 1;
      }
    }
  }
  return flags;
}

// ── The grid the areas are filled on ──

/** Cells across the sheet's long side: about 2 pt a cell on a 42" sheet. */
export const GRID_CELLS = 1600;
/** Most of the sheet one area may cover: past this the fill has run out of a room into the rest of the drawing. */
export const MAX_AREA_SHARE = 0.2;

export type BoundaryGrid = { page: PageSize; cell: number; w: number; h: number; blocked: Uint8Array; seen: Int32Array; stamp: number };

/** The sheet's linework, the pattern left out, drawn into cells; a line is lengthened by a cell at each end so near-meeting lines close. */
export function boundaryGrid(edges: readonly Edge[], page: PageSize, pattern: Uint8Array = patternEdges(edges)): BoundaryGrid {
  const cell = Math.max(0.5, Math.max(page.width, page.height) / GRID_CELLS);
  const w = Math.ceil(page.width / cell) + 1, h = Math.ceil(page.height / cell) + 1;
  const blocked = new Uint8Array(w * h);
  edges.forEach((e, i) => {
    if (pattern[i]) return;
    const dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1], len = Math.hypot(dx, dy);
    if (len < 0.05) return;
    const ex = (dx / len) * cell, ey = (dy / len) * cell;
    let x0 = Math.floor((e.a[0] - ex) / cell), y0 = Math.floor((e.a[1] - ey) / cell);
    const x1 = Math.floor((e.b[0] + ex) / cell), y1 = Math.floor((e.b[1] + ey) / cell);
    // Bresenham: an 8-connected line, which a 4-connected fill can't pass.
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, adx = Math.abs(x1 - x0), ady = -Math.abs(y1 - y0);
    let err = adx + ady;
    for (let guard = 0; guard < 100_000; guard++) {
      if (x0 >= 0 && y0 >= 0 && x0 < w && y0 < h) blocked[y0 * w + x0] = 1;
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= ady) { err += ady; x0 += sx; }
      if (e2 <= adx) { err += adx; y0 += sy; }
    }
  });
  return { page, cell, w, h, blocked, seen: new Int32Array(w * h), stamp: 0 };
}

/**
 * A grid as it travels from the server (lib/server-pages pageDrawing `grid`): its cells one bit each, base64. Built on the
 * server since 9 Dec: Whittier Vol 1 p58's 843,072 edges were 5.9 MB gzipped, over what a Vercel function may send, while
 * its grid (1,601 x 1,037 cells) is 0.2 MB, and the same grid the browser built from those edges.
 */
export type PackedGrid = { c: number; w: number; h: number; b: string };

export function packGrid(grid: BoundaryGrid): PackedGrid {
  const bits = new Uint8Array(Math.ceil((grid.w * grid.h) / 8));
  for (let i = 0; i < grid.blocked.length; i++) if (grid.blocked[i]) bits[i >> 3] |= 1 << (i & 7);
  let text = "";
  for (let i = 0; i < bits.length; i += 0x8000) text += String.fromCharCode(...bits.subarray(i, i + 0x8000));
  return { c: grid.cell, w: grid.w, h: grid.h, b: btoa(text) };
}

export function unpackGrid(packed: PackedGrid, page: PageSize): BoundaryGrid {
  const text = atob(packed.b), blocked = new Uint8Array(packed.w * packed.h);
  for (let i = 0; i < blocked.length; i++) if (text.charCodeAt(i >> 3) & (1 << (i & 7))) blocked[i] = 1;
  return { page, cell: packed.c, w: packed.w, h: packed.h, blocked, seen: new Int32Array(packed.w * packed.h), stamp: 0 };
}

type Fill = { stamp: number; cells: number[]; leaked: boolean; box: [number, number, number, number] };

/** Fills from a cell to the linework around it (4-connected), giving up past `limit` cells or at the grid's edge. */
function fillFrom(grid: BoundaryGrid, start: number, limit: number): Fill {
  const { w, h, blocked, seen } = grid, stamp = ++grid.stamp, cells: number[] = [start];
  seen[start] = stamp;
  let leaked = false, x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let k = 0; k < cells.length; k++) {
    const c = cells[k], x = c % w, y = (c - x) / w;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || cells.length > limit) { leaked = true; break; }
    for (const n of [c - 1, c + 1, c - w, c + w]) if (!blocked[n] && seen[n] !== stamp) { seen[n] = stamp; cells.push(n); }
  }
  return { stamp, cells, leaked, box: [x0, y0, x1, y1] };
}

/**
 * A fill that reaches across most of the sheet both ways is the ring between the sheet's border lines, not a room or a
 * wall area (Marcel, 6 Dec: Drawing Flip tinted the whole of A-312B orange for one storefront tag).
 */
const FRAME_SPAN = 0.8;
const framesSheet = (grid: BoundaryGrid, fill: Fill) => { const [x0, y0, x1, y1] = fill.box; return (x1 - x0) > FRAME_SPAN * grid.w && (y1 - y0) > FRAME_SPAN * grid.h; };

/** An area found around a tag: its outline (outer loops and holes, 0–1 of the page from its top-left), and its share of the page. */
export type FoundArea = { loops: { x: number; y: number }[][]; share: number };

/**
 * The enclosed area around a tag printed at `tag` (page points: x, y, width, height), or null when none closes around it.
 * Too small to be the area (no bigger than a tag's symbol: the tag's width and four text heights by five text heights), the
 * fill is the symbol or a cell of an unrecognised pattern, and it starts again at eight points just outside, the area most
 * of them land in winning.
 */
export function areaAround(grid: BoundaryGrid, tag: [number, number, number, number]): FoundArea | null {
  const { w, h, cell, blocked, seen } = grid;
  const [tx, ty, tw, th] = tag;
  const at = (x: number, y: number) => { const cx = Math.floor(x / cell), cy = Math.floor(y / cell); return cx > 0 && cy > 0 && cx < w - 1 && cy < h - 1 ? cy * w + cx : -1; };
  const limit = Math.floor(MAX_AREA_SHARE * w * h), small = ((tw + 4 * th) * 5 * th) / (cell * cell);
  // The tag's middle, else any open cell under the tag.
  let start = at(tx + tw / 2, ty + th / 2);
  if (start < 0 || blocked[start]) {
    start = -1;
    for (let y = ty; y <= ty + th && start < 0; y += cell) for (let x = tx; x <= tx + tw; x += cell) { const c = at(x, y); if (c >= 0 && !blocked[c]) { start = c; break; } }
  }
  if (start < 0) return null;
  const first = fillFrom(grid, start, limit);
  if (first.leaked || framesSheet(grid, first)) return null;
  if (first.cells.length > small) return { loops: outline(grid, first), share: first.cells.length / (w * h) };
  const [x0, y0, x1, y1] = first.box, m = 2;
  const around: [number, number][] = [[x0 - m, y0 - m], [(x0 + x1) >> 1, y0 - m], [x1 + m, y0 - m], [x1 + m, (y0 + y1) >> 1], [x1 + m, y1 + m], [(x0 + x1) >> 1, y1 + m], [x0 - m, y1 + m], [x0 - m, (y0 + y1) >> 1]];
  const found: { fill: Fill; votes: number }[] = [];
  for (const [cx, cy] of around) {
    if (cx <= 0 || cy <= 0 || cx >= w - 1 || cy >= h - 1) continue;
    const c = cy * w + cx;
    if (blocked[c]) continue;
    const already = found.find(f => seen[c] === f.fill.stamp);
    if (already) { already.votes++; continue; }
    const fill = fillFrom(grid, c, limit);
    if (!fill.leaked && fill.cells.length > small && !framesSheet(grid, fill)) found.push({ fill, votes: 1 });
  }
  const best = found.sort((p, q) => q.votes - p.votes || q.fill.cells.length - p.fill.cells.length)[0];
  return best ? { loops: outline(grid, best.fill), share: best.fill.cells.length / (w * h) } : null;
}

/** Perpendicular distance from p to the line through a and b. */
const offLine = (p: Pt, a: Pt, b: Pt) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
  return len ? Math.abs(dy * (p[0] - a[0]) - dx * (p[1] - a[1])) / len : Math.hypot(p[0] - a[0], p[1] - a[1]);
};
/** Douglas–Peucker: the points of an open run kept within `tolerance` of it. */
function simplify(points: Pt[], tolerance: number): Pt[] {
  if (points.length < 3) return points;
  let far = 0, at = 0;
  for (let i = 1; i < points.length - 1; i++) { const d = offLine(points[i], points[0], points[points.length - 1]); if (d > far) { far = d; at = i; } }
  if (far <= tolerance) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(points.slice(at), tolerance)];
}

/**
 * A fill's outline: the cell edges between it and the rest, joined into loops (the outside and any holes, for an even-odd
 * fill), corners only, smoothed to a cell (a slanted wall's staircase becomes its slant), 0–1 of the page.
 */
function outline(grid: BoundaryGrid, fill: Fill): { x: number; y: number }[][] {
  const { w, seen, cell, page } = grid, inside = (c: number) => seen[c] === fill.stamp, W = w + 1;
  // Directed edges, clockwise around each cell as shown (the fill on their right); vertex ids are y * (w + 1) + x.
  const out = new Map<number, number[]>();
  const add = (from: number, to: number) => { const list = out.get(from); if (list) list.push(to); else out.set(from, [to]); };
  for (const c of fill.cells) {
    const x = c % w, y = (c - x) / w, tl = y * W + x, tr = tl + 1, bl = tl + W, br = bl + 1;
    if (!inside(c - w)) add(tl, tr);
    if (!inside(c + 1)) add(tr, br);
    if (!inside(c + w)) add(br, bl);
    if (!inside(c - 1)) add(bl, tl);
  }
  const loops: { x: number; y: number }[][] = [];
  const xy = (v: number): Pt => [v % W, Math.floor(v / W)];
  for (const [begin] of out) {
    while (out.get(begin)?.length) {
      const ring: number[] = [begin];
      let prev = begin, v = out.get(begin)!.pop()!;
      for (let guard = 0; v !== begin && guard < 4 * fill.cells.length + 8; guard++) {
        ring.push(v);
        const options = out.get(v);
        if (!options?.length) break;
        // Where two cells meet at a corner, turn right: each loop keeps to its own side.
        let pick = 0;
        if (options.length > 1) {
          const [px, py] = xy(prev), [vx, vy] = xy(v), dx = vx - px, dy = vy - py;
          const right = options.findIndex(o => { const [ox, oy] = xy(o); return ox - vx === -dy && oy - vy === dx; });
          pick = right >= 0 ? right : 0;
        }
        prev = v; v = options.splice(pick, 1)[0];
      }
      if (ring.length < 4) continue;
      const corners = ring.filter((p, i) => {
        const [ax, ay] = xy(ring[(i - 1 + ring.length) % ring.length]), [bx, by] = xy(p), [cx, cy] = xy(ring[(i + 1) % ring.length]);
        return (bx - ax) * (cy - by) - (by - ay) * (cx - bx) !== 0;
      }).map(xy);
      if (corners.length < 3) continue;
      const smooth = simplify([...corners, corners[0]], 1).slice(0, -1);
      if (smooth.length < 3) continue;
      loops.push(smooth.map(([x, y]) => ({ x: Math.round(Math.min(1, (x * cell) / page.width) * 10000) / 10000, y: Math.round(Math.min(1, (y * cell) / page.height) * 10000) / 10000 })));
    }
  }
  return loops;
}

// ── Tags ──

const WORD = /[A-Z]{4,}/g;
/** Words too common in scope lines and legends to tie one to the other. */
const COMMON = new Set(["PROVIDE", "INSTALL", "FURNISH", "WITH", "FROM", "WHERE", "SHOWN", "NOTED", "TYPE", "TYPES", "TYPICAL", "FINISH", "FINISHES", "COLOR", "COLOUR", "SELECTED", "ARCHITECT", "MANUFACTURER", "MANUFACTURERS", "PRODUCT", "STANDARD", "SERIES", "STYLE", "SIZE", "PATTERN", "LOCATION", "LOCATIONS", "ROOM", "ROOMS", "AREA", "AREAS", "ALL", "EACH", "THROUGHOUT", "SCHEDULE", "LEGEND", "PLAN", "PLANS", "SHEET", "SHEETS", "SEE", "PER", "AND", "THE", "FOR", "INCLUDING", "NOTE", "NOTES", "WORK", "NEW", "EXISTING"]);
const stem = (word: string) => word.replace(/(IES)$/, "Y").replace(/(ES|S)$/, "");
const wordsOf = (text: string) => [...text.toUpperCase().matchAll(WORD)].map(m => stem(m[0])).filter(w => !COMMON.has(w));

/** A finish legend's row: a tag at the start of a printed line and the words after it, or a tag alone with its words on the next line. */
export type LegendRow = { tag: string; words: string };
const ROW = /^([A-Z]{1,5}-\d{1,3}[A-Z]?|[A-Z]{1,3}\d{1,2}[A-Z]?)\s+(\S.*)$/;
const ALONE = /^([A-Z]{1,5}-\d{1,3}[A-Z]?)$/;
export function legendRows(text: string): LegendRow[] {
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, " ").trim().toUpperCase());
  const rows: LegendRow[] = [];
  lines.forEach((line, i) => {
    const same = ROW.exec(line), alone = same ? null : ALONE.exec(line);
    if (same) rows.push({ tag: same[1], words: same[2] });
    else if (alone && lines[i + 1] && !ROW.test(lines[i + 1]) && !ALONE.test(lines[i + 1])) rows.push({ tag: alone[1], words: lines[i + 1] });
  });
  return rows;
}

/**
 * The tags a scope item stands for: those its words name ("ACP-1", "AWP-1/2"), then those whose legend row says what the item
 * says: two or more of the row's leading words in the item (a single word only if it is all the row says and six letters or
 * more). Normalised as lib/finish-schedule namedTags ("ACP-01" is ACP-1).
 */
export function itemTags(texts: readonly string[], rows: readonly LegendRow[]): string[] {
  const text = texts.join("\n"), out = new Set(namedTags(text));
  const words = new Set(wordsOf(text));
  for (const row of rows) if (says(words, row)) for (const t of namedTags(row.tag)) out.add(t);
  return [...out];
}

/** Whether words say what a legend row says: two or more of its leading words, or its one word of six letters or more. */
function says(words: ReadonlySet<string>, row: LegendRow): boolean {
  const lead = [...new Set(wordsOf(row.words))].slice(0, 6);
  const shared = lead.filter(w => words.has(w));
  return shared.length >= 2 || (lead.length === 1 && shared.length === 1 && shared[0].length >= 6);
}
/**
 * Whether a scope line is the work a tag's legend row describes, for a search by the tag: the line names the tag; or it names
 * no other tag of the legends (`families`, the legends' tag letters) and says two neighbouring words of the row's first three
 * in their order, at most a word apart. Tighter than itemTags: on Whittier, WDC-1 ("ACOUSTIC WOOD CEILING ...") is
 * Carpentry's three "wood slat ceiling system" lines, where two shared words also took ACP panels and wood blocking (9 Dec).
 */
export function saysTagRow(text: string, row: LegendRow, families: ReadonlySet<string> = new Set()): boolean {
  const own = namedTags(row.tag), named = [...namedTags(text)];
  if (named.some(t => own.has(t))) return true;
  if (named.some(t => families.has(t.replace(/-.*$/, "")))) return false;
  const lead = [...new Set(wordsOf(row.words))].slice(0, 3), tokens = [...text.toUpperCase().matchAll(/[A-Z0-9]+/g)].map(m => stem(m[0]));
  for (let k = 0; k + 1 < lead.length; k++)
    for (let i = 0; i < tokens.length; i++) if (tokens[i] === lead[k] && (tokens[i + 1] === lead[k + 1] || tokens[i + 2] === lead[k + 1])) return true;
  return false;
}

/**
 * A search for a tag: its letters, and its number when one is given ("WDC", "wdc-1", "ACP 01"). Marcel, 9 Dec: the ceiling plan
 * tags the wood slat ceiling WDC-1, and searching the bid form for "WDC" found nothing, because no line calls it that.
 */
export function tagQuery(query: string): { letters: string; number: string; suffix: string } | null {
  // One letter is a tag only with its number (P-6); "W" alone is no search for a tag.
  const m = /^\s*([A-Z]{1,5})(?:[\s-]?(\d{1,3})([A-Z]?))?\s*$/i.exec(query);
  return m && (m[1].length > 1 || m[2]) ? { letters: m[1].toUpperCase(), number: m[2] ?? "", suffix: (m[3] ?? "").toUpperCase() } : null;
}

/** The legend and schedule rows defining the tag a search names, each tag and wording once, in the order given. */
export function rowsForTag<R extends LegendRow>(rows: readonly R[], query: string): R[] {
  const q = tagQuery(query);
  if (!q) return [];
  const seen = new Set<string>();
  return rows.filter(row => {
    const m = /^([A-Z]+)-?(\d+)([A-Z]?)$/.exec(row.tag), key = `${row.tag}|${row.words}`;
    if (!m || m[1] !== q.letters || (q.number && (Number(m[2]) !== Number(q.number) || (q.suffix && m[3] !== q.suffix))) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The keys a tag is printed as (lib/tag-search codeKey): "ACP-1" may print as ACP-1, ACP1, ACP-01 or ACP-001. */
function printedKeys(tag: string): string[] {
  const m = /^([A-Z]+)-(\d+)([A-Z]?)$/.exec(tag);
  if (!m) return [codeKey(tag)];
  const n = String(Number(m[2]));
  return [n, n.padStart(2, "0"), n.padStart(3, "0")].map(d => `${m[1]}${d}${m[3]}`);
}

/** A tag with a description printed right after it on its line (a word of four letters or more): the legend row defining it, not a use. */
function defines(hit: TagHit, boxes: readonly TextBox[]): boolean {
  const [x, y, w, h] = hit.at, mid = y + h / 2;
  return boxes.some(b => b.x >= x + w * 0.9 && b.x <= x + w + 4 * h && Math.abs(b.y + b.h / 2 - mid) < h * 0.6 && /[A-Z]{4,}/i.test(b.str.replace(/^\s*[A-Z]{1,5}-?\d{1,3}[A-Z]?\b/i, "")));
}

/** Every place the sheet prints one of the tags on its own, not defining it: `at` is x, y, width, height, 0–1 of the page. */
export function tagPlaces(boxes: readonly TextBox[], tags: readonly string[], page: PageSize, sheet = ""): { tag: string; at: [number, number, number, number] }[] {
  const keyTag = new Map(tags.flatMap(t => printedKeys(t).map(k => [k, t] as const)));
  return findTags(boxes, sheet, new Set(keyTag.keys()), page)
    .filter(hit => hit.alone && !defines(hit, boxes))
    .map(hit => ({ tag: keyTag.get(hit.key) ?? hit.text, at: hit.at }));
}

/**
 * What a scope item covers on a sheet: the tags looked for, those printed there, each one's areas, and the places no area
 * closed around (marked where the tag is printed).
 */
export type ItemAreas = { looked: string[]; tags: string[]; areas: (FoundArea & { tag: string })[]; marks: { tag: string; at: [number, number, number, number] }[] };

/** Most tag places looked at for one item: a dense sheet prints a finish tag in every room. */
export const MAX_PLACES = 80;

/** The item's areas on one sheet, from its tags' places and the sheet's linework (null `grid`: no linework, tags only). */
export function itemAreas(grid: BoundaryGrid | null, boxes: readonly TextBox[], tags: readonly string[], page: PageSize, sheet = ""): ItemAreas {
  const places = tagPlaces(boxes, tags, page, sheet).slice(0, MAX_PLACES);
  const areas: ItemAreas["areas"] = [], marks: ItemAreas["marks"] = [];
  const seen = new Set<string>();
  for (const p of places) {
    const found = grid ? areaAround(grid, [p.at[0] * page.width, p.at[1] * page.height, p.at[2] * page.width, p.at[3] * page.height]) : null;
    if (!found) { marks.push(p); continue; }
    // Two tags in one area: the area once.
    const key = JSON.stringify(found.loops[0]?.slice(0, 4));
    if (!seen.has(key)) { seen.add(key); areas.push({ ...found, tag: p.tag }); }
  }
  return { looked: [...tags], tags: [...new Set(places.map(p => p.tag))], areas, marks };
}

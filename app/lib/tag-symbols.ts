// Tag symbols around printed codes (Danial, 27 Nov: "I need a good accuracy fix for this", for the search of every sheet for
// wall, door and window tags, lib/tag-search). The same characters print as tags, room numbers, keynotes, grid bubbles and
// dimensions; what makes "102" a door tag on a plan is the small closed outline drawn around it: a circle or an oval, a
// hexagon, a diamond, a box. Takeoff tools (ConstructConnect Takeoff Boost, Bluebeam) find tags by that symbol, not by their
// letters alone. Here the PDF's own paths near each code are read and the smallest closed outline enclosing it is named by
// its shape. Pure: pdf.js's operator list, as installed (pdfjs-dist 6.4, checked 30 Nov): constructPath's arguments are
// [paint operator, [Float32Array of moveTo 0 / lineTo 1 / curveTo 2 / quadraticCurveTo 3 / closePath 4 with their points],
// bounds], in the path's own user space; transform and save/restore carry the matrix; a form XObject's matrix comes with
// paintFormXObjectBegin (lib/plan-vectors reads the same paths, without forms, for walls).

export type Point = [number, number];
/** x, y, width, height in page points, x right and y down as the sheet is shown (pdf.js viewport at scale 1). */
export type Rect = [number, number, number, number];
export type SymbolKind = "circle" | "oval" | "split circle" | "box" | "rounded box" | "diamond" | "hexagon" | "octagon" | "triangle" | "polygon";
/** A printed code: its text box in page points and its print size (text height) in points. */
export type SymbolTarget = { box: Rect; size: number };
/**
 * The outline drawn around a code: its shape and box, or null when no closed outline encloses it. `vectors`: whether the sheet
 * has any linework near the code at all; a scanned or text-only sheet has none, so no symbol can be checked there.
 */
export type SymbolRead = { kind: SymbolKind | null; box: Rect | null; vectors: boolean };

type Matrix = [number, number, number, number, number, number];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const apply = (m: Matrix, x: number, y: number): Point => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** How far past a code, in text heights, its symbol can reach: a tag's outline is a few text heights across at most. */
export const REACH = 3;
/** Most pieces of linework kept around one code: a hatched or busy area holds thousands, none of them a tag. */
const MAX_PIECES = 400;
/** Straight pieces a curve is cut into, for the enclosure test and the shape. */
const CURVE_STEPS = 6;
/** Fill-only paths in white are text masks (AutoCAD's background mask, Revit's opaque text), not outlines. */
const WHITE = "#ffffff";

type Piece = { a: Point; b: Point; curve: boolean };

/**
 * The tag symbol around each target, from the page's operator list. `OPS` is pdfjs.OPS and `viewport` is
 * page.getViewport({ scale: 1 }).transform (it carries the page's rotation), as lib/plan-vectors takes them.
 */
export function symbolsAround(ops: { fnArray: number[]; argsArray: unknown[] }, OPS: Record<string, number>, viewport: number[], targets: SymbolTarget[]): SymbolRead[] {
  if (!targets.length) return [];
  const windows = targets.map(({ box: [x, y, w, h], size }) => { const r = REACH * size; return [x - r, y - r, x + w + r, y + h + r] as const; });
  const span = Math.max(...windows.map(w => Math.max(w[2] - w[0], w[3] - w[1])));
  const kept: Piece[][] = targets.map(() => []), near = targets.map(() => false);
  // A grid over the windows, so each piece is tested against the few windows near it.
  const cell = Math.max(24, span), grid = new Map<string, number[]>();
  windows.forEach(([x0, y0, x1, y1], i) => {
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
      const k = `${gx},${gy}`, list = grid.get(k);
      if (list) list.push(i); else grid.set(k, [i]);
    }
  });
  const cellOf = ([x, y]: Point) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  /** A piece of a path: kept for the windows wholly holding it; any window it passes through has linework near. */
  const offer = (points: Point[], curve: boolean) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const long = x1 - x0 > span || y1 - y0 > span;
    let cells: string[];
    if (!long) cells = [...new Set(([[x0, y0], [x1, y0], [x0, y1], [x1, y1]] as Point[]).map(cellOf))];
    else {
      // A long line (a wall, a grid line) is never part of a tag, but it is linework near the codes it passes.
      const [a, b] = [points[0], points[points.length - 1]], steps = Math.min(400, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / cell));
      cells = [...new Set(Array.from({ length: steps + 1 }, (_, s) => cellOf([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps])))];
    }
    // A window spanning several cells meets the piece once: a stray stroke given twice would look closed at its free end.
    const met = new Set<number>();
    for (const k of cells) for (const i of grid.get(k) ?? []) {
      if (met.has(i)) continue;
      met.add(i);
      const [wx0, wy0, wx1, wy1] = windows[i];
      if (x1 < wx0 || x0 > wx1 || y1 < wy0 || y0 > wy1) continue;
      near[i] = true;
      if (long || x0 < wx0 || x1 > wx1 || y0 < wy0 || y1 > wy1 || kept[i].length >= MAX_PIECES) continue;
      for (let j = 1; j < points.length; j++) kept[i].push({ a: points[j - 1], b: points[j], curve });
    }
  };
  const strokes = new Set(["stroke", "closeStroke", "fillStroke", "eoFillStroke", "closeFillStroke", "closeEOFillStroke"].map(k => OPS[k]));
  const fills = new Set(["fill", "eoFill"].map(k => OPS[k]));
  let state = { ctm: [1, 0, 0, 1, 0, 0] as Matrix, fill: "#000000" };
  const stack: typeof state[] = [];
  const view = viewport as Matrix;
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], args = ops.argsArray[i] as any[];
    if (fn === OPS.save) stack.push(state);
    else if (fn === OPS.restore) state = stack.pop() ?? state;
    else if (fn === OPS.transform) state = { ...state, ctm: multiply(args as Matrix, state.ctm) };
    else if (fn === OPS.paintFormXObjectBegin) {
      // The canvas saves, then applies the form's matrix (pdf.js canvas paintFormXObjectBegin).
      stack.push(state);
      const m = args?.[0];
      if (m && typeof m[0] === "number") state = { ...state, ctm: multiply([m[0], m[1], m[2], m[3], m[4], m[5]], state.ctm) };
    } else if (fn === OPS.paintFormXObjectEnd) state = stack.pop() ?? state;
    else if (fn === OPS.setFillRGBColor) state = { ...state, fill: String(args?.[0] ?? "").toLowerCase() };
    else if (fn === OPS.constructPath) {
      const paint = args[0];
      if (!strokes.has(paint) && !(fills.has(paint) && state.fill !== WHITE)) continue;
      const data: ArrayLike<number> | undefined = Array.isArray(args[1]) ? args[1][0] : args[1];
      if (!data) continue;
      const m = multiply(state.ctm, view);
      let start: Point | null = null, at: Point | null = null;
      for (let j = 0; j < data.length;) {
        const code = data[j];
        if (code === 0) { at = start = apply(m, data[j + 1], data[j + 2]); j += 3; }
        else if (code === 1) { const p = apply(m, data[j + 1], data[j + 2]); if (at) offer([at, p], false); at = p; j += 3; }
        else if (code === 2 || code === 3) {
          const cubic = code === 2;
          const from = at, c1 = apply(m, data[j + 1], data[j + 2]), c2 = cubic ? apply(m, data[j + 3], data[j + 4]) : c1, to = cubic ? apply(m, data[j + 5], data[j + 6]) : apply(m, data[j + 3], data[j + 4]);
          if (from) {
            // A quadratic curve's control point stands for both of the cubic's (close enough for a shape's outline).
            const points: Point[] = [from];
            for (let s = 1; s <= CURVE_STEPS; s++) {
              const t = s / CURVE_STEPS, u = 1 - t;
              points.push(s === CURVE_STEPS ? to : [0, 1].map(k => u * u * u * from[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * to[k]) as Point);
            }
            offer(points, true);
          }
          at = to; j += cubic ? 7 : 5;
        } else if (code === 4) { if (at && start && (at[0] !== start[0] || at[1] !== start[1])) offer([at, start], false); at = start; j += 1; }
        else break; // an unknown code: stop reading this path rather than misread it
      }
    }
  }
  return targets.map((target, i) => {
    const found = enclosing(kept[i], target);
    return { kind: found?.kind ?? null, box: found?.box ?? null, vectors: near[i] };
  });
}

const length = (p: Piece) => Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);

/** The smallest closed outline around a code's text, from the pieces near it; null when none encloses it. */
function enclosing(pieces: Piece[], target: SymbolTarget): { kind: SymbolKind; box: Rect } | null {
  if (!pieces.length) return null;
  // Ends within an eighth of the text's height are one point: CAD draws a box as four separate lines, not always meeting exactly.
  const tol = Math.max(0.2, target.size * 0.12);
  const points: Point[] = [], cells = new Map<string, number[]>();
  const node = (p: Point): number => {
    const cx = Math.floor(p[0] / tol), cy = Math.floor(p[1] / tol);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const n of cells.get(`${cx + dx},${cy + dy}`) ?? []) if (Math.hypot(points[n][0] - p[0], points[n][1] - p[1]) <= tol) return n;
    points.push(p);
    const k = `${cx},${cy}`, list = cells.get(k);
    if (list) list.push(points.length - 1); else cells.set(k, [points.length - 1]);
    return points.length - 1;
  };
  let edges = pieces.map(piece => ({ a: node(piece.a), b: node(piece.b), piece })).filter(e => e.a !== e.b);
  // A leader, a door swing's radius or a stray stroke has a free end: drop such pieces until only closed loops are left.
  for (let changed = true; changed;) {
    const degree = new Map<number, number>();
    for (const e of edges) { degree.set(e.a, (degree.get(e.a) ?? 0) + 1); degree.set(e.b, (degree.get(e.b) ?? 0) + 1); }
    const loops = edges.filter(e => degree.get(e.a)! > 1 && degree.get(e.b)! > 1);
    changed = loops.length !== edges.length;
    edges = loops;
  }
  if (!edges.length) return null;
  const parent = points.map((_, i) => i);
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (const e of edges) parent[root(e.a)] = root(e.b);
  const groups = new Map<number, Piece[]>();
  for (const e of edges) { const r = root(e.a), list = groups.get(r); if (list) list.push(e.piece); else groups.set(r, [e.piece]); }
  const [tx, ty, tw, th] = target.box, inset = target.size * 0.2;
  const middle: Point = [tx + tw / 2, ty + th / 2];
  let best: { group: Piece[]; box: Rect; area: number } | null = null;
  for (const group of groups.values()) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of group) for (const [x, y] of [p.a, p.b]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    // Bigger than the text's height both ways, and holding the text (its box's edges are a little loose: side bearings, the space above capitals).
    if (x1 - x0 < target.size * 0.9 || y1 - y0 < target.size * 0.9) continue;
    if (x0 > tx + inset || x1 < tx + tw - inset || y0 > ty + inset || y1 < ty + th - inset) continue;
    if (!around(group, middle)) continue;
    const area = (x1 - x0) * (y1 - y0);
    if (!best || area < best.area) best = { group, box: [x0, y0, x1 - x0, y1 - y0], area };
  }
  return best && { kind: shapeOf(best.group, best.box, pieces, tol), box: best.box };
}

/** Whether the pieces close around a point: a line from it crosses them going right, left, down and up. */
function around(pieces: Piece[], [cx, cy]: Point): boolean {
  let right = false, left = false, down = false, up = false;
  for (const { a, b } of pieces) {
    if ((a[1] - cy) * (b[1] - cy) <= 0 && a[1] !== b[1]) { const x = a[0] + (cy - a[1]) * (b[0] - a[0]) / (b[1] - a[1]); if (x > cx) right = true; else if (x < cx) left = true; }
    if ((a[0] - cx) * (b[0] - cx) <= 0 && a[0] !== b[0]) { const y = a[1] + (cx - a[0]) * (b[1] - a[1]) / (b[0] - a[0]); if (y > cy) down = true; else if (y < cy) up = true; }
    if (right && left && down && up) return true;
  }
  return false;
}

/** The corners of the smallest convex outline around the points, in order (Andrew's monotone chain). */
function hull(all: Point[]): Point[] {
  const pts = [...new Map(all.map(p => [`${p[0].toFixed(2)},${p[1].toFixed(2)}`, p])).values()].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  if (pts.length < 3) return pts;
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point[] = [], upper: Point[] = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (const p of [...pts].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Corners where the outline turns by more than 12°, after joining corners closer than a tenth of the outline's size. */
function corners(outline: Point[], size: number): Point[] {
  let pts = outline.filter((p, i) => Math.hypot(p[0] - outline[(i + 1) % outline.length][0], p[1] - outline[(i + 1) % outline.length][1]) > size * 0.1 || outline.length <= 3);
  for (let changed = true; changed && pts.length > 3;) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i + pts.length - 1) % pts.length], p = pts[i], next = pts[(i + 1) % pts.length];
      const a = Math.atan2(p[1] - prev[1], p[0] - prev[0]), b = Math.atan2(next[1] - p[1], next[0] - p[0]);
      const turn = Math.abs(((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      if (turn < (12 * Math.PI) / 180) { pts = pts.filter((_, j) => j !== i); changed = true; break; }
    }
  }
  return pts;
}

/** A closed outline's shape, by how much of it is curved and, for straight ones, by its corners. */
function shapeOf(group: Piece[], [x, y, w, h]: Rect, nearby: Piece[], tol: number): SymbolKind {
  const total = group.reduce((s, p) => s + length(p), 0), curved = group.filter(p => p.curve).reduce((s, p) => s + length(p), 0);
  const round = Math.abs(w / h - 1) <= 0.15;
  if (curved >= 0.6 * total) {
    // A line across its middle: a split bubble (a detail or section callout, or a two-part door tag).
    const split = nearby.some(p => !p.curve && Math.abs(p.b[1] - p.a[1]) <= 0.1 * length(p) && length(p) >= 0.75 * w &&
      Math.abs((p.a[1] + p.b[1]) / 2 - (y + h / 2)) <= 0.2 * h && Math.min(p.a[0], p.b[0]) >= x - tol && Math.max(p.a[0], p.b[0]) <= x + w + tol);
    return split ? "split circle" : round ? "circle" : "oval";
  }
  if (curved >= 0.1 * total) {
    // Straight sides of some length, one per line they lie on: two for an oval's flat sides, four for a rounded box.
    const lines: { angle: number; offset: number }[] = [];
    for (const p of group) {
      if (p.curve || length(p) < 0.2 * Math.min(w, h)) continue;
      const angle = Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]), dir = ((angle % Math.PI) + Math.PI) % Math.PI;
      const offset = -(p.a[0] - x - w / 2) * Math.sin(dir) + (p.a[1] - y - h / 2) * Math.cos(dir);
      if (!lines.some(l => Math.abs(l.angle - dir) < 0.09 && Math.abs(l.offset - offset) < tol * 2)) lines.push({ angle: dir, offset });
    }
    return lines.length <= 2 ? "oval" : "rounded box";
  }
  const outline = corners(hull(group.flatMap(p => [p.a, p.b])), Math.min(w, h));
  // A circle drawn as many short lines.
  if (outline.length >= 10) return round ? "circle" : "oval";
  if (outline.length === 3) return "triangle";
  if (outline.length === 6) return "hexagon";
  if (outline.length === 8) return "octagon";
  if (outline.length === 4) {
    // A box's sides run along the sheet; a diamond's corners sit on the middles of its bounds' sides, however squat it is.
    const along = outline.every((p, i) => { const q = outline[(i + 1) % 4], d = Math.hypot(q[0] - p[0], q[1] - p[1]); return Math.abs(q[0] - p[0]) <= 0.08 * d || Math.abs(q[1] - p[1]) <= 0.08 * d; });
    if (along) return "box";
    const edge = 2 * tol;
    const middles = outline.every(([px, py]) => ((Math.abs(px - x) < edge || Math.abs(px - x - w) < edge) && Math.abs(py - y - h / 2) < 0.15 * h)
      || ((Math.abs(py - y) < edge || Math.abs(py - y - h) < edge) && Math.abs(px - x - w / 2) < 0.15 * w));
    if (middles) return "diamond";
  }
  return "polygon";
}

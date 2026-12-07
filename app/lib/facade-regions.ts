// Facade material areas on an exterior elevation (Marcel, 4 Dec 2026: "Exterior Model ... with the facade finishes").
// The elevation is split along its drawn outlines (the dark lines: panel edges, window frames, bands), and each enclosed
// area is described by its hatch: how much light-gray ink it holds and which way that ink runs. A material's tag or note
// arrow names the area it sits in; areas with the same hatch take the same name (lib/facade-materials).
// Works on a raster of the view, because Revit often exports elevations as image tiles (Project 1's A4.1 is 370 tiles),
// with the sheet's own dark strokes added where it has vectors, so thin outlines are never lost to anti-aliasing.
// Pure: runs in the browser and in Node (scripts/score-facade.mjs).

/** A grayscale raster, row by row, 0 black to 255 white. */
export type Gray = { width: number; height: number; data: Uint8Array };

/**
 * Pixels darker than OUTLINE_MAX are outline; lighter ink up to HATCH_MAX is hatch or fill. Edges drawn in mid-gray (up to
 * EDGE_MAX) count as outline only on long straight runs: Revit draws a wall's end and its parapet in gray about 120 to
 * 145 (Project 1, A4.1), lighter than its outlines but darker than its brick coursing (160 to 200).
 */
export const OUTLINE_MAX = 110, EDGE_MAX = 150, HATCH_MAX = 236;

/**
 * Pixels darker than `max` on a straight run across or down at least `run` pixels long (a pixel above or below, or beside,
 * counts as on the run, so anti-aliased and slightly slanted lines keep their length).
 */
export function longStraightRuns(image: Gray, run: number, max = EDGE_MAX): Uint8Array {
  const { width, height, data } = image;
  const dark = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && data[y * width + x] < max;
  const keep = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const on = x < width && (dark(x, y) || dark(x, y - 1) || dark(x, y + 1));
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (x - start >= run) for (let k = start; k < x; k++) if (dark(k, y)) keep[y * width + k] = 1;
        start = -1;
      }
    }
  }
  for (let x = 0; x < width; x++) {
    let start = -1;
    for (let y = 0; y <= height; y++) {
      const on = y < height && (dark(x, y) || dark(x - 1, y) || dark(x + 1, y));
      if (on && start < 0) start = y;
      if (!on && start >= 0) {
        if (y - start >= run) for (let k = start; k < y; k++) if (dark(x, k)) keep[k * width + x] = 1;
        start = -1;
      }
    }
  }
  return keep;
}

/** A stroke in raster pixels (already scaled from page points). */
export type PixelStroke = { a: [number, number]; b: [number, number]; width: number };

/** The sheet's dark strokes are outlines; light-gray ones are hatch. `color` is pdf.js's "#rrggbb". */
export function isOutlineStroke(stroke: { color: string }): boolean {
  const hex = /^#([0-9a-f]{6})$/i.exec(stroke.color);
  if (!hex) return true;
  const n = parseInt(hex[1], 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < OUTLINE_MAX;
}

/** Strokes drawn into a mask at least one pixel wide (Bresenham, thickened). */
export function drawStrokes(mask: Uint8Array, width: number, height: number, strokes: PixelStroke[]) {
  for (const { a, b, width: w } of strokes) {
    const r = Math.max(0, Math.round(w / 2 - .5));
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
    for (let i = 0; i <= n; i++) {
      const x = Math.round(a[0] + (b[0] - a[0]) * i / n), y = Math.round(a[1] + (b[1] - a[1]) * i / n);
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const px = x + dx, py = y + dy;
        if (px >= 0 && py >= 0 && px < width && py < height) mask[py * width + px] = 1;
      }
    }
  }
}

/**
 * Dark pixels in a connected line (8-connected) that reaches at least `run` pixels across or down, whatever its shape:
 * panel edges, frames, bands, curved copings and slanted edges stay; brick head joints, stipple and lettering are short
 * pieces of their own, so they drop out.
 */
export function longDarkLines(image: Gray, run: number): Uint8Array {
  const { width, height, data } = image;
  const keep = new Uint8Array(width * height), seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height), piece: number[] = [];
  for (let start = 0; start < data.length; start++) {
    if (seen[start] || data[start] >= OUTLINE_MAX) continue;
    let top = 0, x0 = width, y0 = height, x1 = -1, y1 = -1;
    piece.length = 0;
    stack[top++] = start; seen[start] = 1;
    while (top) {
      const i = stack[--top], x = i % width, y = (i - x) / width;
      piece.push(i);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (!seen[j] && data[j] < OUTLINE_MAX) { seen[j] = 1; stack[top++] = j; }
      }
    }
    if (Math.max(x1 - x0, y1 - y0) + 1 >= run) for (const i of piece) keep[i] = 1;
  }
  return keep;
}

/**
 * Line pixels that belong to a family of evenly spaced parallel lines: at least `family` lines within `spacing` pixels on
 * either side, gaps within 40% of their mean. That is a hatch drawn in dark ink (2626's precast panels are ruled with
 * close vertical lines, its screen wall with horizontal ones), not an edge; its outermost lines stay, as the panel's edges.
 * A window's frame and sash lines are too few
 * and too uneven to count.
 */
export function hatchFamilies(mask: Uint8Array, width: number, height: number, spacing: number, family = 4): Uint8Array {
  const pattern = new Uint8Array(width * height);
  const scan = (count: number, length: number, at: (line: number, k: number) => number) => {
    for (let line = 0; line < count; line++) {
      const centres: number[] = [], spans: [number, number][] = [];
      for (let k = 0; k < length;) {
        if (!mask[at(line, k)]) { k++; continue; }
        const start = k;
        while (k < length && mask[at(line, k)]) k++;
        if (k - start <= 3) { centres.push((start + k - 1) / 2); spans.push([start, k]); }
      }
      // Centres come in order, so the lines within `spacing` of each are a sliding window.
      let lo = 0, hi = 0;
      for (let n = 0; n < centres.length; n++) {
        while (centres[n] - centres[lo] > spacing) lo++;
        while (hi + 1 < centres.length && centres[hi + 1] - centres[n] <= spacing) hi++;
        // The family's outermost lines are its edges (a ribbed panel's sides): a line counts only with lines on both sides.
        if (hi - lo < family || lo === n || hi === n) continue;
        let sum = 0;
        for (let m = lo + 1; m <= hi; m++) sum += centres[m] - centres[m - 1];
        const mean = sum / (hi - lo);
        let even = true;
        for (let m = lo + 1; m <= hi && even; m++) even = Math.abs(centres[m] - centres[m - 1] - mean) <= .4 * mean;
        if (even) for (let k = spans[n][0]; k < spans[n][1]; k++) pattern[at(line, k)] = 1;
      }
    }
  };
  // Vertical lines show as short crossings along each row; horizontal ones along each column.
  scan(height, width, (y, x) => y * width + x);
  scan(width, height, (x, y) => y * width + x);
  return pattern;
}

/**
 * Which strokes are dashes of a dashed line: grid lines, level lines and other annotation drawn as rows of separate short
 * strokes (neither Project 1's nor 2626's sheets use PDF dash settings). At least four short strokes (each under `dash`
 * points) on one straight line, each gap shorter than three dashes. Indices into `segments`.
 */
export function dashedStrokes(segments: { a: [number, number]; b: [number, number] }[], dash = 40): Set<number> {
  const lines = new Map<string, { i: number; from: number; to: number }[]>();
  segments.forEach(({ a, b }, i) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < .3 || length > dash) return;
    const angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI + 180) % 180;
    const heading = Math.round(angle) % 180, t = heading * Math.PI / 180;
    // The line's offset from the origin, perpendicular to it, in half points; position along it.
    const offset = Math.round((-a[0] * Math.sin(t) + a[1] * Math.cos(t)) * 2);
    const along = (p: [number, number]) => p[0] * Math.cos(t) + p[1] * Math.sin(t);
    const key = `${heading}:${offset}`;
    const list = lines.get(key) ?? [];
    list.push({ i, from: Math.min(along(a), along(b)), to: Math.max(along(a), along(b)) });
    lines.set(key, list);
  });
  const dashed = new Set<number>();
  for (const list of lines.values()) {
    if (list.length < 4) continue;
    list.sort((p, q) => p.from - q.from);
    let run = [list[0]];
    const close = () => { if (run.length >= 4) for (const d of run) dashed.add(d.i); };
    for (let k = 1; k < list.length; k++) {
      const previous = run[run.length - 1], gap = list[k].from - previous.to;
      if (gap > .2 && gap < 3 * Math.max(previous.to - previous.from, list[k].to - list[k].from, 2)) run.push(list[k]);
      else { close(); run = [list[k]]; }
    }
    close();
  }
  return dashed;
}

/**
 * The outline mask: long dark lines (longDarkLines, at least `run` pixels), mid-gray straight edges at least three times
 * that long (longStraightRuns), and the given dark strokes, less any dark hatch (hatchFamilies, lines `spacing` pixels or
 * closer) and less the `erase` strokes (dashed annotation lines, drawn 3 px wide), grown by `close` pixels to shut small
 * gaps where two lines nearly meet.
 */
export function outlineMask(image: Gray, strokes: PixelStroke[] = [], run = 12, close = 2, spacing = 24, erase: PixelStroke[] = []): Uint8Array {
  const { width, height } = image;
  let mask = longDarkLines(image, run);
  const edges = longStraightRuns(image, run * 3);
  for (let i = 0; i < mask.length; i++) if (edges[i]) mask[i] = 1;
  drawStrokes(mask, width, height, strokes);
  const pattern = hatchFamilies(mask, width, height, spacing);
  for (let i = 0; i < mask.length; i++) if (pattern[i]) mask[i] = 0;
  if (erase.length) {
    const wiped = new Uint8Array(width * height);
    drawStrokes(wiped, width, height, erase.map(stroke => ({ ...stroke, width: Math.max(stroke.width, 3) })));
    for (let i = 0; i < mask.length; i++) if (wiped[i]) mask[i] = 0;
  }
  for (let pass = 0; pass < close; pass++) {
    const grown = mask.slice();
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) continue;
      if ((x > 0 && mask[y * width + x - 1]) || (x < width - 1 && mask[y * width + x + 1]) ||
        (y > 0 && mask[(y - 1) * width + x]) || (y < height - 1 && mask[(y + 1) * width + x])) grown[y * width + x] = 1;
    }
    mask = grown;
  }
  return mask;
}

/** One enclosed area: its pixels' count and box, and its hatch (light ink per pixel, and the share of it running across). */
export type Region = {
  id: number; area: number; box: [number, number, number, number];
  /** Mean light-gray ink, 0 (blank) to 1. */
  ink: number;
  /** Of the hatch pixels, the share whose neighbours run left-right, up-down and on the diagonals. */
  across: number; down: number; diagonal: number;
  /** Touches the raster's edge (the sky and the paper around the drawing). */
  open: boolean;
};

/** A hatch's description, as a region's: light ink per pixel and the share running each way. */
export type Hatch = Pick<Region, "ink" | "across" | "down" | "diagonal">;

/** The hatch of a whole image (the inside of a legend swatch), described as regionsOf describes an area. */
export function hatchOf(image: Gray): Hatch {
  const all = new Uint8Array(image.width * image.height);
  const { regions } = regionsOf(image, all);
  const r = regions[0];
  return r ? { ink: r.ink, across: r.across, down: r.down, diagonal: r.diagonal } : { ink: 0, across: 0, down: 0, diagonal: 0 };
}

/** Connected areas between the outlines (4-connected). `labels` holds each pixel's region id, or -1 on an outline. */
export function regionsOf(image: Gray, mask: Uint8Array): { labels: Int32Array; regions: Region[] } {
  const { width, height, data } = image;
  const labels = new Int32Array(width * height).fill(-1);
  const regions: Region[] = [];
  const stack = new Int32Array(width * height);
  const hatch = (i: number) => data[i] >= OUTLINE_MAX && data[i] < HATCH_MAX;
  for (let start = 0; start < labels.length; start++) {
    if (mask[start] || labels[start] !== -1) continue;
    const id = regions.length;
    let top = 0, area = 0, ink = 0, across = 0, down = 0, diagonal = 0, open = false;
    let x0 = width, y0 = height, x1 = 0, y1 = 0;
    const visit = (j: number) => { if (!mask[j] && labels[j] === -1) { labels[j] = id; stack[top++] = j; } };
    stack[top++] = start; labels[start] = id;
    while (top) {
      const i = stack[--top], x = i % width, y = (i - x) / width;
      area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) open = true;
      if (hatch(i)) {
        ink += (255 - data[i]) / 255;
        const h = (x > 0 && hatch(i - 1) ? 1 : 0) + (x < width - 1 && hatch(i + 1) ? 1 : 0);
        const v = (y > 0 && hatch(i - width) ? 1 : 0) + (y < height - 1 && hatch(i + width) ? 1 : 0);
        const d = (x > 0 && y > 0 && hatch(i - width - 1) ? 1 : 0) + (x < width - 1 && y < height - 1 && hatch(i + width + 1) ? 1 : 0) +
          (x < width - 1 && y > 0 && hatch(i - width + 1) ? 1 : 0) + (x > 0 && y < height - 1 && hatch(i + width - 1) ? 1 : 0);
        if (h > v && h * 2 > d) across++; else if (v > h && v * 2 > d) down++; else if (d) diagonal++;
      }
      if (x > 0) visit(i - 1); if (x < width - 1) visit(i + 1); if (y > 0) visit(i - width); if (y < height - 1) visit(i + width);
    }
    const lines = across + down + diagonal || 1;
    regions.push({ id, area, box: [x0, y0, x1 - x0 + 1, y1 - y0 + 1], ink: ink / area, across: across / lines, down: down / lines, diagonal: diagonal / lines, open });
  }
  return { labels, regions };
}

/**
 * A material named at a point of the view: a tag on the facade, or where a note's arrow ends. Index into the materials.
 * `loose`: the AI's place for an arrow that no drawn arrowhead confirmed. It names the area it falls in, but its name doesn't
 * spread to like areas: one stray point on the brick would otherwise make all the brick cast stone.
 */
export type Seed = { material: number; at: [number, number]; weight: number; basis: "tag" | "note"; loose?: boolean };

/**
 * The area a point names. A tag sits in its own small outline (the hexagon round "PCP", a window tag's box): that and
 * any area under `minArea` is passed over for the area around it, the commonest on the first ring of samples (6 to 48
 * pixels out) that meets one. -1 when nothing is near.
 */
export function regionAt(labels: Int32Array, regions: Region[], width: number, height: number, at: [number, number], minArea: number): number {
  const ok = (id: number) => id >= 0 && !regions[id].open && regions[id].area >= minArea;
  const sample = (x: number, y: number) => {
    const px = Math.round(x), py = Math.round(y);
    return px < 0 || py < 0 || px >= width || py >= height ? -1 : labels[py * width + px];
  };
  const here = sample(at[0], at[1]);
  if (ok(here)) return here;
  for (const r of [6, 12, 18, 24, 36, 48]) {
    const counts = new Map<number, number>();
    for (let k = 0; k < 24; k++) {
      const id = sample(at[0] + r * Math.cos(k * Math.PI / 12), at[1] + r * Math.sin(k * Math.PI / 12));
      if (ok(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    if (counts.size) return [...counts].sort((p, q) => q[1] - p[1])[0][0];
  }
  return -1;
}

export type RegionBasis = "tag" | "note" | "hatch" | "band" | "legend" | "";
/** Each region's material (-1 none) and how it got it. */
export type Naming = { material: Int32Array; basis: RegionBasis[] };

/**
 * How far apart two hatches are: the share of their ink running each way, and half their relative ink (how dark a hatch
 * draws shifts with the drawing's resolution, a legend swatch against its elevation, more than which way it runs). 0 is
 * the same hatch.
 */
export function hatchDistance(a: Hatch, b: Hatch): number {
  const ink = Math.abs(a.ink - b.ink) / Math.max(a.ink, b.ink, .01);
  return .5 * ink + Math.abs(a.across - b.across) + Math.abs(a.down - b.down) + Math.abs(a.diagonal - b.diagonal);
}
/** Light ink below this is a blank area: glass, plain precast, cast stone. Its hatch says nothing about its material. */
export const BLANK_INK = .02;

/**
 * Names the areas: seeds vote for the area they fall in (`seeded`, from regionAt). Then hatched areas no seed reached
 * take the material of the nearest seeded hatch within `match` (running bond with running bond, Flemish with Flemish), and
 * blank ones take a seeded blank area's material when they span the same height band (cast stone bands, storefront panes
 * in a row), within `band` pixels at top and bottom; the nearest such area across wins.
 */
export function nameRegions(regions: Region[], seeds: Seed[], seeded: number[], options: { minArea: number; band: number; match?: number; spreads?: (material: number) => boolean; swatches?: { material: number; hatch: Hatch }[] }): Naming {
  const material = new Int32Array(regions.length).fill(-1), basis: RegionBasis[] = regions.map(() => "");
  const votes = new Map<number, Map<number, number>>();
  seeds.forEach((seed, i) => {
    const id = seeded[i];
    if (id < 0) return;
    const tally = votes.get(id) ?? new Map<number, number>();
    tally.set(seed.material, (tally.get(seed.material) ?? 0) + seed.weight);
    votes.set(id, tally);
  });
  const firm = new Set<number>();
  for (const [id, tally] of votes) {
    const [best] = [...tally].sort((p, q) => q[1] - p[1])[0];
    material[id] = best;
    basis[id] = seeds.some((s, i) => seeded[i] === id && s.basis === "tag" && s.material === best) ? "tag" : "note";
    if (seeds.some((s, i) => seeded[i] === id && s.material === best && !s.loose)) firm.add(id);
  }
  const usable = (r: Region) => !r.open && r.area >= options.minArea;
  const named = regions.filter(r => material[r.id] >= 0 && firm.has(r.id));
  // Only cladding spreads by its hatch: a railing's pickets look like a ribbed panel, and a window's sash lines like a joint
  // pattern, so railings, windows and doors are named only where a tag or note marks them (2626's R1 had spread onto its
  // ribbed precast pilasters).
  const spreads = options.spreads ?? (() => true);
  const hatched = named.filter(r => r.ink >= BLANK_INK && spreads(material[r.id])), blank = named.filter(r => r.ink < BLANK_INK);
  // A sparse hatch (a few joint or swing lines) says less than a dense one, so it must match more closely.
  const match = (r: Region) => (options.match ?? .35) * (r.ink < .08 ? .45 : 1);
  for (const r of regions) {
    if (material[r.id] >= 0 || !usable(r)) continue;
    if (r.ink >= BLANK_INK) {
      // Every named area with a like hatch votes, the nearer by far the louder (1 / distance squared): one stray name on the
      // brick is outvoted by the brick's own notes, and a close match (Flemish bond to Flemish bond) beats several looser ones.
      const votes = new Map<number, number>();
      for (const n of hatched) {
        const d = hatchDistance(r, n);
        if (d < match(r)) votes.set(material[n.id], (votes.get(material[n.id]) ?? 0) + 1 / (d + .02) ** 2);
      }
      if (votes.size) { material[r.id] = [...votes].sort((p, q) => q[1] - p[1])[0][0]; basis[r.id] = "hatch"; continue; }
      // Samples: the legend's swatches and the hatches other views named. A hatch no tag or note on this view reached takes
      // the material its samples vote for, the same way, a little stricter.
      const sampled = new Map<number, number>();
      for (const sample of options.swatches ?? []) {
        if (sample.hatch.ink < BLANK_INK || !spreads(sample.material)) continue;
        const d = hatchDistance(r, sample.hatch);
        if (d < match(r) * .85) sampled.set(sample.material, (sampled.get(sample.material) ?? 0) + 1 / (d + .02) ** 2);
      }
      if (sampled.size) { material[r.id] = [...sampled].sort((p, q) => q[1] - p[1])[0][0]; basis[r.id] = "legend"; }
      continue;
    }
    // Blank: the same height band (a cast stone band, a row of storefront panes), else the same column with a like
    // height (the stacked panels of a copper strip). Seeded areas only, nearest first.
    const [x, y, w, h] = r.box, near = (a: number, b: number) => Math.abs(a - b) <= options.band;
    let best = -1, bestGap = Infinity;
    for (const n of blank) {
      const [nx, ny, nw, nh] = n.box;
      const row = near(ny, y) && near(ny + nh, y + h), column = near(nx, x) && near(nx + nw, x + w) && Math.abs(nh - h) <= .25 * Math.max(nh, h);
      if (!row && !column) continue;
      const gap = row ? Math.abs(nx + nw / 2 - (x + w / 2)) : Math.abs(ny + nh / 2 - (y + h / 2)) + 1e6;
      if (gap < bestGap) { bestGap = gap; best = n.id; }
    }
    if (best >= 0) { material[r.id] = material[best]; basis[r.id] = "band"; }
  }
  return { material, basis };
}

/**
 * The view's pixels by material: every pixel of a named area takes its material, and the outlines between areas are shared
 * out to the areas beside them (grown `passes` pixels), so the areas meet and their square feet add up to the facade.
 */
export function materialPixels(labels: Int32Array, naming: Naming, width: number, height: number, passes: number): Int16Array {
  let out = new Int16Array(width * height).fill(-1);
  for (let i = 0; i < labels.length; i++) if (labels[i] >= 0) out[i] = naming.material[labels[i]];
  const outline = new Uint8Array(width * height);
  for (let i = 0; i < labels.length; i++) if (labels[i] < 0) outline[i] = 1;
  for (let pass = 0; pass < passes; pass++) {
    const next = out.slice();
    let changed = false;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!outline[i] || out[i] >= 0) continue;
      const v = x > 0 && out[i - 1] >= 0 ? out[i - 1] : x < width - 1 && out[i + 1] >= 0 ? out[i + 1] : y > 0 && out[i - width] >= 0 ? out[i - width] : y < height - 1 && out[i + width] >= 0 ? out[i + width] : -1;
      if (v >= 0) { next[i] = v; changed = true; }
    }
    out = next;
    if (!changed) break;
  }
  return out;
}

/** A grid of `cell`-pixel squares over the view, each the commonest material among its pixels (-1 when mostly none). */
export function materialCells(pixels: Int16Array, width: number, height: number, cell: number): { cells: Int16Array; cols: number; rows: number } {
  const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell), cells = new Int16Array(cols * rows).fill(-1);
  const counts = new Map<number, number>();
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    counts.clear();
    let total = 0;
    for (let y = r * cell; y < Math.min(height, (r + 1) * cell); y++) for (let x = c * cell; x < Math.min(width, (c + 1) * cell); x++) {
      const v = pixels[y * width + x];
      total++;
      if (v >= 0) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    let best = -1, most = 0;
    for (const [v, n] of counts) if (n > most) { most = n; best = v; }
    if (most * 2 >= total) cells[r * cols + c] = best;
  }
  return { cells, cols, rows };
}

/** Whether a point falls straight in a usable area (not on an outline, in a tag's box or out in the paper). */
export function landsIn(labels: Int32Array, regions: Region[], width: number, height: number, at: [number, number], minArea: number): boolean {
  const x = Math.round(at[0]), y = Math.round(at[1]);
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  const id = labels[y * width + x];
  return id >= 0 && !regions[id].open && regions[id].area >= minArea;
}

/**
 * Thin bands put back: closing gaps `close` pixels wide swallows a band narrower than twice that (a cast stone cap or
 * header, a floor band). The areas of a finer split (`fine`, closing one pixel) that are blank, thin (under `thin` pixels
 * across, at least three times as long), closed there, and mostly outline in the coarse split, are laid over it as areas
 * of their own. Hatched areas never are: a finer split cuts brick into strips that are only joints.
 */
export function withThinBands(coarse: { labels: Int32Array; regions: Region[] }, fine: { labels: Int32Array; regions: Region[] }, thin: number, minArea: number): { labels: Int32Array; regions: Region[] } {
  const candidates = new Set(fine.regions.filter(r => {
    const [, , w, h] = r.box;
    return !r.open && r.ink < BLANK_INK && r.area >= minArea / 2 && Math.min(w, h) <= thin && Math.max(w, h) >= 3 * Math.min(w, h);
  }).map(r => r.id));
  if (!candidates.size) return coarse;
  const swallowed = new Map<number, number>();
  for (let i = 0; i < fine.labels.length; i++) {
    const id = fine.labels[i];
    if (candidates.has(id) && coarse.labels[i] < 0) swallowed.set(id, (swallowed.get(id) ?? 0) + 1);
  }
  const labels = coarse.labels.slice(), regions = [...coarse.regions], added = new Map<number, number>();
  for (const id of candidates) {
    if ((swallowed.get(id) ?? 0) < .6 * fine.regions[id].area) continue;
    added.set(id, regions.length);
    regions.push({ ...fine.regions[id], id: regions.length });
  }
  if (!added.size) return coarse;
  for (let i = 0; i < labels.length; i++) {
    const id = fine.labels[i];
    if (id >= 0 && added.has(id)) labels[i] = added.get(id)!;
  }
  return { labels, regions };
}

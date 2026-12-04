// Sizes of the window, storefront and louver types an elevation's tags name (Marcel, 4 Dec 2026, item 4: "windows (W1…)"),
// read from the type elevations on a window schedule or legend sheet. 2626's A1015 "WINDOW LEGEND" draws each type with its
// overall width dimensioned above it, its height beside it and its tag (W1, W6.1, SF1, L1) under it. A size counts only when
// both dimensions sit on a drawn frame whose four edges are all there and agree on one scale, so a sash or a vent inside
// the frame never passes for the window. Pure.

import { drawingLengthFeet, type DrawingTextRun } from "./drawing-dimensions";
import { edgeCoverage } from "./glazing-detail-references";
import { dimensionLabels, type DimensionSpan } from "./model-scoreboard";
import type { Point, Segment } from "./plan-vectors";

export type OpeningTypeSize = { tag: string; width: number; height: number; widthLabel: string; heightLabel: string; quote: string };

/** A type's tag as printed under its elevation: W1, W6.1, SF1, CW-2, L3. */
export const TYPE_CAPTION = /^(?:W|SF|CW|L|LV)-?\d{1,3}(?:\.\d{1,2})?[A-Z]?$/;
/** How far (points) a frame's dimension lines may stand off it, and its tag sit below it. */
const STAND_OFF = 40, CAPTION_GAP = 60;

type Dim = { axis: 0 | 1; from: number; to: number; at: number; feet: number; label: string };
type Frame = { w: Dim; v: Dim; area: number };

/** The same tag however it is printed: "W-1" and "w1" are W1. */
export const typeKey = (tag: string) => tag.trim().toUpperCase().replace(/^([A-Z]+)-(?=\d)/, "$1");

/**
 * Dimension strings drawn with slash ticks: a thin straight line with a heavier diagonal tick at each witness line. A tick
 * is one stroke across the line or two half strokes from its centre (2626's A1015 draws 4.5 pt halves, longer than the
 * scoreboard's dimension reader takes). Each pair of neighbouring ticks on a line is one span, in points.
 */
export function tickedSpans(segments: Segment[]): DimensionSpan[] {
  const strokes = segments.filter(s => {
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], length = Math.hypot(dx, dy);
    return length >= 1.5 && length <= 10 && s.width >= .5 && Math.abs(Math.abs(Math.atan2(dy, dx) * 180 / Math.PI) % 90 - 45) <= 8;
  });
  // Half strokes start at a shared centre; a whole stroke's centre is its middle.
  const starts = new Map<string, number>();
  for (const s of strokes) { const k = s.a.map(Math.round).join(","); starts.set(k, (starts.get(k) ?? 0) + 1); }
  const ticks: Point[] = strokes.map(s => (starts.get(s.a.map(Math.round).join(",")) ?? 0) >= 2 ? s.a : [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]);
  const centres = ticks.filter((t, i) => ticks.findIndex(o => near(o, t)) === i);
  const spans: DimensionSpan[] = [], seen = new Set<string>();
  for (const s of segments) {
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], length = Math.hypot(dx, dy);
    if (length < 10 || s.width >= .7 || Math.min(Math.abs(dx), Math.abs(dy)) > .25) continue;
    const ux = dx / length, uy = dy / length;
    const on = centres.map(t => ({ t, along: (t[0] - s.a[0]) * ux + (t[1] - s.a[1]) * uy, off: Math.abs((t[0] - s.a[0]) * uy - (t[1] - s.a[1]) * ux) }))
      .filter(({ along, off }) => off < .5 && along >= -.5 && along <= length + .5).sort((p, q) => p.along - q.along);
    for (let i = 0; i + 1 < on.length; i++) {
      const a = on[i].t, b = on[i + 1].t, gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const key = [a, b].map(p => p.map(Math.round).join(",")).sort().join("|");
      if (gap < 3 || seen.has(key)) continue;
      seen.add(key);
      spans.push({ a, b, feet: gap });
    }
  }
  return spans;
}

const near = (p: Point, q: Point) => Math.abs(p[0] - q[0]) < .3 && Math.abs(p[1] - q[1]) < .3;

/** Each captioned type elevation's overall width and height, in feet, as dimensioned on the sheet. */
export function legendTypeSizes(text: DrawingTextRun[], segments: Segment[]): OpeningTypeSize[] {
  const spans = tickedSpans(segments), labels = dimensionLabels(spans, text);
  const dims: Dim[] = spans.flatMap((span, i) => {
    const feet = drawingLengthFeet(labels[i]);
    if (feet === null || feet < 1 || feet > 60) return [];
    const { a, b } = span, axis = Math.abs(a[0] - b[0]) > Math.abs(a[1] - b[1]) ? 0 : 1, across = axis === 0 ? 1 : 0;
    if (Math.abs(a[across] - b[across]) > .25) return [];
    return [{ axis, from: Math.min(a[axis], b[axis]), to: Math.max(a[axis], b[axis]), at: (a[across] + b[across]) / 2, feet, label: labels[i] }];
  });
  const widths = dims.filter(d => d.axis === 0), heights = dims.filter(d => d.axis === 1);
  const frames: Frame[] = widths.flatMap(w => heights.flatMap(v => {
    // The width's line runs above the frame's top; the height's beside it, clear of the frame.
    if (w.at >= v.from || v.from - w.at > STAND_OFF) return [];
    if (v.at >= w.from - 2 && v.at <= w.to + 2) return [];
    if (Math.min(Math.abs(v.at - w.from), Math.abs(v.at - w.to)) > STAND_OFF) return [];
    const across = (w.to - w.from) / w.feet, down = (v.to - v.from) / v.feet;
    if (Math.abs(across / down - 1) > .03) return [];
    const edges = [
      edgeCoverage(segments, 0, w.from, v.from, v.to), edgeCoverage(segments, 0, w.to, v.from, v.to),
      edgeCoverage(segments, 1, v.from, w.from, w.to), edgeCoverage(segments, 1, v.to, w.from, w.to),
    ];
    return edges.every(cover => cover >= .85) ? [{ w, v, area: (w.to - w.from) * (v.to - v.from) }] : [];
  }));
  const captions = text.filter(run => Math.abs(run.a[1] - run.b[1]) < .5 && run.b[0] > run.a[0] && TYPE_CAPTION.test(run.text.trim().toUpperCase()));
  // Each frame belongs to the nearest tag printed just under it; each tag takes the largest of its frames (the overall).
  const best = new Map<DrawingTextRun, Frame>();
  for (const frame of frames) {
    const { w, v } = frame;
    const below = captions.filter(c => c.a[1] > v.to && c.a[1] - v.to <= CAPTION_GAP && (c.a[0] + c.b[0]) / 2 >= w.from - 20 && (c.a[0] + c.b[0]) / 2 <= w.to + 20)
      .sort((p, q) => p.a[1] - q.a[1]);
    const caption = below[0];
    if (!caption) continue;
    const known = best.get(caption);
    if (!known || frame.area > known.area) best.set(caption, frame);
  }
  const sizes = [...best].map(([caption, { w, v }]) => ({
    tag: typeKey(caption.text), width: w.feet, height: v.feet, widthLabel: w.label.trim(), heightLabel: v.label.trim(), quote: caption.text.trim(),
  }));
  // A tag printed twice with two sizes says nothing for certain.
  return sizes.filter(size => sizes.every(other => other.tag !== size.tag || other.width === size.width && other.height === size.height))
    .filter((size, i, all) => all.findIndex(other => other.tag === size.tag) === i)
    .sort((a, b) => a.tag.localeCompare(b.tag, "en", { numeric: true }));
}

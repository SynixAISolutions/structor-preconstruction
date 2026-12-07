// One exterior elevation view read into facade materials (Marcel, 4 Dec 2026, item 4): the view's pixels and the sheet's
// strokes give the areas (lib/facade-regions); the AI's reading of its notes and level lines, and the PDF's own text where
// it has some, name them and set their heights. Pure, so scripts/score-facade.mjs runs exactly what the browser runs
// (lib/facade-reading-client gathers the inputs).

import { BLANK_INK, dashedStrokes, HATCH_MAX, isOutlineStroke, landsIn, materialCells, materialPixels, nameRegions, OUTLINE_MAX, outlineMask, regionAt, regionsOf, withThinBands, type Gray, type Hatch, type PixelStroke, type Seed } from "./facade-regions";
import { elevationFacing, encodeGrid, materialKey, materialKind, materialName, type FacadeElevation, type FacadeMaterial } from "./facade-materials";
import type { PlanSource } from "./schematic-model";
import { sectionDatumLevel } from "./section-datums";

type Stroke = { a: [number, number]; b: [number, number]; width: number; color: string };
type At = [number, number];

export type ElevationViewInput = {
  title: string;
  source: PlanSource;
  /** The view on the sheet, page fractions [x, y, width, height]. */
  view: [number, number, number, number];
  feetPerInch: number;
  /** The page's size in points, and its strokes (pdf.js, lib/plan-vectors) in page points. */
  page: { width: number; height: number };
  strokes: Stroke[];
  /** The page's small filled shapes (lib/plan-vectors fills), page points: the arrowheads on notes' leaders among them. */
  fills?: At[][];
  /** The view drawn at `pxPerPt` (renderStoredGray). */
  image: Gray;
  pxPerPt: number;
  /** The AI's reading of the view: points as fractions of the view. */
  levels: { name: string; elevation: number; at: At }[];
  notes: { text: string; tag: string; points: At[] }[];
  /** Tags in the PDF's own text inside the view (2626 has them; Project 1's text is drawn as lines). */
  textTags: { tag: string; at: At }[];
  legend: { tag: string; name: string; note: string }[];
  /**
   * Samples of hatch: the legend's swatches (lib/facade-regions hatchOf) by the entry they illustrate, and hatches the views
   * read before this one named (their `exemplars`), by material index.
   */
  swatches?: ({ tag: string; name: string; hatch: Hatch } | { material: number; hatch: Hatch })[];
};

/** Words that make an "other" note a material all the same: a panel, cladding or finish whose kind isn't listed. */
const MATERIAL_WORDS = /PANEL|CLADDING|VENEER|TILE|TERRA\s*COTTA|GFRC|\bGRC\b|PHENOLIC|\bHPL\b|FINISH|BOARD|SHINGLE|SOFFIT|FASCIA/;

/** Notes about something other than a material: joints and sealant, references, fixtures, signs and lettering. */
const NOT_MATERIAL = /^(?:\S*\s+)?(?:CONTROL|EXPANSION|MOVEMENT)\s+JOINT|\bSEALANT\b|BACKER ROD|^REF\b|^REF\.|^SEE\b|^ALIGN|DOWNSPOUT|SCUPPER|NOZZLE|\bELEC\b|ELECTRICAL|PANEL\s*B(?:OAR)?D|METER|TRANSFORMER|GENERATOR|LIGHT(?:ING| FIXTURE)|SIGNAGE|LETTERING|FOUNTAIN|PUSH BUTTON|HOSE BIB|BOLLARD|FLAG\s*POLE|KNOX BOX|CAMERA|EXHAUST|INTAKE|DIMENSION/;

/** A note's words for comparing two readings of it: ALUM is ALUMINUM, W/ is WITH, punctuation and TYP aside. */
const noteWords = (name: string) => new Set(materialKey(name.replace(/\bALUM\b\.?/g, "ALUMINUM").replace(/\bW\//g, "WITH ").replace(/&/g, " AND ")).split(" ").filter(Boolean));
const overlap = (a: Set<string>, b: Set<string>) => { let both = 0; for (const w of a) if (b.has(w)) both++; return both / (a.size + b.size - both || 1); };

/**
 * Elements that run as thin bands or small blocks: a note naming one can only name an area that is thin itself. An arrow
 * to a coping that lands in the brick below it would otherwise make the wall coping (Project 1's courtyard, 982 SF).
 */
const LINEAR = /COPING|\bCAP\b|HEADER|\bSILL\b|\bBAND\b|\bTRIM\b|FLASHING|LINTEL|SOLDIER|BELT\s*COURSE|CORNICE|GRAVEL STOP|EDGE/;

/** A note's head, the thing it names: before a comma, W/, WITH or AT ("BRICK, FLEMISH BOND W/ ... HEADER COURSES" is BRICK). */
const noteHead = (name: string) => name.split(/,|\sW\/|\sWITH\s|\sAT\s/)[0];

/** A window tag: W1, W12A. Its material is that window type's glazing. */
const WINDOW_TAG = /^W\d{1,3}(?:\.\d{1,2})?[A-Z]?$/;

/**
 * The arrowheads among a page's small filled shapes: triangles 2 to 20 points long with one sharp corner (under 50°). Each
 * gives its tip and the way it points, from the middle of its back to the tip.
 */
export function arrowTips(fills: At[][]): { tip: At; dir: At }[] {
  return fills.flatMap(shape => {
    const corners = shape.filter((p, i) => i === 0 || Math.hypot(p[0] - shape[i - 1][0], p[1] - shape[i - 1][1]) > .05);
    if (corners.length !== 3) return [];
    const sides = corners.map((p, i) => Math.hypot(corners[(i + 1) % 3][0] - p[0], corners[(i + 1) % 3][1] - p[1]));
    if (Math.max(...sides) > 20 || Math.min(...sides) < .3) return [];
    const angle = (i: number) => {
      const p = corners[i], q = corners[(i + 1) % 3], r = corners[(i + 2) % 3];
      const u = [q[0] - p[0], q[1] - p[1]], v = [r[0] - p[0], r[1] - p[1]];
      return Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1])))));
    };
    const sharp = [0, 1, 2].sort((i, j) => angle(i) - angle(j))[0];
    if (angle(sharp) > 50 * Math.PI / 180) return [];
    const tip = corners[sharp], back = corners.filter((_, i) => i !== sharp), mid = [(back[0][0] + back[1][0]) / 2, (back[0][1] + back[1][1]) / 2];
    const length = Math.hypot(tip[0] - mid[0], tip[1] - mid[1]) || 1;
    return [{ tip, dir: [(tip[0] - mid[0]) / length, (tip[1] - mid[1]) / length] as At }];
  });
}

/** How far (points) the AI's place for a note's arrow may be from the arrowhead drawn there. */
const SNAP_PT = 60;
/** How far (points) the AI's place for a level line may be from the dashed level line drawn there. */
const LEVEL_SNAP_PT = 15;

/**
 * The material a note or tag names, added to `materials` the first time: a legend tag gives the legend's name; a window
 * tag its own; a note its words (so "CAST STONE, TYP" on two views is one material). -1 when the words name nothing.
 */
export function noteMaterial(materials: FacadeMaterial[], legend: ElevationViewInput["legend"], text: string, tag: string, source: PlanSource): number {
  const code = (tag || (/^[A-Z]{1,4}\d{0,3}[A-Z]?$/.test(text.trim().toUpperCase()) ? text.trim().toUpperCase() : "")).toUpperCase();
  const entry = code ? legend.find(l => l.tag.toUpperCase() === code) : undefined;
  let id: string, name: string, note: string | undefined;
  if (entry) { id = code; name = entry.name.toUpperCase(); note = entry.note || undefined; }
  else if (code && WINDOW_TAG.test(code)) { id = code; name = `WINDOW TYPE ${code}`; }
  else {
    id = materialKey(text); name = materialName(text);
    if (!id || id.length < 3) return -1;
  }
  const found = materials.findIndex(m => m.id === id);
  if (found >= 0) return found;
  // A note about a joint, a reference, a fixture or a sign names no material, whatever it mentions ("CONTROL JOINT ... AT
  // BRICK" is not brick).
  if (!entry && NOT_MATERIAL.test(name)) return -1;
  const kind = WINDOW_TAG.test(id) ? "glass" : materialKind(`${name} ${note ?? ""}`);
  // A note that names no material (REF. ELECTRICAL FOR LIGHTING, a control joint, a downspout, a sign) names nothing.
  if (!entry && kind === "other" && !MATERIAL_WORDS.test(name)) return -1;
  // The same note read twice in other words ("ALUM STOREFRONT W/ GLAZED CORNER", "ALUMINUM STOREFRONT WITH INSIDE GLAZED
  // CORNER") is one material: most of the words of one kind in common.
  if (!entry && !WINDOW_TAG.test(id)) {
    const words = noteWords(name);
    const same = materials.findIndex(m => !m.tag && m.kind === kind && overlap(words, noteWords(m.name)) >= .75);
    if (same >= 0) return same;
  }
  materials.push({ id, name, ...(entry?.tag || WINDOW_TAG.test(id) ? { tag: id } : {}), ...(note ? { note } : {}), kind, source: { ...source, quote: entry ? `${entry.tag} ${entry.name}` : text } });
  return materials.length - 1;
}

/** A railing's pickets: 1 to 5 ft tall; at least this many in a run, no gap wider than a foot, the run 2 ft or longer. */
const PICKET_FT: [number, number] = [1, 5], PICKETS = 6, PICKET_GAP_FT = 1;
/** The tallest area a railing's tag or note may name when no pickets are drawn there (a glass railing's panel). */
const RAIL_TALL_FT = 6;

/**
 * The railing a tag or note marks, from its pickets as drawn (2626's "R1" slat railings): the run of short vertical strokes
 * of one height that the point sits on or just beside, out to the top and bottom rails drawn across it. Page points; null
 * where no such run is drawn (a glass railing). The areas a railing's tag lands in are the door or panel behind its
 * pickets, so the pickets say where the railing is.
 */
export function picketRun(strokes: { a: At; b: At }[], at: At, ptPerFt: number): { x: [number, number]; y: [number, number] } | null {
  const reach = ptPerFt * .75, groups: { y0: number; y1: number; xs: number[] }[] = [];
  for (const { a, b } of strokes) {
    const tall = Math.abs(a[1] - b[1]);
    if (Math.abs(a[0] - b[0]) > .3 || tall < PICKET_FT[0] * ptPerFt || tall > PICKET_FT[1] * ptPerFt) continue;
    const x = (a[0] + b[0]) / 2, y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    if (Math.abs(x - at[0]) > 20 * ptPerFt || at[1] < y0 - reach || at[1] > y1 + reach) continue;
    const group = groups.find(g => Math.abs(g.y0 - y0) <= 1 && Math.abs(g.y1 - y1) <= 1);
    if (group) group.xs.push(x); else groups.push({ y0, y1, xs: [x] });
  }
  let best: { x: [number, number]; y: [number, number]; count: number } | null = null;
  for (const { y0, y1, xs } of groups) {
    const sorted = [...xs].sort((p, q) => p - q).filter((x, i, all) => i === 0 || x - all[i - 1] > .2);
    // The run the point sits on: from the picket nearest it, out each way while the gaps stay under a foot.
    let i = 0;
    for (let j = 1; j < sorted.length; j++) if (Math.abs(sorted[j] - at[0]) < Math.abs(sorted[i] - at[0])) i = j;
    let lo = i, hi = i;
    while (lo > 0 && sorted[lo] - sorted[lo - 1] <= PICKET_GAP_FT * ptPerFt) lo--;
    while (hi < sorted.length - 1 && sorted[hi + 1] - sorted[hi] <= PICKET_GAP_FT * ptPerFt) hi++;
    const x: [number, number] = [sorted[lo], sorted[hi]], count = hi - lo + 1;
    if (count < PICKETS || x[1] - x[0] < 2 * ptPerFt || at[0] < x[0] - reach || at[0] > x[1] + reach) continue;
    if (!best || count > best.count) best = { x, y: [y0, y1], count };
  }
  if (!best) return null;
  // The rails: level strokes across most of the run, within 9 inches above its pickets and below them.
  const { x } = best;
  let [top, bottom] = best.y;
  for (const { a, b } of strokes) {
    if (Math.abs(a[1] - b[1]) > .3) continue;
    const covered = Math.min(x[1], Math.max(a[0], b[0])) - Math.max(x[0], Math.min(a[0], b[0]));
    if (covered < .8 * (x[1] - x[0])) continue;
    const y = (a[1] + b[1]) / 2;
    if (y < best.y[0] && y >= best.y[0] - reach) top = Math.min(top, y);
    if (y > best.y[1] && y <= best.y[1] + reach) bottom = Math.max(bottom, y);
  }
  return { x, y: [top, bottom] };
}

/** Tuning, in pixels at 2 pixels per point; scaled for other resolutions. */
const RUN = 12, CLOSE = 4, SPACING = 24;

/**
 * Reads one elevation view. `materials` is shared across the views of a reading (one list for the whole facade); `levels`
 * are the model's floors (lib/schematic-model order and elevation), which the view's level lines are matched to by name.
 */
export function readElevationView(input: ElevationViewInput, materials: FacadeMaterial[], modelLevels: { order: number; elevation: number }[]): { elevation: FacadeElevation | null; warnings: string[]; exemplars: { material: number; hatch: Hatch }[] } {
  const warnings: string[] = [];
  const at = `${input.source.sheet} ${input.title}`;
  const facing = elevationFacing(input.title);
  if (!facing) return { elevation: null, warnings: [`${at}: its title names no direction, so it can't be placed on the model.`], exemplars: [] };
  const { image, pxPerPt } = input, { width, height } = image;
  const k = pxPerPt / 2, pxPerFt = pxPerPt * 72 / input.feetPerInch;
  // The sheet's strokes in the view's pixels: dark ones are outlines; dashed annotation lines (grids, levels) are wiped.
  const left = input.view[0] * input.page.width, top = input.view[1] * input.page.height;
  const toPx = ([x, y]: [number, number]): [number, number] => [(x - left) * pxPerPt, (y - top) * pxPerPt];
  const inView = (s: Stroke) => [s.a, s.b].some(([x, y]) => x >= left - 20 && y >= top - 20 && x <= left + width / pxPerPt + 20 && y <= top + height / pxPerPt + 20);
  const near = input.strokes.filter(inView), dashed = dashedStrokes(near);
  const pixel = (s: Stroke): PixelStroke => ({ a: toPx(s.a), b: toPx(s.b), width: s.width * pxPerPt });
  const outlines = near.filter((s, i) => !dashed.has(i) && isOutlineStroke(s)).map(pixel), erase = near.filter((_, i) => dashed.has(i)).map(pixel);
  const mask = outlineMask(image, outlines, Math.round(RUN * k), Math.max(2, Math.round(CLOSE * k)), Math.round(SPACING * k), erase);
  const fine = regionsOf(image, outlineMask(image, outlines, Math.round(RUN * k), 1, Math.round(SPACING * k), erase));
  const { labels, regions } = withThinBands(regionsOf(image, mask), fine, 1.5 * pxPerFt, pxPerFt ** 2);

  const seeds: Seed[] = [];
  const minArea = pxPerFt ** 2;
  const atPx = ([x, y]: At): At => [x * width, y * height];
  for (const tag of input.textTags) {
    const material = noteMaterial(materials, input.legend, tag.tag, tag.tag, input.source);
    if (material >= 0) seeds.push({ material, at: atPx(tag.at), weight: 2, basis: "tag" });
  }
  // A note's arrow, as the AI places it, moves to the nearest arrowhead drawn within SNAP_PT, just past its tip: the AI's
  // places are a few percent off, and a cast stone band is a few inches tall. A tag on the facade stays where it is read.
  const tips = arrowTips(input.fills ?? []).filter(({ tip }) => tip[0] >= left && tip[1] >= top && tip[0] <= left + width / pxPerPt && tip[1] <= top + height / pxPerPt);
  const snapped = ([x, y]: At): { at: At; loose: boolean } => {
    const page: At = [left + x * width / pxPerPt, top + y * height / pxPerPt];
    let best: { tip: At; dir: At } | null = null, nearest = SNAP_PT;
    for (const arrow of tips) { const d = Math.hypot(arrow.tip[0] - page[0], arrow.tip[1] - page[1]); if (d < nearest) { nearest = d; best = arrow; } }
    if (!best) return { at: atPx([x, y]), loose: true };
    // The arrowhead and its leader are dark themselves: walk on from the tip until the arrow is inside an area.
    for (let step = .5; step <= 4; step += .5) {
      const at = toPx([best.tip[0] + best.dir[0] * step, best.tip[1] + best.dir[1] * step]);
      if (landsIn(labels, regions, width, height, at, minArea / 4)) return { at, loose: false };
    }
    return { at: toPx([best.tip[0] + best.dir[0] * 1.5, best.tip[1] + best.dir[1] * 1.5]), loose: true };
  };
  for (const note of input.notes) {
    const material = noteMaterial(materials, input.legend, note.text, note.tag, input.source);
    if (material < 0) continue;
    for (const point of note.points) {
      if (note.tag) seeds.push({ material, at: atPx(point), weight: 1, basis: "tag" });
      else seeds.push({ material, ...snapped(point), weight: 1, basis: "note" });
    }
  }
  // A point that reaches its area only by looking round it (it fell on an outline or in the paper) counts half and doesn't
  // spread: a cap's arrow falling just off the cap would otherwise name the brick below. Tags are exempt: each sits in its
  // own little outline (a hexagon), so it is always looked round, and it names the panel round it.
  for (const seed of seeds) if (seed.basis === "note" && !landsIn(labels, regions, width, height, seed.at, minArea / 4)) { seed.weight /= 2; seed.loose = true; }
  const seeded = seeds.map(seed => regionAt(labels, regions, width, height, seed.at, minArea / 4));
  // An arrow on a blank spot inside a hatched area points at something drawn there without outlines of its own (a cast
  // stone header in the brick, a light fixture): it doesn't name the area round it.
  const radius = Math.max(3, Math.round(pxPerFt * .3));
  seeds.forEach((seed, i) => {
    const region = regions[seeded[i]];
    if (seed.basis !== "note" || !region || region.ink < .06) return;
    let ink = 0, count = 0;
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      const x = Math.round(seed.at[0]) + dx, y = Math.round(seed.at[1]) + dy;
      if (x < 0 || y < 0 || x >= width || y >= height || labels[y * width + x] !== seeded[i]) continue;
      count++;
      const v = image.data[y * width + x];
      if (v >= OUTLINE_MAX && v < HATCH_MAX) ink += (255 - v) / 255;
    }
    if (count && ink / count < .35 * region.ink) seeded[i] = -1;
  });
  // A coping, cap, header or band names only a thin area (4 ft or less across: Project 1's door headers measure 3 by 6): its
  // arrow landing in a wall names nothing. Only the note's head counts: "BRICK, FLEMISH BOND W/ EXTRUDED HEADER COURSES"
  // is brick.
  seeds.forEach((seed, i) => {
    const region = regions[seeded[i]], head = noteHead(materials[seed.material].name);
    if (region && LINEAR.test(head) && Math.min(region.box[2], region.box[3]) > 4 * pxPerFt) seeded[i] = -1;
  });
  // A railing's tag or note sits on its pickets: where they are drawn, the railing is their run (painted in below) and the
  // area the point lands in (the door or panel behind them) isn't named by it. Without pickets (a glass railing) it names
  // an area no taller than a railing.
  const lines = near.filter((_, i) => !dashed.has(i)), rails: { material: number; box: [number, number, number, number] }[] = [];
  seeds.forEach((seed, i) => {
    if (materials[seed.material].kind !== "railing") return;
    const run = picketRun(lines, [left + seed.at[0] / pxPerPt, top + seed.at[1] / pxPerPt], pxPerFt / pxPerPt);
    if (!run) {
      const region = regions[seeded[i]];
      if (region && region.box[3] > RAIL_TALL_FT * pxPerFt) seeded[i] = -1;
      return;
    }
    seeded[i] = -1;
    const [x0, y0] = toPx([run.x[0], run.y[0]]), [x1, y1] = toPx([run.x[1], run.y[1]]);
    if (!rails.some(r => r.material === seed.material && Math.abs(r.box[0] - x0) < 2 && Math.abs(r.box[1] - y0) < 2)) rails.push({ material: seed.material, box: [x0, y0, x1, y1] });
  });
  const discrete = new Set(["railing", "glass", "spandrel", "door", "louver"]);
  const swatches = (input.swatches ?? []).flatMap(swatch => {
    const material = "material" in swatch ? swatch.material : noteMaterial(materials, input.legend, swatch.tag || swatch.name, swatch.tag, input.source);
    return material >= 0 ? [{ material, hatch: swatch.hatch }] : [];
  });
  // Railings, windows and doors are named only where marked; thin elements (copings, caps, headers, bands) don't spread by
  // hatch either: the hatch round them is more often the wall's they sit on than their own.
  const spreads = (index: number) => !discrete.has(materials[index].kind) && !LINEAR.test(noteHead(materials[index].name));
  const naming = nameRegions(regions, seeds, seeded, { minArea, band: pxPerFt, spreads, swatches });
  const pixels = materialPixels(labels, naming, width, height, Math.max(2, Math.round(CLOSE * k)) + 2);
  for (const { material, box: [x0, y0, x1, y1] } of rails) {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, Math.ceil(y1)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, Math.ceil(x1)); x++) pixels[y * width + x] = material;
    }
  }
  if (!seeds.length) warnings.push(`${at}: no material notes or tags were read on it.`);

  // Heights: the level lines read on the view, matched to the model's floors by name ("LEVEL 02 - SECOND FLOOR" is the
  // model's level 2). Each says what model elevation sits at the view's top edge; the middle value is kept.
  // A level line is drawn dashed across the view: the AI's height for it moves to the nearest such line within LEVEL_SNAP_PT.
  const levelLines = new Map<number, number>();
  near.forEach((s, i) => {
    if (!dashed.has(i) || Math.abs(s.a[1] - s.b[1]) > .5) return;
    const y = Math.round((s.a[1] + s.b[1]) / 2 * 2) / 2;
    levelLines.set(y, (levelLines.get(y) ?? 0) + Math.abs(s.b[0] - s.a[0]));
  });
  const long = [...levelLines].filter(([, length]) => length >= .2 * width / pxPerPt).map(([y]) => y);
  const levelY = (fraction: number) => {
    const y = top + fraction * height / pxPerPt;
    const line = long.reduce<number | null>((best, candidate) => Math.abs(candidate - y) <= LEVEL_SNAP_PT && (best === null || Math.abs(candidate - y) < Math.abs(best - y)) ? candidate : best, null);
    return ((line ?? y) - top) * pxPerPt;
  };
  const tops = input.levels.flatMap(level => {
    const order = sectionDatumLevel(level.name.replace(/\s+[-–—]\s+.*$/, "")) ?? sectionDatumLevel(level.name);
    const floor = order !== null && Number.isFinite(order) ? modelLevels.find(m => m.order === order) : undefined;
    return floor ? [floor.elevation + levelY(level.at[1]) / pxPerFt] : [];
  }).sort((a, b) => a - b);
  let viewTop: number;
  if (tops.length) viewTop = tops[Math.floor(tops.length / 2)];
  else {
    // No level line matched a floor: the lowest named area stands on the lowest floor.
    let bottom = -1;
    for (let i = pixels.length - 1; i >= 0 && bottom < 0; i--) if (pixels[i] >= 0) bottom = Math.floor(i / width);
    const lowest = modelLevels.length ? Math.min(...modelLevels.map(m => m.elevation)) : 0;
    viewTop = lowest + Math.max(0, bottom + 1) / pxPerFt;
    warnings.push(`${at}: its level lines weren't matched to the model's floors, so its base is set on the lowest floor.`);
  }

  // The building's ends: the first and last columns with half a foot of named facade in them.
  const counts = new Int32Array(width), sf = new Map<number, number>();
  for (let i = 0; i < pixels.length; i++) if (pixels[i] >= 0) { counts[i % width]++; sf.set(pixels[i], (sf.get(pixels[i]) ?? 0) + 1); }
  const enough = pxPerFt / 2;
  let first = counts.findIndex(c => c >= enough), last = -1;
  for (let x = width - 1; x >= 0; x--) if (counts[x] >= enough) { last = x; break; }
  if (first < 0) return { elevation: null, warnings: [...warnings, `${at}: no facade areas could be named on it.`], exemplars: [] };

  const cellPx = Math.max(2, Math.round(pxPerFt / 2));
  const { cells, cols, rows } = materialCells(pixels, width, height, cellPx);
  const regionsNamed = (basis: string[]) => regions.filter(r => basis.includes(naming.basis[r.id]) && r.area >= minArea).length;
  const elevation: FacadeElevation = {
    title: input.title, facing: facing.facing, angled: facing.angled, source: { ...input.source, quote: input.title },
    view: input.view, feetPerInch: input.feetPerInch,
    width: round(width / pxPerFt), height: round(height / pxPerFt), top: round(viewTop),
    building: [round(first / pxPerFt), round((last + 1) / pxPerFt)],
    cell: round(cellPx / pxPerFt, 3), cols, rows, runs: encodeGrid(cells, cols, rows),
    areas: [...sf].map(([index, count]) => ({ material: materials[index].id, sf: Math.round(count / pxPerFt ** 2) })).filter(a => a.sf > 0).sort((a, b) => b.sf - a.sf),
    levels: input.levels.map(level => ({ name: level.name, elevation: level.elevation })),
    named: { tags: regionsNamed(["tag"]), notes: regionsNamed(["note"]), hatch: regionsNamed(["hatch", "band"]), legend: regionsNamed(["legend"]), unnamed: regions.filter(r => !r.open && r.area >= minArea && naming.material[r.id] < 0).length },
  };
  // The hatches its tags and notes named, for the views read after it: the same brick on a side whose notes weren't read.
  // Only areas of 20 SF or more, of materials that spread: a coping's little patch of brick is no sample of coping.
  const exemplars = regions.filter(r => !r.open && r.area >= 20 * minArea && r.ink >= BLANK_INK && (naming.basis[r.id] === "tag" || naming.basis[r.id] === "note") && spreads(naming.material[r.id]))
    .map(r => ({ material: naming.material[r.id], hatch: { ink: r.ink, across: r.across, down: r.down, diagonal: r.diagonal } }));
  return { elevation, warnings, exemplars };
}

const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;

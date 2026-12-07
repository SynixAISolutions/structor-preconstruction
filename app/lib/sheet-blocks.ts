// A drawing sheet's printed words laid out the way a person reads them (Danial, 27 Nov: read every text on every sheet
// "with its heading"). The page text saved at upload (lib/pdf-text) follows the PDF's own order, which on a CAD sheet can
// put a heading, a keynote's number and its words far apart, or run two columns of notes into each other. Here each
// word goes where it is printed: a heading with the notes under it, a keynote's number with its text, each column on its
// own, a schedule row by row with " | " between its cells. Pure, from the page's text boxes (lib/text-anchor
// pageTextBoxes, the boxes highlights are found in), so a line copied from it is found on the sheet again.

import type { TextBox } from "./text-anchor";

/** Bumped when the layout rules change, so sheets laid out the old way are laid out again. */
export const BLOCKS_VERSION = 1;
/** Starts a heading's line. Never part of a quote: quotes are checked on letters and digits only (lib/ai-jobs quoteOnPage). */
export const HEADING_MARK = "## ";

/** Text and its box in page heights from the top-left (x scaled by the page's width over its height), so gaps compare with text heights. */
type Piece = { text: string; x: number; y: number; r: number; b: number; h: number };
type Run = Piece & { words: number; cells?: boolean };
type Block = { runs: Run[]; left: number; right: number; top: number; bottom: number; h: number; heading: boolean };

/** In text heights: a wider gap in a line starts another column or cell; a label's text is at most this far right of it. */
const RUN_GAP = 3, SEGMENT_GAP = 20, LABEL_GAP = 12;

/** A note's number or a tag printed left of its text: "12", "3.", "(4)", "A)", "D.4.1", "W1", "SF-4", "09 29 00.A1", "•". */
const LABEL = /^(\(?([A-Z]{1,3}[.-]?)?\d{1,3}(\.\d{1,3}){0,3}[A-Z]?[.):]?\)?|\(?[A-Z][.):]|\d{2} ?\d{2} ?\d{2}(\.\d{1,2})?(\.?[A-Z]{1,2}\d{0,3})?|[-–•●▪◦*])$/i;
/** A line that starts a numbered note ("1. REMOVE …"), never a heading. */
const NOTE_START = /^(\(?\d{1,3}(\.\d{1,3})*[.)]|\(?[A-Z][.)]|[-–•●▪◦*])\s/;
const HEADING_WORDS = /\b(NOTES?|KEY ?NOTES?|LEGENDS?|SCHEDULES?|ABBREVIATIONS?|SYMBOLS?|GENERAL|REQUIREMENTS?|SCOPE|TYPES?|SPECIFICATIONS?|DEMOLITION|INDEX|CRITERIA|SUMMARY|MATERIALS?|FINISH(ES)?|PARTITIONS?|ASSEMBL(Y|IES)|PHASING|SEQUENCE|INSTRUCTIONS|DESCRIPTION)\b/;

const mid = (p: Piece) => (p.y + p.b) / 2;
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
function span(pieces: Piece[]): Omit<Piece, "text"> {
  let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity, h = 0;
  for (const p of pieces) { x = Math.min(x, p.x); y = Math.min(y, p.y); r = Math.max(r, p.r); b = Math.max(b, p.b); h = Math.max(h, p.h); }
  return { x, y, r, b, h };
}

/** Lines top to bottom (pieces whose middles are within half a line of the line's first), each left to right. */
function linesOf(pieces: Piece[]): Piece[][] {
  const out: Piece[][] = [];
  for (const p of [...pieces].sort((a, b) => mid(a) - mid(b) || a.x - b.x)) {
    const line = out.at(-1);
    if (line && Math.abs(mid(line[0]) - mid(p)) < Math.max(line[0].h, p.h) / 2) line.push(p); else out.push([p]);
  }
  return out.map(line => line.sort((a, b) => a.x - b.x));
}

/** A line's runs of words: a gap wider than RUN_GAP text heights starts the next. Text printed twice (a bold effect) counts once. */
function runsOf(line: Piece[]): Run[] {
  const groups: Piece[][] = [];
  let right = -Infinity;
  for (const p of line) {
    const group = groups.at(-1), last = group?.at(-1);
    if (last && p.text === last.text && Math.abs(p.x - last.x) < 0.5 * p.h) continue;
    if (group && last && p.x - right <= RUN_GAP * Math.max(last.h, p.h)) { group.push(p); right = Math.max(right, p.r); }
    else { groups.push([p]); right = p.r; }
  }
  return groups.map(group => {
    let text = "", end = -Infinity;
    for (const p of group) {
      // A gap is a space; so is a box printed over the last one (a plan label running into a keynote's number).
      if (text && (p.x - end > 0.15 * p.h || p.x - end < -0.3 * p.h) && !/\s$/.test(text) && !/^\s/.test(p.text)) text += " ";
      text += p.text;
      end = Math.max(end, p.r);
    }
    text = text.replace(/\s+/g, " ").trim();
    return { text, ...span(group), words: wordCount(text) };
  }).filter(run => /[A-Za-z0-9]/.test(run.text));
}

/** A line's runs near enough to belong together (a table row, a label and its text); a wide gap starts another part of the sheet. */
function segmentsOf(runs: Run[]): Run[][] {
  const out: Run[][] = [];
  for (const run of runs) {
    const seg = out.at(-1), last = seg?.at(-1);
    if (seg && last && run.x - last.r <= SEGMENT_GAP * Math.max(last.h, run.h)) seg.push(run); else out.push([run]);
  }
  return out;
}

/** Three or more runs on a line, mostly a few words each: a schedule's row, if the rows above or below line up with it. */
const cellular = (seg: Run[]) => seg.length >= 3 && seg.filter(r => r.words <= 4).length >= Math.ceil(seg.length * 2 / 3);
function aligned(a: Run[], b: Run[]): boolean {
  const tol = 1.5 * Math.max(...a.map(r => r.h), ...b.map(r => r.h));
  return a.filter(x => b.some(y => Math.abs(x.x - y.x) <= tol || Math.abs(x.r - y.r) <= tol || Math.abs(x.x + x.r - y.x - y.r) / 2 <= tol)).length >= 2;
}
const overlapX = (a: { x: number; r: number }, b: { x: number; r: number }) => Math.min(a.r, b.r) - Math.max(a.x, b.x);

/** Each line's parts, a schedule's row merged into one run with " | " between its cells and a label joined to its text. */
function partsOf(lines: Run[][][]): Run[] {
  const box = (seg: Run[]) => span(seg);
  const rowAt = (i: number, seg: Run[]): boolean => {
    if (!cellular(seg)) return false;
    const s = box(seg), reach = 3 * s.h;
    for (const step of [-1, 1]) {
      for (let j = i + step; j >= 0 && j < lines.length; j += step) {
        const other = lines[j];
        const near = other.some(t => { const o = box(t); return step < 0 ? s.y - o.b <= reach : o.y - s.b <= reach; });
        if (!near) break;
        if (other.some(t => t !== seg && cellular(t) && overlapX(box(t), s) > 0 && aligned(seg, t))) return true;
      }
    }
    return false;
  };
  return lines.flatMap((segments, i) => segments.flatMap(seg => {
    if (rowAt(i, seg)) return [{ text: seg.map(r => r.text).join(" | "), ...box(seg), words: seg.reduce((n, r) => n + r.words, 0), cells: true }];
    const out: Run[] = [];
    for (let k = 0; k < seg.length; k++) {
      const run = seg[k], next = seg[k + 1];
      const wordy = next && !LABEL.test(next.text) && (next.words >= 2 || next.text.replace(/[^A-Za-z]/g, "").length >= 8);
      if (wordy && LABEL.test(run.text) && next.x - run.r <= LABEL_GAP * Math.max(run.h, next.h)) {
        out.push({ text: `${run.text} ${next.text}`, ...span([run, next]), words: run.words + next.words });
        k++;
      } else out.push(run);
    }
    return out;
  }));
}

/** A short line in capitals that names what follows ("GENERAL NOTES", "KEYNOTES:", a title printed larger). */
function headingLike(run: Run, bodyH: number): boolean {
  const t = run.text;
  if (run.cells || t.length > 60 || run.words > 8 || NOTE_START.test(t) || /[.;,]$/.test(t)) return false;
  const letters = t.replace(/[^A-Za-z]/g, "");
  if (letters.length < 3 || letters.replace(/[^A-Z]/g, "").length < letters.length * 0.8) return false;
  return run.h >= bodyH * 1.2 || (t.endsWith(":") && run.words <= 6) || (HEADING_WORDS.test(t.toUpperCase()) && run.words <= 5);
}

/**
 * Runs stacked into blocks, top to bottom: a run joins the block whose last line is just above it, in the same column
 * and print size; a heading starts a block and takes the lines below it; a schedule's rows stay apart from notes.
 */
function blocksOf(runs: Run[], bodyH: number): Block[] {
  const blocks: Block[] = [];
  let active: Block[] = [];
  const maxH = runs.reduce((m, r) => Math.max(m, r.h), 0);
  for (const run of [...runs].sort((a, b) => a.y - b.y || a.x - b.x)) {
    active = active.filter(b => run.y - b.bottom <= 3.5 * maxH);
    const heading = headingLike(run, bodyH);
    let best: Block | null = null, bestGap = Infinity, bestOverlap = -Infinity;
    for (const block of active) {
      const last = block.runs[block.runs.length - 1];
      const h = Math.max(run.h, block.h), gap = run.y - block.bottom;
      const headingOnly = block.heading && block.runs.length === 1;
      if (gap < -0.4 * h || gap > (headingOnly ? 3 : 1.4) * h) continue;
      if (!headingOnly && (Math.abs(run.h - block.h) > 0.35 * h || !!run.cells !== !!last.cells)) continue;
      const overlap = overlapX(run, last);
      if (overlap <= 0 && Math.abs(run.x - block.left) > 1.5 * h) continue;
      if (gap < bestGap || (gap === bestGap && overlap > bestOverlap)) { best = block; bestGap = gap; bestOverlap = overlap; }
    }
    // A heading with room above it starts its own block, even under another block's last line.
    if (best && heading && !(best.heading && best.runs.length === 1) && bestGap >= 0.8 * Math.max(run.h, best.h)) best = null;
    if (best) {
      if (best.heading && best.runs.length === 1) best.h = run.h;
      best.runs.push(run);
      best.left = Math.min(best.left, run.x); best.right = Math.max(best.right, run.r); best.bottom = Math.max(best.bottom, run.b);
    } else {
      const block = { runs: [run], left: run.x, right: run.r, top: run.y, bottom: run.b, h: run.h, heading };
      blocks.push(block); active.push(block);
    }
  }
  return blocks;
}

/** Blocks column by column, left to right, each column top to bottom: a block follows the nearest block above it that it lines up under. */
function readingOrder(blocks: Block[]): Block[] {
  const byTop = [...blocks].sort((a, b) => a.top - b.top || a.left - b.left);
  if (byTop.length > 4000) return byTop;
  const columnOf: number[] = [];
  const starts: { x: number; y: number }[] = [];
  byTop.forEach((block, i) => {
    let best = -1, bestGap = Infinity;
    for (let j = 0; j < i; j++) {
      const above = byTop[j];
      const overlap = Math.min(block.right, above.right) - Math.max(block.left, above.left);
      if (overlap < 0 || overlap < 0.3 * Math.min(block.right - block.left, above.right - above.left)) continue;
      const gap = block.top - above.bottom;
      if (gap < -0.5 * block.h || gap >= bestGap) continue;
      best = j; bestGap = gap;
    }
    columnOf[i] = best >= 0 ? columnOf[best] : starts.push({ x: block.left, y: block.top }) - 1;
  });
  return byTop.map((block, i) => ({ block, column: starts[columnOf[i]] })).sort((a, b) => a.column.x - b.column.x || a.column.y - b.column.y || a.block.top - b.block.top).map(o => o.block);
}

/**
 * The sheet's text laid out in blocks: blank lines between blocks of more than one line, a heading's line marked with
 * HEADING_MARK. `aspect`: the page's width over its height as the boxes were measured (pageTextBoxes normalizes both
 * ways). Empty when the page has no text layer.
 */
export function sheetBlocks(boxes: readonly TextBox[], aspect: number): string {
  const scale = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  const pieces = boxes.filter(b => b.str.trim() && b.h > 0).map(b => ({ text: b.str, x: b.x * scale, r: (b.x + b.w) * scale, y: b.y, b: b.y + b.h, h: b.h }));
  if (!pieces.length) return "";
  const runs = partsOf(linesOf(pieces).map(line => segmentsOf(runsOf(line))));
  const bodyH = median(runs.filter(r => !r.cells).map(r => r.h));
  const out: string[] = [];
  let lastMulti = false;
  for (const block of readingOrder(blocksOf(runs, bodyH))) {
    const multi = block.runs.length > 1 || block.heading;
    if (out.length && (multi || lastMulti)) out.push("");
    out.push(...block.runs.map((r, i) => i === 0 && block.heading ? HEADING_MARK + r.text : r.text));
    lastMulti = multi;
  }
  return out.join("\n");
}

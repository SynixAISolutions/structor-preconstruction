// Tags printed in a sheet's own text inside an elevation view: the legend's codes (2626's PCP, EFS, MTL1, R1) and window
// tags (W1). Their positions come from the PDF, so a tag names the panel it sits on exactly. Sheets whose text is drawn as
// lines (Project 1) have none; the AI's reading covers those (lib/facade-reading). Pure.

import type { TextBox } from "./text-anchor";

const WINDOW_TAG = /^W\d{1,3}(?:\.\d{1,2})?[A-Z]?$/;

/** `view` is [x, y, width, height] in page fractions; positions come back as fractions of the view. */
export function viewTextTags(boxes: TextBox[], view: [number, number, number, number], legend: { tag: string }[]): { tag: string; at: [number, number] }[] {
  const codes = new Set(legend.map(entry => entry.tag.trim().toUpperCase()).filter(Boolean));
  return boxes.flatMap(box => {
    const word = box.str.trim().toUpperCase();
    if (!codes.has(word) && !WINDOW_TAG.test(word)) return [];
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    if (cx < view[0] || cy < view[1] || cx > view[0] + view[2] || cy > view[1] + view[3]) return [];
    return [{ tag: word, at: [(cx - view[0]) / view[2], (cy - view[1]) / view[3]] as [number, number] }];
  });
}

/** A legend code as printed: 2 to 5 letters with up to 2 digits (PCP, EFS, MTL1, CON2, R1), not a window tag or sheet number. */
const CODE = /^(?=.{2,6}$)[A-Z]{1,5}\d{0,2}$/;

/**
 * The material legend in a sheet's own text: each code outside the views (PCP, WDS, MTL1) with the name printed to its left
 * on the same row ("PRECAST CONCRETE PANEL"), and the swatch drawn just left of that name, as page fractions [x0, y0, x1,
 * y1]. Haiku misreads codes (WD1 for WDS, MS1 for MTL1 on 2626) and gives no swatch, so where a sheet has text this comes
 * first. Empty when the sheet has no such legend.
 */
export function textLegend(boxes: TextBox[], views: [number, number, number, number][]): { tag: string; name: string; note: string; swatch: [number, number, number, number] }[] {
  const inView = (b: TextBox) => views.some(([x0, y0, x1, y1]) => b.x + b.w / 2 >= x0 && b.x + b.w / 2 <= x1 && b.y + b.h / 2 >= y0 && b.y + b.h / 2 <= y1);
  const outside = boxes.filter(b => !inView(b));
  const entries: { tag: string; name: string; note: string; swatch: [number, number, number, number] }[] = [];
  for (const code of outside) {
    const tag = code.str.trim().toUpperCase();
    if (!CODE.test(tag) || WINDOW_TAG.test(tag) || entries.some(e => e.tag === tag)) continue;
    const cy = code.y + code.h / 2;
    // The name is the nearest words to the code's left on its row ("EIFS" looks like a code itself but is EFS's name).
    const name = outside.filter(b => b !== code && b.x + b.w <= code.x + .002 && b.x >= code.x - .12 && Math.abs(b.y + b.h / 2 - cy) <= Math.max(code.h, b.h) * .8 &&
      /[A-Z]{3}/.test(b.str)).sort((p, q) => q.x - p.x)[0];
    if (!name) continue;
    const words = name.str.trim().replace(/\s+/g, " ");
    entries.push({ tag, name: words.toUpperCase(), note: "", swatch: [name.x - .028, cy - .014, name.x - .004, cy + .014] });
  }
  // A legend is a column: its names start at one edge. Pairs elsewhere (a title block's "CIVIL", "CHECKED BY") are left out.
  const column = new Map<number, typeof entries>();
  for (const entry of entries) {
    const edge = Math.round((entry.swatch[2] + .004) / .005);
    column.set(edge, [...(column.get(edge) ?? []), entry]);
  }
  const best = [...column.values()].sort((p, q) => q.length - p.length)[0] ?? [];
  return best.length >= 2 ? best.sort((p, q) => p.swatch[1] - q.swatch[1]) : [];
}

// Tags printed in a sheet's own text inside an elevation view: the legend's codes (2626's PCP, EFS, MTL1, R1) and window
// tags (W1). Their positions come from the PDF, so a tag names the panel it sits on exactly. Sheets whose text is drawn as
// lines (Project 1) have none; the AI's reading covers those (lib/facade-reading). Pure.

import type { TextBox } from "./text-anchor";

const WINDOW_TAG = /^W\d{1,3}[A-Z]?$/;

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

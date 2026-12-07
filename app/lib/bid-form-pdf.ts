// A trade's bid form as a PDF for its subcontractors to fill in (Marcel, 7 Dec: "we need to have an export button
// instead [of publish] ... the subcontractors have access to Structor now we don't ... so I need to share the scopes with
// them ... a PDF line item, check, check, check ... and they put their number in, and they say yes or no to what they
// have"). MCN's bid sheet with its pricing columns hidden: the project and trade at the top, every bid-form line under its
// heading with Included Yes / No and room for a note, then the bidder's details, base bid and signature. Landscape US
// Letter, text and boxes only, so it stays small and prints well.

import { bidForm, type Procurement } from "./procurement";
import { cellLines } from "./scope-pdf";
import { pdfText } from "./markup-export";
import { safeFileName } from "./scope-export";

/** One heading of the bid form and its lines, in the order the trade shows them. */
export type BidFormGroup = { heading: string; lines: string[] };
export type BidFormSheet = { code: string; trade: string; due: string; groups: BidFormGroup[]; lines: number; unapproved: number };

/**
 * What a trade's bid form holds, grouped the way its Detailed scope shows it: the lines for every trade, then each
 * heading with the lines under it, then lines no heading holds. Headings with no lines are left out.
 */
export function bidFormSheet(state: Procurement, packageId: string): BidFormSheet {
  const pkg = state.packages.find(p => p.id === packageId);
  if (!pkg) throw new Error("That trade is no longer in this project.");
  const items = bidForm(state, packageId), byId = new Map(items.map(i => [i.id, i]));
  const groups: BidFormGroup[] = [], placed = new Set<string>();
  const everyTrade = items.filter(i => i.allTrades);
  if (everyTrade.length) { groups.push({ heading: "Applies to every trade", lines: everyTrade.map(i => i.title) }); everyTrade.forEach(i => placed.add(i.id)); }
  for (const line of pkg.general?.lines ?? []) {
    const members = line.members.map(id => byId.get(id)).filter(i => i && !placed.has(i.id));
    members.forEach(i => placed.add(i!.id));
    if (members.length) groups.push({ heading: line.text, lines: members.map(i => i!.title) });
  }
  const rest = items.filter(i => !placed.has(i.id));
  if (rest.length) groups.push({ heading: groups.length ? "Other scope" : "Scope of work", lines: rest.map(i => i.title) });
  return { code: pkg.code, trade: pkg.name, due: pkg.due, groups, lines: items.length, unapproved: items.filter(i => i.status !== "approved").length };
}

export const bidFormFileName = (projectName: string, sheet: Pick<BidFormSheet, "code" | "trade">) =>
  `${safeFileName(`${projectName} ${sheet.code} ${sheet.trade} bid form`) || "Bid form"}.pdf`;

const WIDTH = 792, HEIGHT = 612, MARGIN = 40, FOOTER = 30; // US Letter, landscape
const INNER = WIDTH - MARGIN * 2, BOTTOM = MARGIN + FOOTER;
const SIZE = 9, LINE = 11.5, PAD = 5;
const NUMBER = 34, INCLUDED = 92, NOTES = 220, SCOPE = INNER - NUMBER - INCLUDED - NOTES;

/** `dateLabel` writes a due date the way the app shows dates; without it the date stays as stored. */
export type BidFormPdfOptions = { projectName: string; exportedAt: string; dateLabel?: (iso: string) => string };

/** The bid forms of the given trades, each from a new page; one trade's form is what goes to its subcontractors. */
export async function bidFormPdf(sheets: BidFormSheet[], options: BidFormPdfOptions): Promise<Uint8Array> {
  if (!sheets.length) throw new Error("Choose at least one trade to export.");
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfText(sheets.length === 1 ? `${options.projectName} · ${sheets[0].code} ${sheets[0].trade} bid form` : `${options.projectName} bid forms`));
  pdf.setProducer("Structor"); pdf.setCreator("Structor");
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.13, 0.16), muted = rgb(0.4, 0.45, 0.49), rule = rgb(0.82, 0.84, 0.83), band = rgb(0.95, 0.96, 0.955), field = rgb(0.55, 0.59, 0.62);
  const widthOf = (face: typeof font, size: number) => (text: string) => face.widthOfTextAtSize(text, size);

  type Page = ReturnType<typeof pdf.addPage>;
  const footers: { page: Page; label: string }[] = [];
  let page = null as Page | null, y = 0, label = "";
  const newPage = () => { page = pdf.addPage([WIDTH, HEIGHT]); y = HEIGHT - MARGIN; footers.push({ page, label }); };
  const current = () => { if (!page) newPage(); return page as Page; };
  const write = (text: string, size: number, face = font, color = ink, gap = 4) => {
    for (const line of cellLines(text, INNER, widthOf(face, size))) {
      if (y - size - gap < BOTTOM) newPage();
      current().drawText(line, { x: MARGIN, y: y - size, size, font: face, color });
      y -= size + gap;
    }
  };
  /** A labelled blank to fill in by hand: "Company ________". */
  const blank = (text: string, x: number, width: number, at: number) => {
    const shown = pdfText(text), w = font.widthOfTextAtSize(shown, 9);
    current().drawText(shown, { x, y: at, size: 9, font, color: muted });
    current().drawLine({ start: { x: x + w + 6, y: at - 2 }, end: { x: x + width - 10, y: at - 2 }, thickness: 0.6, color: field });
  };
  const box = (x: number, at: number) => current().drawRectangle({ x, y: at, width: 9, height: 9, borderColor: field, borderWidth: 0.8 });

  const header = () => {
    const height = PAD * 2 + LINE;
    current().drawRectangle({ x: MARGIN, y: y - height, width: INNER, height, color: band });
    let x = MARGIN;
    for (const [text, width] of [["#", NUMBER], ["Scope of work", SCOPE], ["Included", INCLUDED], ["Notes, qualifications or exclusions", NOTES]] as const) {
      current().drawText(text, { x: x + PAD, y: y - PAD - 8.5, size: 8, font: bold, color: muted });
      x += width;
    }
    y -= height;
  };
  const fresh = () => { newPage(); header(); };

  for (const sheet of sheets) {
    label = `${options.projectName} · ${sheet.code} ${sheet.trade} · Bid form`;
    newPage();
    write(options.projectName, 18, bold, ink, 6);
    write(`${sheet.code ? `${sheet.code} · ` : ""}${sheet.trade} · Bid form`, 12, bold, ink, 5);
    write([sheet.due && `Bids due ${options.dateLabel ? options.dateLabel(sheet.due) : sheet.due}`, `Issued ${options.exportedAt}`].filter(Boolean).join(" · "), 9, font, muted, 12);
    // Who is bidding: filled in by the subcontractor.
    const half = INNER / 2;
    y -= 6; blank("Company", MARGIN, half, y); blank("Contact", MARGIN + half, half, y);
    y -= 20; blank("Phone", MARGIN, half, y); blank("Email", MARGIN + half, half, y);
    y -= 18;
    write("Mark each line Yes if your bid includes it or No if it doesn't, and note any qualification or exclusion. Return this form with your base bid.", 9, font, muted, 10);
    header();
    let n = 0;
    for (const group of sheet.groups) {
      const lines = cellLines(group.heading, INNER - PAD * 2, widthOf(bold, SIZE));
      const height = PAD * 2 + lines.length * LINE;
      if (y - height - (PAD * 2 + LINE) < BOTTOM) fresh();
      lines.forEach((line, i) => current().drawText(line, { x: MARGIN + PAD, y: y - PAD - SIZE - i * LINE + 1.5, size: SIZE, font: bold, color: ink }));
      y -= height;
      current().drawLine({ start: { x: MARGIN, y }, end: { x: MARGIN + INNER, y }, thickness: 0.5, color: rule });
      for (const text of group.lines) {
        n++;
        const wrapped = cellLines(text, SCOPE - PAD * 2, widthOf(font, SIZE));
        const rowHeight = PAD * 2 + Math.max(wrapped.length, 1) * LINE;
        if (y - rowHeight < BOTTOM) fresh();
        const top = y;
        current().drawText(String(n), { x: MARGIN + PAD, y: top - PAD - SIZE + 1.5, size: SIZE, font, color: muted });
        wrapped.forEach((line, i) => current().drawText(line, { x: MARGIN + NUMBER + PAD, y: top - PAD - SIZE - i * LINE + 1.5, size: SIZE, font, color: ink }));
        // Included: Yes and No boxes to tick.
        const boxes = MARGIN + NUMBER + SCOPE + PAD, at = top - PAD - SIZE + 0.5;
        box(boxes, at); current().drawText("Yes", { x: boxes + 12, y: at + 1, size: 8, font, color: muted });
        box(boxes + 42, at); current().drawText("No", { x: boxes + 54, y: at + 1, size: 8, font, color: muted });
        y -= rowHeight;
        current().drawLine({ start: { x: MARGIN, y }, end: { x: MARGIN + INNER, y }, thickness: 0.5, color: rule });
      }
    }
    if (!n) write("No scope lines on this bid form yet.", 10, font, muted);
    // The bid itself, and who signs it.
    if (y - 120 < BOTTOM) newPage();
    y -= 22; blank("Base bid  $", MARGIN, half, y); blank("Bid valid for (days)", MARGIN + half, half, y);
    y -= 22; blank("Alternates", MARGIN, INNER, y);
    y -= 22; blank("Exclusions", MARGIN, INNER, y);
    y -= 30; blank("Signature", MARGIN, half, y); blank("Name and title", MARGIN + half, half * 0.62, y); blank("Date", MARGIN + half + half * 0.62, half * 0.38, y);
    y -= 12;
  }

  footers.forEach(({ page: p, label: text }, i) => {
    const left = cellLines(text, INNER - 160, widthOf(font, 8))[0] ?? "";
    const right = `Page ${i + 1} of ${footers.length}`, w = font.widthOfTextAtSize(right, 8);
    p.drawLine({ start: { x: MARGIN, y: MARGIN + 14 }, end: { x: WIDTH - MARGIN, y: MARGIN + 14 }, thickness: 0.5, color: rule });
    p.drawText(left, { x: MARGIN, y: MARGIN, size: 8, font, color: muted });
    p.drawText(right, { x: WIDTH - MARGIN - w, y: MARGIN, size: 8, font, color: muted });
  });
  return pdf.save();
}

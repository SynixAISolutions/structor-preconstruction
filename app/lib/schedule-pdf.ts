// The project schedule as a PDF (Marcel, 7 Dec: "I want us to be able to export that schedule as well, into a PDF"): every
// activity in schedule order under its phase, with its dates and work days on the left and a bar chart on the right,
// month by month: critical activities in orange, the rest in blue-grey, what's done darker, a milestone as a diamond.
// Landscape US Letter; a long schedule carries on over pages, each with the headings and months again.

import { pdfText } from "./markup-export";
import { cellLines } from "./scope-pdf";
import type { ScheduleRow } from "./schedule";

const WIDTH = 792, HEIGHT = 612, MARGIN = 32, FOOTER = 26;
const ROW = 15, HEAD = 30, SIZE = 7.5;
const COLUMNS = [{ label: "ID", width: 42 }, { label: "Activity", width: 196 }, { label: "Start", width: 56 }, { label: "Finish", width: 56 }, { label: "Days", width: 30 }] as const;
const TABLE = COLUMNS.reduce((sum, c) => sum + c.width, 0);
const CHART_X = MARGIN + TABLE + 8, CHART_W = WIDTH - MARGIN - CHART_X;
const DAY = 86_400_000;
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export type SchedulePdfOptions = { projectName: string; exportedAt: string; dateLabel: (iso: string) => string };

/** The months the chart spans, each with where it starts (0 to 1 of the chart). */
export function chartMonths(start: string, finish: string): { label: string; at: number }[] {
  const from = ms(start), days = Math.max(1, (ms(finish) - from) / DAY + 1), out: { label: string; at: number }[] = [];
  const d = new Date(from);
  d.setUTCDate(1);
  for (; d.getTime() <= ms(finish); d.setUTCMonth(d.getUTCMonth() + 1)) {
    const at = Math.max(0, (d.getTime() - from) / DAY / days);
    out.push({ label: d.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }), at });
  }
  return out;
}

export async function schedulePdf(rows: ScheduleRow[], options: SchedulePdfOptions): Promise<Uint8Array> {
  if (!rows.length) throw new Error("The schedule has no activities to export.");
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfText(`${options.projectName} · Project schedule`));
  pdf.setProducer("Structor"); pdf.setCreator("Structor");
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.13, 0.16), muted = rgb(0.42, 0.47, 0.5), rule = rgb(0.86, 0.88, 0.87), band = rgb(0.95, 0.96, 0.955);
  const critical = rgb(0.9, 0.48, 0.27), criticalDone = rgb(0.72, 0.33, 0.15), other = rgb(0.55, 0.66, 0.74), otherDone = rgb(0.31, 0.43, 0.52), grid = rgb(0.91, 0.92, 0.92);

  const start = rows.map(r => r.start).sort()[0], finish = rows.map(r => r.finish).sort().at(-1)!;
  const from = ms(start), span = Math.max(1, (ms(finish) - from) / DAY + 1);
  const x = (iso: string) => CHART_X + ((ms(iso) - from) / DAY / span) * CHART_W;
  const months = chartMonths(start, finish);
  const fit = (text: string, width: number, face = font, size = SIZE) => cellLines(text, width, t => face.widthOfTextAtSize(t, size))[0] ?? "";

  type Page = ReturnType<typeof pdf.addPage>;
  const pages: Page[] = [];
  let page = null as Page | null, y = 0;
  const current = () => page as Page;
  const newPage = () => {
    page = pdf.addPage([WIDTH, HEIGHT]); pages.push(page); y = HEIGHT - MARGIN;
    current().drawText(pdfText(options.projectName), { x: MARGIN, y: y - 14, size: 14, font: bold, color: ink });
    current().drawText(pdfText(`Project schedule · ${options.dateLabel(start)} to ${options.dateLabel(finish)} · Monday to Saturday work days`), { x: MARGIN, y: y - 28, size: 8.5, font, color: muted });
    y -= 40;
    // Column headings and the months.
    current().drawRectangle({ x: MARGIN, y: y - HEAD, width: WIDTH - MARGIN * 2, height: HEAD, color: band });
    let cx = MARGIN;
    for (const c of COLUMNS) { current().drawText(c.label, { x: cx + 4, y: y - HEAD / 2 - 3, size: 7.5, font: bold, color: muted }); cx += c.width; }
    months.forEach((m, i) => {
      const left = CHART_X + m.at * CHART_W, right = i + 1 < months.length ? CHART_X + months[i + 1].at * CHART_W : CHART_X + CHART_W;
      if (right - left >= 18) current().drawText(pdfText(m.label), { x: left + 2, y: y - HEAD / 2 - 3, size: 6.5, font, color: muted });
    });
    y -= HEAD;
  };
  /** The month lines across one row, drawn before its bar so the bar sits on top. */
  const monthLines = () => months.forEach(m => current().drawLine({ start: { x: CHART_X + m.at * CHART_W, y }, end: { x: CHART_X + m.at * CHART_W, y: y - ROW }, thickness: 0.4, color: grid }));

  let phase = "";
  const room = () => y - ROW < MARGIN + FOOTER;
  newPage();
  for (const row of rows) {
    if (row.phase !== phase) {
      if (y - ROW * 2 < MARGIN + FOOTER) newPage();
      phase = row.phase;
      monthLines();
      current().drawText(fit(phase || "No phase", TABLE - 8, bold, 8), { x: MARGIN + 4, y: y - ROW + 4, size: 8, font: bold, color: ink });
      y -= ROW;
      current().drawLine({ start: { x: MARGIN, y }, end: { x: WIDTH - MARGIN, y }, thickness: 0.4, color: rule });
    }
    if (room()) newPage();
    monthLines();
    let cx = MARGIN;
    const cells = [row.code, row.name, options.dateLabel(row.start), options.dateLabel(row.finish), row.milestone ? "-" : String(row.duration)];
    COLUMNS.forEach((c, i) => { current().drawText(fit(cells[i], c.width - 8), { x: cx + 4, y: y - ROW + 4.5, size: SIZE, font, color: i === 1 ? ink : muted }); cx += c.width; });
    const mid = y - ROW / 2;
    if (row.milestone) {
      const at = x(row.start);
      current().drawSvgPath("M 0 -4 L 4 0 L 0 4 L -4 0 Z", { x: at, y: mid, color: row.critical ? critical : other });
    } else {
      const left = x(row.start), width = Math.max(2, x(row.finish) + CHART_W / span - left);
      current().drawRectangle({ x: left, y: mid - 3.5, width, height: 7, color: row.critical ? critical : other });
      if (row.progress > 0) current().drawRectangle({ x: left, y: mid - 3.5, width: width * Math.min(1, row.progress / 100), height: 7, color: row.critical ? criticalDone : otherDone });
    }
    y -= ROW;
    current().drawLine({ start: { x: MARGIN, y }, end: { x: WIDTH - MARGIN, y }, thickness: 0.3, color: rule });
  }
  // The key and the page numbers.
  const key = "Orange: critical path · Blue-grey: other activities · Darker: done · Diamond: milestone";
  pages.forEach((p, i) => {
    const right = pdfText(`Exported ${options.exportedAt} · Page ${i + 1} of ${pages.length}`), w = font.widthOfTextAtSize(right, 7.5);
    p.drawLine({ start: { x: MARGIN, y: MARGIN + 12 }, end: { x: WIDTH - MARGIN, y: MARGIN + 12 }, thickness: 0.4, color: rule });
    p.drawText(key, { x: MARGIN, y: MARGIN, size: 7.5, font, color: muted });
    p.drawText(right, { x: WIDTH - MARGIN - w, y: MARGIN, size: 7.5, font, color: muted });
  });
  return pdf.save();
}

export const schedulePdfFileName = (projectName: string, today: string) =>
  `${(projectName.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "Project")} schedule ${today}.pdf`;

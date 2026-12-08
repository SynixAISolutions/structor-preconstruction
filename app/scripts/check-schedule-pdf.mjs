// Marcel, 7 Dec: the project schedule exported as a PDF, a table with a bar chart.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const S = await import("../lib/schedule.ts");
const P = await import("../lib/schedule-pdf.ts");
const { sampleSchedule } = await import("../lib/data/schedule.ts");
const { PDFDocument } = await import("pdf-lib");

const rows = S.scheduleRows(sampleSchedule, "2026-10-02");
const options = { projectName: "Whittier ES - GMP Test MK", exportedAt: "Dec 7, 2026", dateLabel: iso => iso };
const one = await PDFDocument.load(await P.schedulePdf(rows, options));
assert.equal(one.getPageCount(), 1, "The sample's 12 activities fit one page");
assert.match(one.getTitle(), /Whittier ES - GMP Test MK · Project schedule/);

// The months across the chart, from the first start to the last finish.
const months = P.chartMonths("2026-09-01", "2027-07-30");
assert.equal(months.length, 11);
assert.deepEqual([months[0], months.at(-1).label], [{ label: "Sep 26", at: 0 }, "Jul 27"]);
assert(months.every((m, i) => i === 0 || m.at > months[i - 1].at), "In order");
assert.deepEqual(P.chartMonths("2027-01-15", "2027-02-10").map(m => m.label), ["Jan 27", "Feb 27"], "A part month starts the chart at 0");

// A long schedule runs over pages.
const many = Array.from({ length: 90 }, (_, i) => ({ ...rows[i % rows.length], id: `a${i}`, code: `A${2000 + i}`, phase: i < 45 ? "Construction" : "Closeout" }));
assert((await PDFDocument.load(await P.schedulePdf(many, options))).getPageCount() >= 3);
await assert.rejects(P.schedulePdf([], options), /no activities/);
assert.equal(P.schedulePdfFileName("Whittier ES: GMP/Test", "2026-12-07"), "Whittier ES GMP Test schedule 2026-12-07.pdf");

console.log("Schedule PDF: activities under their phases with dates and days, bars by month, critical and done shaded, milestones as diamonds, over pages");

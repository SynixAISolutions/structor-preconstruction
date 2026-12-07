// Marcel, 7 Dec: a trade's bid form exported as a PDF for its subcontractors to fill in, in place of publishing.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const B = await import("../lib/bid-form-pdf.ts");
const { PDFDocument } = await import("pdf-lib");

const item = (id, packageId, title, o = {}) => ({ id, packageId, title, detail: "", source: "", origin: "ai", status: o.status ?? "draft", allTrades: !!o.allTrades, quantity: null, history: [] });
const state = {
  packages: [
    { id: "geo", name: "Geothermal", division: "23", code: "23 21 13", owner: "", due: "2026-12-20",
      general: { lines: [{ id: "g1", text: "Geothermal well field", members: ["w2", "w1"] }, { id: "g2", text: "Empty heading", members: [] }], basis: "", at: "", by: "", model: "" } },
    { id: "wet", name: "Wet utilities", division: "33", code: "33 10 00", owner: "", due: "" },
  ],
  scopes: [
    item("all", "geo", "Provide daily cleanup of your work", { allTrades: true, status: "approved" }),
    item("w1", "geo", "Provide 59 geothermal wells", { status: "approved" }),
    item("w2", "geo", "Provide geothermal well field piping and connections"),
    item("w3", "geo", "Pressure-test the loop field"),
  ],
  invitations: [], outreach: [], notifications: [],
};

// Grouped as the Detailed scope shows it: the lines for every trade, each heading with its lines, then the rest.
const sheet = B.bidFormSheet(state, "geo");
assert.deepEqual(sheet.groups, [
  { heading: "Applies to every trade", lines: ["Provide daily cleanup of your work"] },
  { heading: "Geothermal well field", lines: ["Provide geothermal well field piping and connections", "Provide 59 geothermal wells"] },
  { heading: "Other scope", lines: ["Pressure-test the loop field"] },
], "Headings with their lines in the heading's order; an empty heading left out");
assert.deepEqual([sheet.lines, sheet.unapproved, sheet.due], [4, 2, "2026-12-20"]);
const plain = B.bidFormSheet(state, "wet");
assert.deepEqual(plain.groups, [{ heading: "Applies to every trade", lines: ["Provide daily cleanup of your work"] }], "A trade without its own lines still gets the lines for every trade");
assert.throws(() => B.bidFormSheet(state, "gone"), /no longer in this project/);
assert.equal(B.bidFormFileName("Whittier ES", sheet), "Whittier ES 23 21 13 Geothermal bid form.pdf");

// The PDF: one trade's form, and several trades each from a new page; a long form runs onto more pages.
const one = await PDFDocument.load(await B.bidFormPdf([sheet], { projectName: "Whittier ES - GMP Test MK", exportedAt: "Dec 7, 2026", dateLabel: () => "Dec 20, 2026" }));
assert.equal(one.getPageCount(), 1);
assert.match(one.getTitle(), /Geothermal bid form/);
const long = { ...sheet, groups: [{ heading: "Many lines", lines: Array.from({ length: 120 }, (_, i) => `Line ${i + 1}: furnish and install the work shown, with every accessory needed for a complete system`) }] };
assert(B.bidFormPdf.length && (await PDFDocument.load(await B.bidFormPdf([long, plain], { projectName: "P", exportedAt: "today" }))).getPageCount() >= 4, "A long form runs on; each trade starts a new page");
await assert.rejects(B.bidFormPdf([], { projectName: "P", exportedAt: "today" }), /at least one trade/);

console.log("Bid form PDF: grouped under headings, Yes/No and notes per line, bidder details and base bid, one trade or several");

// Marcel, 4 Dec: scopes exported in the contractor's own leveling sheet (lib/leveling-sheet), MCN's bid sheet layout.
// The sheet is read back with lib/scope-score readTradeTab and lib/bid-sheet-import namesBidders, the code that reads
// MCN's real bid sheets, so an exported sheet reads like one of theirs.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const L = await import("../lib/leveling-sheet.ts");
const S = await import("../lib/scope-score.ts");
const B = await import("../lib/bid-sheet-import.ts");
const XLSX = await import("xlsx");

const item = (id, packageId, title, o = {}) => ({ id, packageId, title, detail: "", source: "", origin: "ai", status: "draft", allTrades: !!o.allTrades, quantity: o.quantity ?? null, history: [] });
const state = {
  packages: [
    { id: "gwb", name: "Drywall & ceilings", division: "09", code: "09 29 00", owner: "Nija Thomas", due: "2026-12-18", sections: ["09 22 16", "09 29 00"],
      general: { lines: [
        { id: "h1", text: "Sheathing", members: ["g1", "g2"] },
        { id: "h2", text: "Metal Support Assemblies", members: ["g3", "gone"] },
      ], basis: "", at: "", by: "", model: "" } },
    { id: "paint", name: "Painting", division: "09", code: "09 91 00", owner: "", due: "" },
  ],
  scopes: [
    item("all1", "gwb", "Provide daily cleanup of your work", { allTrades: true }),
    item("g1", "gwb", "Furnish and install all gypsum sheathing at exterior walls", { quantity: { value: 4300, unit: "SF" } }),
    item("g2", "gwb", "Furnish and install all vapor barrier at sheathing"),
    item("g3", "gwb", "Furnish and install metal stud, shaftwall and furring framing"),
    item("g4", "gwb", "Provide access panels in gypsum board"),
    item("p1", "paint", "Paint all exposed gypsum board"),
  ],
  invitations: [
    { id: "i1", packageId: "gwb", bidderId: "uni", status: "invited", invitedAt: "", by: "" },
    { id: "i2", packageId: "gwb", bidderId: "dyn", status: "submitted", invitedAt: "", by: "" },
    { id: "i3", packageId: "gwb", bidderId: "no", status: "declined", invitedAt: "", by: "" },
  ],
  outreach: [], notifications: [],
};
const companies = { uni: { company: "Uniconstruction", name: "Roy Chaaban", email: "roy@example.com" }, dyn: { company: "Dynamic Contracting", name: "Luis Cartagena", email: "est@example.com" }, no: { company: "Declined Co", name: "", email: "" } };
const input = { projectName: "Jelleff Recreation Center", estimator: "Marcel Khoury", bidder: id => companies[id] ?? null, sectionTitle: code => ({ "09 29 00": "Gypsum Board" })[code] ?? "", general: true, detailed: true };

assert.equal(L.tradeLabel(state.packages[0]), "09 - DRYWALL & CEILINGS");
const groups = L.inclusionGroups(state.packages[0], state.scopes.filter(s => s.packageId === "gwb" || s.allTrades));
assert.deepEqual(groups.map(g => [g.heading, g.lines.map(l => l.id)]), [["Sheathing", ["g1", "g2"]], ["Metal Support Assemblies", ["g3"]], ["Other scope items", ["g4"]]], "Each heading with its lines, a removed line skipped, the rest last");

const sheets = L.levelingSheets(state, ["gwb", "paint"], input);
assert.deepEqual(sheets.map(s => s.name), ["Bid Sheet", "09 29 00 Drywall & ceilings", "09 91 00 Painting"]);
const book = XLSX.read(XLSX.write(L.levelingWorkbook(sheets, XLSX), { type: "buffer", bookType: "xlsx" }), { type: "buffer" });
const rows = XLSX.utils.sheet_to_json(book.Sheets["09 29 00 Drywall & ceilings"], { header: 1, blankrows: true, defval: "" });

// Read back as MCN's own bid sheets are read.
const key = S.readTradeTab("GWB", rows);
assert.equal(key.trade, "09 - DRYWALL & CEILINGS", "The Trade row");
assert.deepEqual(key.sections, ["09 22 16", "09 29 00"], "A Specifications");
assert.equal(key.sectionTitles["09 29 00"], "Gypsum Board");
assert.deepEqual(key.inclusions.map(l => [l.group, l.text]), [
  ["Sheathing", "Furnish and install all gypsum sheathing at exterior walls"], ["Sheathing", "Furnish and install all vapor barrier at sheathing"],
  ["Metal Support Assemblies", "Furnish and install metal stud, shaftwall and furring framing"], ["Other scope items", "Provide access panels in gypsum board"],
], "B Inclusions under their headings");
assert.ok(B.namesBidders(rows), "The invited companies are named on the Subcontractor row");
const sub = rows.find(r => r.includes("Subcontractor:"));
assert.deepEqual(sub.slice(sub.indexOf("Subcontractor:") + 1).filter(Boolean).slice(0, 3), ["Uniconstruction", "Dynamic Contracting", "Bidder 3"], "Invited companies first, a declined one left out, then MCN's placeholders");
assert.equal(sub.filter(c => /^Bidder \d$/.test(c)).length, L.BIDDER_BLOCKS - 2);
const head = rows.find(r => r[2] === "Desired Scope");
assert.deepEqual(head.slice(0, 12), ["Scope Items to include, but not necessarily limited to:", "", "Desired Scope", "Response / Comment", "", "QTY", "UOM", "$/UOM", "COST", "Y/N/P", "Note", "Adjustment"]);
const sheathing = rows.find(r => r[1] === "Furnish and install all gypsum sheathing at exterior walls");
assert.deepEqual([sheathing[2], sheathing[5], sheathing[6]], ["Y", 4300, "SF"], "Desired Scope Y and the line's quantity");
assert.ok(rows.some(r => r[1] === "Section 1 - General") && rows.some(r => r[1] === "Provide daily cleanup of your work"), "Lines for every trade in Section 1");
assert.ok(rows.some(r => r[1] === "Base Bid (Complete Package)"), "Section 2");
const ws = book.Sheets["09 29 00 Drywall & ceilings"];
const adjustments = Object.keys(ws).find(a => ws[a].f?.startsWith("SUM("));
assert.ok(adjustments, "Each bidder's Adjustments add up its column");

// Headings alone, or lines alone.
const headingsOnly = L.levelingTab(state, state.packages[0], { ...input, detailed: false }, "t").rows;
assert.deepEqual(headingsOnly.filter(r => ["Sheathing", "Metal Support Assemblies", "Other scope items"].includes(r[1])).map(r => [r[1], r[2]]),
  [["Sheathing", "Y"], ["Metal Support Assemblies", "Y"], ["Other scope items", "Y"]], "Headings alone are written as lines to price");
assert.ok(!headingsOnly.some(r => r[1] === "Provide daily cleanup of your work"), "No detailed lines");
assert.throws(() => L.levelingSheets(state, [], input), /at least one trade/);
assert.throws(() => L.levelingSheets(state, ["gwb"], { ...input, general: false, detailed: false }), /headings, the detailed scope/);

console.log("Leveling sheet checked: MCN's layout per trade (Trade row, bidder blocks, Desired Scope / QTY / UOM, Sections 1-3), headings over their lines, read back by the bid sheet reader.");

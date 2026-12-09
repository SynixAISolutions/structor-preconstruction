// Every mark on a Drawing Flip sheet shows its scope, for every trade (lib/sheet-scope; Marcel, 4 Dec review, item 3: "only
// the yellow ones show their scope when I click; the green and the dark yellow, the precast panel connections, show
// nothing"). One sheet is built the way the app builds it: Aluminum & Glazing's reading pins its line's highlight; Steel's
// reading finds a line the bid form already had, so its finding is set aside as a duplicate and its highlight is placed
// linked to nothing; a note matched to Precast and Steel is placed by a person (Matched multiple trades), which adds lines
// and no highlight; and the read of every sheet gives each trade its printed lines there. Then: every mark, region or
// printed line, finds its trade's line; the trades on the sheet, with their items, for the panel; and their colours.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const X = await import("../lib/extraction.ts");
const F = await import("../lib/drawing-flip.ts");
const P = await import("../lib/procurement.ts");
const M = await import("../lib/multiple-trades.ts");
const Q = await import("../lib/sheet-scope.ts");

const at = "2026-12-04T10:00:00.000Z", file = "Drawings.pdf", sheet = "A2.1", pageNumber = 12;
let procurement = { packages: [], scopes: [], invitations: [], outreach: [], notifications: [] };
for (const [id, name, code] of [["glazing", "Aluminum & Glazing", "08 41 13"], ["precast", "Precast Concrete", "03 45 00"], ["steel", "Steel & Misc Metals", "05 50 00"]]) procurement = P.addPackage(procurement, { id, name, code });
let flip = F.addPage(F.EMPTY_DRAWING_FLIP, { sheet, documentId: "doc-1", documentName: file, pageNumber });
let extraction = X.EMPTY_EXTRACTION;
const cite = quote => [{ document: file, page: pageNumber, sheet, quote }];
const run = (packageIds, drafts, model = "test") => ({ packageIds, engine: { mode: "live", model }, documents: [{ name: file, pages: 40 }], startedAt: at, finishedAt: at, drafts });
/** A trade's reading as lib/auto-scopes records it: its lines into the bid form, then its highlights onto Drawing Flip. */
const read = input => {
  extraction = X.recordRun(extraction, procurement, input);
  const added = X.addRunToBidForms({ extraction, procurement }, extraction.runs.at(-1).id, at);
  const shown = X.placeHighlights({ ...added, flip }, extraction.runs.at(-1).id, at);
  ({ extraction, procurement, flip } = shown);
};
const pinned = (key, packageId, title, quote, y) => [
  { kind: "scope", key, packageId, title, detail: "", source: sheet, citations: cite(quote) },
  { kind: "region", key: `${key}-text-1`, packageId, sheet, label: title, polygon: F.rectangle(0.1, y, 0.2, 0.02), anchor: "text", confidence: 0.9, scopeKeys: [key], citations: cite(quote) },
];

// Aluminum & Glazing: its line and its highlight on the words, linked.
read(run(["glazing"], pinned("g1", "glazing", "Provide storefront system SF-1", "STOREFRONT SYSTEM SF-1", 0.2)));
// Steel: the estimator had the line already, so the reading's finding is set aside ("Already in the bid form") and names no line.
procurement = P.addScope(procurement, { packageId: "steel", title: "Provide embed plates at precast panels", source: sheet, origin: "estimator" }, "Marcel Khoury", at);
read(run(["steel"], pinned("s1", "steel", "Provide embed plates at precast panels", "EMBED PLATES AT PRECAST PANELS", 0.4)));
// A note matched to Precast and Steel, placed in both by a person (app/ui/matched-multiple-trades, useExtraction addFoundLines).
const note = { docId: "doc-1", page: pageNumber, sheet, title: "WEST ELEVATION", discipline: "Architectural", line: "12 PRECAST PANEL CONNECTIONS", ids: ["precast", "steel"] };
extraction = X.recordRun(extraction, procurement, M.choiceRun([note], ["precast", "steel"], () => ({ name: file, pages: 40 }), at));
({ extraction, procurement } = X.addRunToBidForms({ extraction, procurement }, extraction.runs.at(-1).id, at));

// The read of every sheet: each trade's printed lines on the sheet (lib/use-drawing-references), boxed in its colour.
const lines = new Map([["glazing", ["STOREFRONT SYSTEM SF-1"]], ["precast", ["12 PRECAST PANEL CONNECTIONS"]], ["steel", ["12 PRECAST PANEL CONNECTIONS", "EMBED PLATES AT PRECAST PANELS"]]]);
const page = flip.pages[0], regions = flip.regions;
const title = id => procurement.scopes.find(s => s.id === id)?.title;

// The cause: what the sheet's marks carried. Only Aluminum & Glazing's highlight names its line; Steel's names none, and a
// printed line names nothing at all, so clicking it could only filter the trade.
assert.deepEqual(regions.map(r => [r.packageId, r.scopeIds.map(title)]), [["glazing", ["Provide storefront system SF-1"]], ["steel", []]]);
assert.equal(procurement.scopes.filter(s => s.packageId === "precast").length, 1, "Precast's line from the note is in its bid form");
assert.ok(!regions.some(r => r.packageId === "precast"), "and has no highlight: only the printed line marks it");

// The fix: every mark finds its trade's line, whatever placed it.
const index = Q.sheetIndex(page, procurement, extraction.drafts);
const marks = [...regions.map(region => ({ kind: "region", region })), ...[...lines].flatMap(([packageId, printed]) => printed.map(line => ({ kind: "line", packageId, line })))];
for (const mark of marks) {
  const trade = mark.kind === "region" ? mark.region.packageId : mark.packageId, found = Q.scopesForMark(index, mark);
  assert.ok(found.length, `${trade}'s ${mark.kind} "${mark.kind === "region" ? mark.region.label : mark.line}" shows its scope`);
  assert.ok(found.every(s => s.packageId === trade || s.allTrades), `${trade}'s mark shows ${trade}'s lines`);
}
const shows = mark => Q.scopesForMark(index, mark).map(s => s.title);
assert.deepEqual(shows({ kind: "region", region: regions[1] }), ["Provide embed plates at precast panels"], "Steel's highlight from a set-aside finding: the line it duplicated");
assert.deepEqual(shows({ kind: "line", packageId: "precast", line: "12 PRECAST PANEL CONNECTIONS" }), ["Precast panel connections"], "the note in Precast");
assert.deepEqual(shows({ kind: "line", packageId: "steel", line: "12 PRECAST PANEL CONNECTIONS" }), ["Precast panel connections"], "the same note in Steel: Steel's own line");
assert.notEqual(Q.scopesForMark(index, { kind: "line", packageId: "steel", line: "12 PRECAST PANEL CONNECTIONS" })[0].id, Q.scopesForMark(index, { kind: "line", packageId: "precast", line: "12 PRECAST PANEL CONNECTIONS" })[0].id);
assert.deepEqual(shows({ kind: "line", packageId: "steel", line: "EMBED PLATES AT PRECAST PANELS" }), ["Provide embed plates at precast panels"], "a printed line found by the words its line's finding quotes");
assert.deepEqual(shows({ kind: "line", packageId: "glazing", line: "SEE STRUCTURAL" }), [], "words no line quotes show nothing");
// Words whose lines are all in other trades (a line moved after it was read) show those lines, in their own trades.
assert.deepEqual(Q.scopesForMark(index, { kind: "line", packageId: "glazing", line: "PRECAST PANEL CONNECTIONS" }).map(s => s.packageId), ["precast", "steel"]);
const storefront = Q.scopesForMark(index, { kind: "region", region: regions[0] })[0];
const moved = P.moveScope(procurement, storefront.id, "precast", "Marcel Khoury", at);
const movedIndex = Q.sheetIndex(page, moved, extraction.drafts);
assert.equal(Q.scopesForMark(movedIndex, { kind: "line", packageId: "glazing", line: "STOREFRONT SYSTEM SF-1" })[0]?.packageId, "precast");
assert.deepEqual(Q.sheetTrades(movedIndex, [], new Map([["glazing", ["STOREFRONT SYSTEM SF-1"]]]), moved.packages.map(p => p.id)).map(t => [t.packageId, t.items.length]), [["glazing", 0], ["precast", 1]], "listed under the trade it is in now");

// Quotes and lines: the same letters, or one holding the other; a short code only whole.
assert.ok(Q.quotesLine("Precast panel connections", "12 PRECAST PANEL CONNECTIONS"));
assert.ok(!Q.quotesLine("ACP-1", "ACP-10 ACOUSTICAL PANEL"), "ACP-1 isn't found in ACP-10");
assert.ok(Q.quotesLine("ACP-1", "ACP 1"));

// The panel: the trades on the sheet in package order, each with its items and its marks there.
const trades = Q.sheetTrades(index, regions, lines, procurement.packages.map(p => p.id));
assert.deepEqual(trades.map(t => [t.packageId, t.marks, t.items.map(i => [i.title, i.regionIds.length, i.lines.length])]), [
  ["glazing", 2, [["Provide storefront system SF-1", 1, 1]]],
  ["precast", 1, [["Precast panel connections", 0, 1]]],
  ["steel", 3, [["Provide embed plates at precast panels", 1, 1], ["Precast panel connections", 0, 1]]],
]);
// A mark nothing stands behind is still an item, so it can be opened.
const loose = Q.sheetTrades(index, [], new Map([["precast", ["SEE STRUCTURAL FOR BEARING"]]]), ["precast"]);
assert.deepEqual(loose[0].items.map(i => [i.scopeId, i.title]), [[null, "See structural for bearing"]]);

// A printed note and the lines that say it in their own words (Marcel, 9 Dec, Whittier): the ceiling legend's "WOOD SLAT
// CEILING SYSTEM" showed "Not in the bid form yet" beside Carpentry's "Furnish and install wood slat ceiling system at Level
// 01 Area B", which no finding on the sheet quotes. A line from the note's own sheet, or from no sheet, stands for it there;
// one from another sheet only is listed as that sheet's: AC110B (Level U1) has no line of its own.
let wood = { packages: [], scopes: [], invitations: [], outreach: [], notifications: [] };
for (const [id, name, code] of [["carpentry", "Carpentry", "06 10 00"], ["drywall", "Drywall", "09 21 16"]]) wood = P.addPackage(wood, { id, name, code });
for (const [title, source] of [["Furnish and install wood slat ceiling system at Level 01 Area B.", "AC111B"], ["Furnish and install wood slat ceiling system at Level 02 Area B.", "AC112B · your bid forms"], ["Furnish and install solid wood blocking.", "AC111B"]])
  wood = P.addScope(wood, { packageId: "carpentry", title, source, origin: "ai" }, "Structor", at);
const woodTitle = id => wood.scopes.find(s => s.id === id)?.title;
const legend = "WOOD SLAT CEILING SYSTEM";
const onSheet = sheet => Q.sheetIndex({ sheet, documentName: "Vol 1.pdf", pageNumber: 160 }, wood, []);
const u1 = onSheet("AC110B"), l1 = onSheet("AC111B");
assert.deepEqual(Q.scopesForMark(l1, { kind: "line", packageId: "carpentry", line: legend }).map(s => s.title), ["Furnish and install wood slat ceiling system at Level 01 Area B."], "on AC111B: its own sheet's line");
assert.deepEqual(Q.scopesForMark(u1, { kind: "line", packageId: "carpentry", line: legend }), [], "on AC110B no line is that sheet's");
assert.deepEqual(Q.linesSaying(u1, "carpentry", legend).elsewhere.map(s => s.source), ["AC111B", "AC112B · your bid forms"], "the lines saying it for other sheets");
assert.deepEqual(Q.linesSaying(u1, "drywall", legend), { here: [], elsewhere: [] }, "another trade's lines are its own");
const u1Items = Q.sheetTrades(u1, [], new Map([["carpentry", [legend]]]), ["carpentry", "drywall"])[0].items;
assert.deepEqual(u1Items.map(i => [i.scopeId, i.title, i.elsewhere.map(woodTitle)]), [[null, "Wood slat ceiling system", ["Furnish and install wood slat ceiling system at Level 01 Area B.", "Furnish and install wood slat ceiling system at Level 02 Area B."]]], "an item with no line here, and the lines that say it for other sheets");
assert.deepEqual(Q.sheetTrades(l1, [], new Map([["carpentry", [legend]]]), ["carpentry"])[0].items.map(i => [woodTitle(i.scopeId), i.elsewhere.length]), [["Furnish and install wood slat ceiling system at Level 01 Area B.", 0]]);
// A spec section's line is no sheet's: it stands for the note wherever it is printed.
const spec = P.addScope(wood, { packageId: "carpentry", title: "Furnish and install wood slat ceiling system with acoustic backer.", source: "09 54 00 · §2.1.A", origin: "ai" }, "Structor", at);
assert.deepEqual(Q.scopesForMark(Q.sheetIndex({ sheet: "AC110B", documentName: "Vol 1.pdf", pageNumber: 160 }, spec, []), { kind: "line", packageId: "carpentry", line: legend }).map(s => s.source), ["09 54 00 · §2.1.A"]);
// A code, or a few letters, is never found inside a line's words.
assert.deepEqual(Q.linesSaying(l1, "carpentry", "WDC-1"), { here: [], elsewhere: [] });
assert.deepEqual(Q.linesSaying(l1, "carpentry", "03 WOOD"), { here: [], elsewhere: [] }, "WOOD is too short to stand for a line");

// Colours: a trade keeps its place in the palette, except two trades on one sheet never share a colour there.
const ids = Array.from({ length: 10 }, (_, i) => `t${i}`);
const slots = Q.colourSlots(ids, ["t0", "t3", "t8"], 8);
assert.deepEqual([slots.get("t0"), slots.get("t3"), slots.get("t8"), slots.get("t9")], [0, 3, 1, 1], "t8 would be t0's colour: it takes the next free one; t9 isn't on the sheet");
assert.deepEqual(new Set(["t0", "t3", "t8"].map(id => slots.get(id))).size, 3);
assert.deepEqual([...Q.colourSlots(ids, [], 8).values()], [0, 1, 2, 3, 4, 5, 6, 7, 0, 1]);

console.log(`sheet scope: ${marks.length} marks on ${sheet} across ${trades.length} trades, each showing its line (before: ${regions.filter(r => r.scopeIds.length).length} of ${marks.length}).`);

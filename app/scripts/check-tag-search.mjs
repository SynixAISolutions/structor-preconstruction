// Wall, door and window tags searched on every sheet (lib/tag-search, lib/tag-symbols; Danial, 27 Nov: "search it across all
// the text read so far; if it matches any, check which sheet it's on and see what it is, wall or window or door"; "I need a
// good accuracy fix for this"). A made-up drawing set is drawn as a real PDF (pdf-lib) and read back as the app reads a sheet
// (pdf.js: its words and its linework). The codes come from its partition types, door schedule and window schedule; every sheet
// is searched; and what counts is checked: whole codes only, nothing on the legend or schedule itself, the same tag in one spot
// once, the symbol drawn around each tag, the family, plans apart from elevations, and the counts. Then the review: confirm and
// reject, and the counts a takeoff line can take as its quantity.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const S = await import("../lib/tag-search.ts");
const Y = await import("../lib/tag-symbols.ts");
const T = await import("../lib/text-anchor.ts");
const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const { PDFDocument, StandardFonts, rgb, degrees } = await import("pdf-lib");

// ── Codes ──
assert.equal(S.codeKey("SA. 3. 10"), "SA3.10", "a plan's spaced code reads as the schedule's");
assert.equal(S.codeKey("SA.3.10"), "SA3.10");
assert.equal(S.codeKey("w-2"), "W2");
assert.equal(S.codeKey("101-A"), "101A");
assert.notEqual(S.codeKey("1.01"), S.codeKey("101"), "a dot between digits is kept: door 1.01 is not room 101");
assert.ok(["A1", "101A", "SA.3.10", "W-2", "SF-1", "A", "D1", "1.01", "A10300"].every(S.isTagCode), "codes as legends print them");
assert.ok(!["TYPE", "MARK", "3'-0\"", "1/2", "PAINT", "HM", "", "SEE NOTE"].some(S.isTagCode), "headings, sizes, words and abbreviations aren't codes");
assert.deepEqual(["A1000", "101", "A", "3", "W-2"].map(S.codeStrength), ["strong", "number", "short", "short", "strong"]);

// ── What a sheet shows, from its title and discipline ──
const view = (sheet, title, discipline = "Architectural") => S.sheetView({ sheet, title, discipline });
assert.equal(view("A-101", "FIRST FLOOR PLAN"), "plan");
assert.equal(view("A-401", "ENLARGED TOILET PLANS"), "enlarged plan", "an enlarged plan repeats the floor plan's doors");
assert.equal(view("A-121", "FIRST FLOOR REFLECTED CEILING PLAN"), "ceiling plan");
assert.equal(view("AD-101", "FIRST FLOOR DEMOLITION PLAN", "Architectural demolition"), "demolition");
assert.equal(view("A-201", "EXTERIOR ELEVATIONS"), "elevation");
assert.equal(view("A-301", "BUILDING SECTIONS"), "section");
assert.equal(view("A-521", "DOOR DETAILS"), "detail");
assert.equal(view("A-601", "DOOR AND WINDOW SCHEDULES"), "schedule");
assert.equal(view("A-001", "PARTITION TYPES"), "schedule");
assert.equal(view("A-103", "FLOOR PLAN AND DOOR SCHEDULE"), "plan", "a plan with a schedule printed on it is a plan");
assert.equal(view("A-202", ""), "elevation", "a sheet whose title wasn't read: its number's type digit");
assert.equal(view("A-110", "ROOF PLAN"), "other");
assert.deepEqual(S.definitionFamilies("DOOR AND WINDOW SCHEDULES"), ["door", "window"]);
assert.deepEqual(S.definitionFamilies("CURTAIN WALL TYPES"), ["window"], "a curtain wall is glazing, not a wall type");
assert.deepEqual(S.definitionFamilies("INTERIOR PARTITION TYPES & DETAILS"), ["wall"]);
assert.ok(S.isDefinitionSheet("DOOR SCHEDULE") && !S.isDefinitionSheet("FLOOR PLAN AND DOOR SCHEDULE") && !S.isDefinitionSheet("FIRST FLOOR PLAN"));

// ── Whole tokens, in the words of a sheet ──
const page = { width: 2592, height: 1728 };
const box = (str, x, y, w = 0.012, h = 0.006) => ({ str, x, y, w, h });
const sample = [box("A1", 0.1, 0.1), box("A10", 0.2, 0.1), box("SA1", 0.3, 0.1), box("A1-2", 0.4, 0.1), box("A1.5", 0.5, 0.1), box("(A1)", 0.6, 0.1),
  box("W-2", 0.7, 0.1), box("SA. 3. 10", 0.8, 0.1, 0.03), box("1.01", 0.9, 0.1), box("SEE TYPE A1.", 0.1, 0.2, 0.06), box("103", 0.3, 0.3, 0.009), box("A", 0.309, 0.3, 0.003)];
const found = S.findTags(sample, "A-101", new Set(["A1", "W2", "SA3.10", "101", "103A"]), page);
assert.deepEqual(found.map(h => [h.text, h.alone]), [["A1", true], ["A1", true], ["W-2", true], ["SA. 3. 10", true], ["A1", false], ["103A", true]],
  "A1 alone and in brackets, never inside A10, SA1, A1-2 or A1.5; W-2 for W2; the spaced code; A1 in a note; a code split in two pieces");
assert.ok(!found.some(h => h.key === "101"), "1.01 is not 101");
const note = found[4];
assert.ok(note.at[0] > 0.1 + 0.06 * 0.6 && note.at[2] < 0.02, "in a longer line, the hit is the code's own characters");
assert.match(note.id, /^A1@A101@\d+,\d+$/, "a hit's id is its code, sheet and spot, so a review survives a new search");
const room = S.findTags([box("OFFICE", 0.5, 0.5, 0.02), box("101", 0.505, 0.508, 0.01)], "A-101", new Set(["101"]), page);
assert.equal(room[0].beside, "OFFICE", "a bare number printed under a word: a room tag");

// What Whittier's real sheets taught (30 Nov): a drawing index, keynotes, title-block addresses and fire ratings aren't codes.
const general = { sheet: "G-001", title: "COVER SHEET", discipline: "General" };
const index = [box("A-012", 0.1, 0.1), box("PARTITION TYPES", 0.13, 0.1, 0.05), box("A-023", 0.1, 0.12), box("EXTERIOR ASSEMBLIES", 0.13, 0.12, 0.06), box("A-100", 0.1, 0.14), box("OVERALL PLANS", 0.13, 0.14, 0.05)];
assert.deepEqual(S.readDefinitions(index, general), [], "a drawing index's sheet titles aren't legend headings");
const ratings = [box("PARTITION TYPES", 0.3, 0.3, 0.05), box("A1", 0.3, 0.32), box("3-5/8 IN METAL STUDS, 5/8 GWB EACH SIDE", 0.32, 0.32, 0.1),
  box("1", 0.3, 0.34), box("1 HOUR FIRE BARRIER", 0.32, 0.34, 0.06)];
assert.deepEqual(S.readDefinitions(ratings, { sheet: "A-012", title: "PARTITION TYPES", discipline: "Architectural" }).map(d => d.code), ["A1"], "a fire rating keyed by a number is no wall type");
const titleBlock = [box("WINDOW TYPES", 0.91, 0.3, 0.05), box("3340", 0.91, 0.32), box("NORTHHAMPTON ST, NW", 0.93, 0.32, 0.05)];
assert.deepEqual(S.readDefinitions(titleBlock, { sheet: "A-604", title: "WINDOW TYPES", discipline: "Architectural" }), [], "nothing in the title block's strip is read");
assert.equal(S.isTagCode("098129"), false, "a specification section is no tag");
assert.equal(S.isTagCode("1001"), true);
const centerLine = [box("WALL TYPES", 0.3, 0.5, 0.04), box("C", 0.3, 0.52), box("L CENTER LINE", 0.32, 0.52, 0.04), box("A1", 0.3, 0.54), box("3-5/8 IN STUDS, GWB EACH SIDE", 0.32, 0.54, 0.08)];
assert.deepEqual(S.readDefinitions(centerLine, { sheet: "ID-001", title: "LEGENDS", discipline: "Interiors" }).map(d => d.code), ["A1"], "a drafting symbol's key (2626's ID-001: C L CENTER LINE) is no type");
const indexDefs = [{ family: "wall", code: "A-023", key: S.codeKey("A-023"), sheet: "G-001", what: "", how: "legend" }, { family: "wall", code: "A1", key: "A1", sheet: "A-012", what: "", how: "legend" }];
assert.deepEqual(S.notSheetNumbers(indexDefs, [{ sheet: "A-023" }, { sheet: "A-100" }]).map(d => d.code), ["A1"], "one of the set's sheet numbers is a sheet, not a code");

// ── A drawing set, drawn ──
const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
const black = rgb(0, 0, 0), W = 2592, H = 1728, TAG = 7;
const sheets = [];
const sheet = (number, title, discipline = "Architectural") => { const p = doc.addPage([W, H]); sheets.push({ sheet: number, title, discipline }); return p; };
const width = (t, size) => font.widthOfTextAtSize(t, size);
const text = (p, t, cx, cy, size = TAG) => p.drawText(t, { x: cx - width(t, size) / 2, y: cy - size * 0.35, size, font });
const left = (p, t, x, y, size = TAG) => p.drawText(t, { x, y, size, font });
const line = (p, x1, y1, x2, y2) => p.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.5, color: black });
const outline = { borderColor: black, borderWidth: 0.5 };
const hexagon = (p, cx, cy, r = 9) => p.drawSvgPath(`M ${-r} 0 L ${-r / 2} ${-r * 0.8} L ${r / 2} ${-r * 0.8} L ${r} 0 L ${r / 2} ${r * 0.8} L ${-r / 2} ${r * 0.8} Z`, { x: cx, y: cy, ...outline });
const diamond = (p, cx, cy) => p.drawSvgPath("M 0 -8 L 12 0 L 0 8 L -12 0 Z", { x: cx, y: cy, ...outline });
const circle = (p, cx, cy, r = 10) => p.drawCircle({ x: cx, y: cy, size: r, ...outline });
const wallTag = (p, code, cx, cy) => { hexagon(p, cx, cy); text(p, code, cx, cy); };
const doorTag = (p, code, cx, cy) => { circle(p, cx, cy); text(p, code, cx, cy); };
const windowTag = (p, code, cx, cy) => { diamond(p, cx, cy); text(p, code, cx, cy); };

// The partition types: each type's caption and description, and its tag as the legend draws it.
const a001 = sheet("A-001", "PARTITION TYPES");
left(a001, "PARTITION TYPES", 100, 1600, 14);
[["A1", "3-5/8\" MTL STUDS, 1 LAYER 5/8\" GWB EA SIDE"], ["A10", "6\" MTL STUDS, 2 LAYERS 5/8\" GWB EA SIDE"], ["B2", "6\" MTL STUDS, 1 LAYER GWB EA SIDE, BATT INSULATION"]].forEach(([code, what], i) => {
  wallTag(a001, code, 120 + i * 500, 1450);
  left(a001, `TYPE ${code}`, 100 + i * 500, 1400, 10);
  left(a001, what, 100 + i * 500, 1385);
});
left(a001, "TYPE X", 100, 1300); // a gypsum board, in a wall legend
left(a001, "TYPE P1", 1600, 1400, 10); left(a001, "PLASTER ON 6\" CMU", 1600, 1385); // P1 is also a window type, below
left(a001, "PARTITION TYPE KEY", 1700, 1600, 12);
left(a001, "S = STEEL STUD", 1700, 1580);

// The door schedule, its TYPE column under DOOR and a TYPE under FRAME, and the window schedule beside it.
const a601 = sheet("A-601", "DOOR AND WINDOW SCHEDULES");
left(a601, "DOOR SCHEDULE", 100, 1600, 14);
left(a601, "DOOR", 300, 1560); left(a601, "FRAME", 400, 1560);
[["MARK", 100], ["WIDTH", 160], ["HEIGHT", 220], ["TYPE", 300], ["TYPE", 400]].forEach(([t, x]) => left(a601, t, x, 1545));
[["101", "3'-0\"", "7'-0\"", "D1", "F1"], ["102", "3'-0\"", "7'-0\"", "D1", "F1"], ["103A", "6'-0\"", "7'-0\"", "D2", "F2"], ["104", "3'-0\"", "7'-0\"", "D2", "F1"]]
  .forEach((row, i) => row.forEach((t, j) => left(a601, t, [100, 160, 220, 300, 400][j], 1525 - i * 15)));
left(a601, "HARDWARE SETS", 700, 1600, 12); left(a601, "NO.", 700, 1545); // a numbered table that isn't tags, on the door schedule sheet
[["1", "HINGES, LOCKSET, CLOSER"], ["2", "HINGES, PASSAGE SET"]].forEach(([n, what], i) => { left(a601, n, 700, 1525 - i * 15); left(a601, what, 730, 1525 - i * 15); });
left(a601, "WINDOW SCHEDULE", 1300, 1600, 14);
[["TYPE", 1300], ["WIDTH", 1360], ["HEIGHT", 1420]].forEach(([t, x]) => left(a601, t, x, 1545));
[["W1", "4'-0\"", "5'-0\""], ["W2", "3'-0\"", "5'-0\""], ["W3", "6'-0\"", "5'-0\""], ["P1", "2'-0\"", "8'-0\""]].forEach((row, i) => row.forEach((t, j) => left(a601, t, [1300, 1360, 1420][j], 1525 - i * 15)));
left(a601, "STOREFRONT - SF-1", 1300, 1300, 10);

// The first floor plan: tags in their symbols, codes that only look alike, room tags, a note, a legend, a block.
const a101 = sheet("A-101", "FIRST FLOOR PLAN");
left(a101, "FIRST FLOOR PLAN", 100, 80, 14);
wallTag(a101, "A1", 300, 1200); wallTag(a101, "A1", 600, 1200); wallTag(a101, "A1", 900, 1200);
text(a101, "A1", 900.4, 1200.2); // printed twice, a bold effect
wallTag(a101, "A10", 1200, 1200); wallTag(a101, "B2", 1500, 1200);
left(a101, "SA1", 300, 1000); left(a101, "A1-2", 400, 1000); left(a101, "A1.5", 500, 1000);
left(a101, "PROVIDE TYPE A1 PARTITIONS AT ALL CORRIDORS.", 1800, 1500, 6);
text(a101, "A1", 1800, 1200); line(a101, 1700, 1190, 1900, 1190); // a code beside a wall, with no tag symbol
doorTag(a101, "101", 300, 800); doorTag(a101, "102", 600, 800);
text(a101, "OFFICE", 300, 712, 8); text(a101, "101", 300, 700, 8); // a room tag
a101.drawRectangle({ x: 570, y: 690, width: 60, height: 32, ...outline }); text(a101, "STORAGE", 600, 712, 8); text(a101, "102", 600, 700, 8); // a boxed room tag
text(a101, "LOBBY", 900, 716, 8); a101.drawRectangle({ x: 885, y: 693, width: 30, height: 14, ...outline }); text(a101, "104", 900, 700, 8); // a room number boxed on its own, its name above
windowTag(a101, "W1", 300, 600); windowTag(a101, "W1", 600, 600); windowTag(a101, "W2", 900, 600);
circle(a101, 1200, 600); text(a101, "W2", 1200, 600); // a window code in a door's symbol
text(a101, "W1", 1500, 400, 24); // a big W1, no symbol
left(a101, "WALL TYPE LEGEND", 2200, 400, 12); wallTag(a101, "B2", 2215, 370); left(a101, "6\" MTL STUD, 1 LAYER GWB EA SIDE", 2240, 367);
wallTag(a101, "P1", 1800, 900); windowTag(a101, "P1", 2100, 900); // one code, two families: the symbol decides
// Door 103A is a block: its circle and its text come through a form XObject's matrix.
const block = doc.addPage([60, 60]);
doorTag(block, "103A", 30, 30);
a101.drawPage(await doc.embedPage(block, undefined, [1, 0, 0, 1, 5, 7]), { x: 865, y: 763 });
doc.removePage(doc.getPageCount() - 1);

// The second floor plan, stored turned: the page rotated, its words turned back to read upright.
const a102 = sheet("A-102", "SECOND FLOOR PLAN");
a102.setRotation(degrees(90));
const upright = (p, t, cx, cy, size = TAG) => p.drawText(t, { x: cx + size * 0.35, y: cy - width(t, size) / 2, size, font, rotate: degrees(90) });
upright(a102, "SECOND FLOOR PLAN", 2500, 300, 14);
for (const [code, cx, cy] of [["A1", 400, 400], ["A1", 400, 800], ["B2", 400, 1200]]) { hexagon(a102, cx, cy); upright(a102, code, cx, cy); }
diamond(a102, 800, 400); upright(a102, "W1", 800, 400);

const a103 = sheet("A-103", "THIRD FLOOR PLAN"); // words only: no linework to check a symbol
text(a103, "A1", 400, 400); text(a103, "W1", 800, 400); text(a103, "P1", 1200, 400);
const a201 = sheet("A-201", "EXTERIOR ELEVATIONS");
for (const x of [300, 600, 900]) windowTag(a201, "W1", x, 900);
windowTag(a201, "W3", 1200, 900); windowTag(a201, "W3", 1500, 900); windowTag(a201, "SF-1", 1800, 900);
const a401 = sheet("A-401", "ENLARGED TOILET PLANS");
doorTag(a401, "101", 500, 500);
const a501 = sheet("A-501", "WALL SECTIONS AND DETAILS");
wallTag(a501, "A1", 500, 500);
const m101 = sheet("M-101", "FIRST FLOOR MECHANICAL PLAN", "Mechanical");
doorTag(m101, "D1", 500, 500); // a damper, on another discipline's sheet

// ── Read back as the app reads a sheet ──
const pdf = await pdfjs.getDocument({ data: new Uint8Array(await doc.save()), verbosity: 0 }).promise;
assert.equal(pdf.numPages, sheets.length);
const read = [];
for (const [i, row] of sheets.entries()) {
  const p = await pdf.getPage(i + 1), vp = p.getViewport({ scale: 1 }), items = (await p.getTextContent()).items;
  read.push({ row, p, vp, items, boxes: S.tagTextBoxes(items, vp) });
}
const plain = read.find(r => r.row.sheet === "A-101");
assert.deepEqual(S.tagTextBoxes(plain.items, plain.vp), T.pageTextBoxes(plain.items, plain.vp), "upright words: the same boxes as every other reader of the sheet");

// Definitions: every sheet's legends and schedules.
const raw = read.flatMap(r => S.readDefinitions(r.boxes, r.row));
const definitions = S.mergeDefinitions(raw);
const codes = family => definitions.filter(d => d.family === family).map(d => d.code);
assert.deepEqual(codes("wall"), ["A1", "A10", "B2", "P1"], "the partition types' captions and the legend on the plan; not TYPE X (a gypsum board), S (a code key) or KEY");
assert.deepEqual(definitions.filter(d => d.family === "door").map(d => `${d.code}:${d.kind}`), ["101:mark", "102:mark", "103A:mark", "104:mark", "D1:type", "D2:type"], "the schedule's marks and its DOOR TYPE column; never the FRAME TYPE column, nor the hardware sets' numbers under their own heading");
assert.deepEqual(codes("window"), ["P1", "SF-1", "W1", "W2", "W3"], "the window schedule's TYPE column (not mistaken for the door schedule beside it) and the storefront caption");
const a1 = definitions.find(d => d.key === "A1");
assert.equal(a1.how, "caption"); assert.equal(a1.sheet, "A-001");
assert.match(a1.what, /3-5\/8" MTL STUDS/, "the caption's description");
assert.equal(definitions.find(d => d.key === "101").what, "3'-0\" 7'-0\" D1 F1", "the schedule row's other cells, not the hardware sets or window schedule printed beside it");
const legend = raw.find(d => d.sheet === "A-101" && d.key === "B2");
assert.ok(legend && legend.how === "legend" && legend.area, "a wall type legend printed on the floor plan, with its place on the sheet");

// The search: every sheet's words for every code, then the linework around each hit.
const keys = new Set(definitions.map(d => d.key));
const hits = [];
for (const r of read) {
  const size = { width: r.vp.width, height: r.vp.height };
  const own = S.findTags(r.boxes, r.row.sheet, keys, size);
  if (!own.length) continue;
  const reads = Y.symbolsAround(await r.p.getOperatorList(), pdfjs.OPS, r.vp.transform, S.symbolTargets(own, size));
  hits.push(...S.measureHits(own, reads, r.boxes, size));
}
const symbolsOf = (sheetNo, key) => hits.filter(h => h.sheet === sheetNo && h.key === key).map(h => h.symbol ?? "no linework");
assert.deepEqual(symbolsOf("A-101", "A1").sort(), ["hexagon", "hexagon", "hexagon", "hexagon", "no linework", "none"], "three tags (one printed twice), the note (no linework near it), the code beside a wall (linework, no symbol)");
assert.deepEqual(symbolsOf("A-101", "103A"), ["circle"], "the block's circle, through the form's matrix");
assert.deepEqual(symbolsOf("A-102", "A1"), ["hexagon", "hexagon"], "on the turned sheet, the upright words sit in their symbols");
assert.deepEqual(symbolsOf("A-103", "W1"), ["no linework"]);
assert.deepEqual(symbolsOf("A-101", "102").sort(), ["circle", "none"], "the door tag's circle; the room tag's box holds a word, so it is no tag symbol");
{
  // Laid flat from its start point (pageTextBoxes), a turned sheet's word misses its symbol.
  const r = read.find(x => x.row.sheet === "A-102"), size = { width: r.vp.width, height: r.vp.height };
  const flat = S.findTags(T.pageTextBoxes(r.items, r.vp), "A-102", keys, size);
  const kinds = Y.symbolsAround(await r.p.getOperatorList(), pdfjs.OPS, r.vp.transform, S.symbolTargets(flat, size)).map(s => s.kind);
  assert.ok(kinds.filter(Boolean).length < flat.length, "boxes laid flat lose the turned sheet's symbols");
}

// The checks.
const areas = raw.flatMap(d => d.area ? [{ sheet: d.sheet, area: d.area }] : []);
const verified = S.verifyTags({ definitions, areas, sheets, hits });
const dropped = Object.fromEntries(verified.dropped.map(d => [d.reason, d.count]));
assert.ok(dropped["On the legend or schedule that defines it"] >= 10, "the partition types' own tags and captions, the schedules' cells");
assert.equal(dropped["In a legend or schedule printed on the sheet"], 1, "the wall type legend on the floor plan");
assert.equal(dropped["Printed twice in the same spot (counted once)"], 1);
assert.equal(dropped["A room number, printed with the room's name"], 3, "OFFICE 101, the boxed STORAGE 102, and LOBBY's 104 boxed on its own");
assert.ok(!verified.found.some(h => h.sheet === "A-001" || h.sheet === "A-601"), "nothing on the legend and schedule sheets");
const result = { version: S.TAG_SEARCH_VERSION, at: "2026-11-30T12:00:00.000Z", key: "set", total: sheets.length, searched: sheets.length, scanned: 0, failed: [], sheets: sheets.map(s => ({ ...s, view: S.sheetView(s) })), definitions, found: verified.found, dropped: verified.dropped };
let state = S.withResult(S.EMPTY_TAG_SEARCH, result);
let rows = S.tagRows(state);
const row = key => rows.find(r => r.key === key);
const onSheets = key => row(key).sheets.map(s => `${s.sheet}:${s.found}/${s.hits.length}${s.counted ? "" : " (not counted)"}`);

// Walls: the sheets each type is used on.
assert.deepEqual(onSheets("A1"), ["A-101:3/5", "A-102:2/2", "A-103:1/1", "A-501:1/1"], "A1's three tags on the first floor, its note and the code by a wall listed but not counted; never A10 or SA1");
assert.equal(row("A1").found, 4, "a wall type's count is the sheets it is used on");
assert.equal(row("A1").basis, "sheets");
assert.deepEqual(onSheets("A10"), ["A-101:1/1"]);
assert.deepEqual(onSheets("B2"), ["A-101:1/1", "A-102:1/1"], "the legend's B2 isn't a use");
const a1hits = row("A1").sheets[0].hits;
assert.ok(a1hits.filter(h => h.symbol === "hexagon").every(h => h.confidence >= 0.85), "a distinctive code alone in its family's symbol, at its size: high confidence");
assert.ok(a1hits.some(h => h.notes.includes("In a note, not a tag") && h.confidence < S.LIKELY), "the note is listed, not counted");
assert.ok(a1hits.some(h => h.notes.includes("Not inside a tag symbol") && h.confidence < S.LIKELY), "the code by a wall, with linework near but no symbol, isn't counted");
assert.ok(row("A1").sheets.find(s => s.sheet === "A-103").hits[0].notes.includes("No linework here to check its symbol"), "a sheet of words only: counted, and it says why it couldn't be checked");

// Doors: counted on floor plans only.
assert.deepEqual(onSheets("101"), ["A-101:1/1", "A-401:1/1 (not counted)"], "the door tag, not the room number; the enlarged plan repeats it");
assert.equal(row("101").found, 1);
assert.deepEqual(onSheets("102"), ["A-101:1/1"]);
assert.deepEqual(onSheets("103A"), ["A-101:1/1"]);
assert.deepEqual(onSheets("104"), [], "a scheduled door no plan tags");
assert.deepEqual(onSheets("D1"), ["M-101:1/1 (not counted)"], "a damper on the mechanical plan isn't a door");
assert.ok(row("D1").sheets[0].hits[0].notes.includes("On a mechanical sheet"));
assert.deepEqual(S.familyTotals(rows, "door"), { codes: 6, onSheets: 4, found: 3, confirmed: 0, open: 5 }, "three doors, by their marks");

// Windows: on floor plans, or on elevations when no plan tags them.
assert.deepEqual(onSheets("W1"), ["A-101:2/3", "A-102:1/1", "A-103:1/1", "A-201:3/3 (not counted)"], "four on the plans; the big W1 is listed, not counted; the elevations show the same windows");
assert.equal(row("W1").found, 4); assert.equal(row("W1").basis, "plans");
const bigW1 = row("W1").sheets[0].hits.find(h => h.pt > 20);
assert.ok(bigW1 && bigW1.notes.includes("Printed larger than the other window tags") && bigW1.confidence < S.LIKELY);
assert.deepEqual(onSheets("W2"), ["A-101:1/2"]);
const inCircle = row("W2").sheets[0].hits.find(h => h.symbol === "circle");
assert.ok(inCircle.notes.includes("Drawn in a circle like the door tags") && inCircle.confidence < S.LIKELY, "a window code in a door's symbol is doubted");
assert.deepEqual([row("W3").basis, row("W3").found, row("SF1").basis, row("SF1").found, row("SF1").code], ["elevations", 2, "elevations", 1, "SF-1"], "tagged on the elevations only: counted there");
assert.deepEqual(S.familyTotals(rows, "window"), { codes: 5, onSheets: 5, found: 9, confirmed: 0, open: 14 }, "9 counted; 14 hits listed to check, elevations included");

// One code in two legends: its symbol says which; without one, it stays in doubt.
const both = family => rows.find(r => r.key === "P1" && r.family === family);
assert.deepEqual(both("wall").sheets.map(s => `${s.sheet}:${s.found}/${s.hits.length}`), ["A-101:1/1", "A-103:0/1"], "the hexagon is the wall type; the bare P1 is listed in doubt");
assert.deepEqual(both("window").sheets.map(s => `${s.sheet}:${s.found}/${s.hits.length}`), ["A-101:1/1"], "the diamond is the window");
assert.ok(both("wall").sheets[0].hits[0].notes.includes("Also a window code: its symbol says wall type"));
assert.ok(both("window").sheets[0].hits[0].notes.includes("Also a wall type code: its symbol says window"));
assert.ok(both("wall").sheets[1].hits[0].notes.includes("Also a window code") && both("wall").sheets[1].hits[0].confidence < S.LIKELY);

// ── The review ──
const ids = (key, sheetNo, likely = true) => row(key).sheets.find(s => s.sheet === sheetNo).hits.filter(h => !likely || h.confidence >= S.LIKELY).map(h => h.id);
state = S.reviewTags(state, ids("W1", "A-101"), "confirmed", "Marcel Khoury", "2026-11-30T13:00:00.000Z");
rows = S.tagRows(state);
assert.deepEqual([row("W1").confirmed, row("W1").found, row("W1").open], [2, 4, 6], "two confirmed on A-101, the rest still counted until someone looks; 6 of its 8 hits left to check");
state = S.reviewTags(state, [ids("W1", "A-102")[0]], "rejected", "Marcel Khoury");
rows = S.tagRows(state);
assert.deepEqual([row("W1").confirmed, row("W1").found], [2, 3], "a rejected hit no longer counts");
state = S.reviewTags(state, [bigW1.id], "confirmed", "Marcel Khoury");
rows = S.tagRows(state);
assert.deepEqual([row("W1").confirmed, row("W1").found], [3, 4], "a person's confirmation counts whatever the confidence");
state = S.reviewTags(state, [bigW1.id], null, "Marcel Khoury");
rows = S.tagRows(state);
assert.deepEqual([row("W1").confirmed, row("W1").found], [2, 3], "put back to be checked");
state = S.reviewTags(state, [...ids("101", "A-101"), ...ids("102", "A-101"), ...ids("103A", "A-101")], "confirmed", "Marcel Khoury");
rows = S.tagRows(state);
assert.equal(S.familyTotals(rows, "door").confirmed, 3);

// The counts a takeoff line can take: confirmed tags only.
const offered = text => S.tagQuantities(text, rows, "2026-11-30T13:00:00.000Z");
assert.deepEqual(offered("Furnish and install aluminum windows type W1").map(q => [q.key, q.value, q.unit]), [["W1", 2, "EA"]], "the window type the line names");
assert.match(offered("Furnish and install aluminum windows type W1")[0].basis, /^Tags on sheets: window type W1, 2 confirmed on A-101 \(Nov 30\)\.$/);
assert.deepEqual(offered("Furnish hollow metal doors and frames, complete").map(q => [q.key, q.value]), [["door", 3]], "a line about doors: the confirmed door marks");
assert.match(offered("Furnish hollow metal doors and frames, complete")[0].basis, /3 doors \(3 door marks\)/);
assert.deepEqual(offered("Install door 102 hardware").map(q => [q.key, q.value]), [["102", 1]]);
assert.deepEqual(offered("Patch gypsum board at A1 partitions"), [], "wall types have no count");
assert.deepEqual(offered("Provide window W3"), [], "nothing confirmed for W3 yet");

// A new search keeps the review of every hit found again.
const again = S.withResult(state, { ...result, found: result.found.filter(h => h.key !== "102") });
assert.equal(Object.keys(again.reviews).length, Object.keys(state.reviews).length - 1, "the review of a hit no longer found goes; the rest stay");
assert.deepEqual([S.familyForTrade("08 11 13", "Hollow metal doors & frames"), S.familyForTrade("08 41 13", "Aluminum storefronts"), S.familyForTrade("09 29 00", "Drywall"), S.familyForTrade("03 30 00", "Concrete")], ["door", "window", "wall", null]);

// ── Symbol shapes, one by one ──
{
  const shapes = await PDFDocument.create(), f = await shapes.embedFont(StandardFonts.Helvetica), p = shapes.addPage([1296, 864]);
  const label = (t, cx, cy, size = 6) => p.drawText(t, { x: cx - f.widthOfTextAtSize(t, size) / 2, y: cy - size * 0.35, size, font: f });
  label("C1", 100, 700); p.drawEllipse({ x: 100, y: 700, xScale: 12, yScale: 7, ...outline });
  label("C2", 200, 700); p.drawSvgPath("M -10 -6 L 10 -6 A 3 3 0 0 1 13 -3 L 13 3 A 3 3 0 0 1 10 6 L -10 6 A 3 3 0 0 1 -13 3 L -13 -3 A 3 3 0 0 1 -10 -6 Z", { x: 200, y: 700, ...outline });
  label("C3", 300, 700); p.drawSvgPath(`M ${Array.from({ length: 24 }, (_, i) => `${(9 * Math.cos(i * Math.PI / 12)).toFixed(2)} ${(9 * Math.sin(i * Math.PI / 12)).toFixed(2)}`).join(" L ")} Z`, { x: 300, y: 700, ...outline });
  label("5", 400, 703); p.drawCircle({ x: 400, y: 700, size: 9, ...outline }); line(p, 391, 700, 409, 700); label("A501", 400, 695, 4);
  label("C5", 500, 700); line(p, 488, 694, 512, 694); line(p, 512, 694, 512, 706); line(p, 512, 706, 488, 706); line(p, 488, 706, 488, 694); line(p, 512, 700, 560, 640);
  label("C6", 600, 700); p.drawRectangle({ x: 590, y: 694, width: 20, height: 12, color: rgb(1, 1, 1) });
  label("C7", 700, 700); p.drawSvgPath("M 0 -9 L 10 7 L -10 7 Z", { x: 700, y: 700, ...outline });
  label("C8", 800, 700); p.drawSvgPath(`M ${Array.from({ length: 8 }, (_, i) => `${(10 * Math.cos((i + 0.5) * Math.PI / 4)).toFixed(2)} ${(10 * Math.sin((i + 0.5) * Math.PI / 4)).toFixed(2)}`).join(" L ")} Z`, { x: 800, y: 700, ...outline });
  const sp = await (await pdfjs.getDocument({ data: new Uint8Array(await shapes.save()), verbosity: 0 }).promise).getPage(1), vp = sp.getViewport({ scale: 1 });
  const words = S.tagTextBoxes((await sp.getTextContent()).items, vp);
  const kinds = Y.symbolsAround(await sp.getOperatorList(), pdfjs.OPS, vp.transform, words.map(b => ({ box: [b.x * vp.width, b.y * vp.height, b.w * vp.width, b.h * vp.height], size: b.h * vp.height })));
  assert.deepEqual(Object.fromEntries(words.map((b, i) => [b.str, kinds[i].kind])), { C1: "oval", C2: "rounded box", C3: "circle", 5: "split circle", A501: "split circle", C5: "box", C6: null, C7: "triangle", C8: "octagon" },
    "an oval, a rounded box, a circle drawn as short lines, a split callout, a box of four separate lines with a leader, a white text mask (no symbol), a triangle, an octagon");
  assert.deepEqual(kinds.map(k => k.vectors), [true, true, true, true, true, true, false, true, true], "the mask alone is no linework");
}
{
  // A stray stroke off a tag's corner (a leader's start), crossing the edge of the reader's grid: still a loose end, not outline.
  const cx = 2082.79, cy = 955.71, r = 9, stroke = d => [pdfjs.OPS.stroke, [new Float32Array(d)], null];
  const hex = [0, cx - r, cy, 1, cx - r / 2, cy - r * 0.8, 1, cx + r / 2, cy - r * 0.8, 1, cx + r, cy, 1, cx + r / 2, cy + r * 0.8, 1, cx - r / 2, cy + r * 0.8, 4];
  const ops = { fnArray: [pdfjs.OPS.constructPath, pdfjs.OPS.constructPath], argsArray: [stroke([0, 2078.53, 948.22, 1, 2083.9, 942.51]), stroke(hex)] };
  assert.equal(Y.symbolsAround(ops, pdfjs.OPS, [1, 0, 0, 1, 0, 0], [{ box: [cx - 5, cy - 3.5, 10, 7], size: 7 }])[0].kind, "hexagon");
}

console.log(`Tag search checked on a ${sheets.length}-sheet drawing set drawn as a PDF: codes from the partition types, the door schedule (marks and door types, not frame types) and the window schedule; whole codes only (A1 never in A10, SA1, A1-2 or A1.5); nothing on the legends and schedules; a tag printed twice counted once; room tags left out; the symbol around each tag (hexagon, circle, diamond, through a block's matrix and on a turned sheet); families by legend and symbol; doors and windows counted on plans (windows on elevations when no plan tags them); confirm and reject; confirmed counts offered as takeoff quantities.`);

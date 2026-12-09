// Every area a scope item covers on a sheet (lib/sheet-areas; Marcel, 4 Dec review, item 3: "clicking ACP-1 should highlight
// every ACP-1 ceiling on the reflected ceiling plan"). A small reflected ceiling plan is drawn as a real PDF (pdf-lib) and read
// back as the app reads a sheet (pdf.js: its linework and its words): four rooms, two of them ACP-1 ceilings drawn with a
// 2 x 2 grid (one tag boxed in its symbol), a GWB-1 ceiling, an ACP-1 room open on one side, and the finish legend. Then the
// geometry on its own: the pattern, a slanted room, a dense sheet's time.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const A = await import("../lib/sheet-areas.ts");
const S = await import("../lib/tag-search.ts");
const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");

// ── The item's tags: named by its words, or by the legend row that says what it says ──
const legend = A.legendRows("FINISH LEGEND\nACP-1 ACOUSTICAL PANEL CEILING, 2X2 LAY-IN\nGWB-1 GYPSUM BOARD CEILING, PAINTED\nFF-1 FLUID-APPLIED FLOORING, EPOXY\nACP-2\nWOOD LINEAR CEILING");
assert.deepEqual(legend.map(r => r.tag), ["ACP-1", "GWB-1", "FF-1", "ACP-2"], "a row on one line, and a tag alone with its words on the next");
assert.deepEqual(A.itemTags(["Provide ACP-01 ceilings in the offices."], legend), ["ACP-1"], "a tag the line names, however it is padded");
assert.deepEqual(A.itemTags(["Provide fluid-applied flooring at the kitchen."], legend), ["FF-1"], "no tag in the line: the legend row saying the same words");
assert.deepEqual(A.itemTags(["Provide acoustical panel ceilings."], legend), ["ACP-1"]);
assert.deepEqual(A.itemTags(["Provide ceilings."], legend), [], "one shared word that short ties nothing");
assert.deepEqual(A.itemTags(["Provide AWP-1/2 wall panels."], []).sort(), ["AWP-1", "AWP-2"], "a slash list");

// ── A reflected ceiling plan, drawn ──
const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
const W = 1296, H = 864, TAG = 7, black = rgb(0, 0, 0);
const page = doc.addPage([W, H]);
const width = t => font.widthOfTextAtSize(t, TAG);
// pdf-lib draws from the bottom-left; the plan is laid out below from the top-left, as the sheet is seen.
const line = (x1, y1, x2, y2, thickness = 1.4) => page.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness, color: black });
const label = (t, cx, cy) => page.drawText(t, { x: cx - width(t) / 2, y: H - cy - TAG * 0.35, size: TAG, font });
const left = (t, x, cy) => page.drawText(t, { x, y: H - cy - TAG * 0.35, size: TAG, font });
/** A room: its four walls, each a pair of faces 4 pt apart; `open` leaves the right-hand wall out. */
const room = (x0, y0, x1, y1, open = false) => {
  for (const d of [0, 4]) {
    line(x0 - d, y0 - d, x1 + d, y0 - d); line(x0 - d, y1 + d, x1 + d, y1 + d); line(x0 - d, y0 - d, x0 - d, y1 + d);
    if (!open) line(x1 + d, y0 - d, x1 + d, y1 + d);
  }
};
/** A 2 x 2 ceiling grid: light lines 18 pt apart (2 ft at 1/8" = 1'-0"). */
const grid = (x0, y0, x1, y1) => {
  for (let x = x0 + 18; x < x1; x += 18) line(x, y0, x, y1, 0.25);
  for (let y = y0 + 18; y < y1; y += 18) line(x0, y, x1, y, 0.25);
};
room(100, 100, 400, 360); grid(100, 100, 400, 360); // Room 1: ACP-1, the tag boxed in its symbol
page.drawRectangle({ x: 250 - 16, y: H - 236 - 6, width: 32, height: 12, borderColor: black, borderWidth: 0.5 });
label("ACP-1", 250, 236);
room(460, 100, 700, 360); grid(460, 100, 700, 360); label("ACP-1", 586, 228); // Room 2: ACP-1, the tag on the grid
room(760, 100, 1000, 360); label("GWB-1", 880, 230); // Room 3: another ceiling
room(100, 440, 400, 640, true); label("ACP-1", 250, 540); // Room 4: open on one side, so no area closes around its tag
left("ACP-10", 600, 520); // another tag, never read as ACP-1
left("FINISH LEGEND", 900, 470);
left("ACP-1", 900, 490); left("ACOUSTICAL PANEL CEILING, 2X2 LAY-IN", 930, 490); // the legend's row defines ACP-1, it doesn't use it
left("GWB-1", 900, 505); left("GYPSUM BOARD CEILING, PAINTED", 930, 505);
page.drawRectangle({ x: 20, y: 20, width: W - 40, height: H - 40, borderColor: black, borderWidth: 2 }); // the sheet's border

// ── Read back as the app reads a sheet ──
const pdf = await pdfjs.getDocument({ data: new Uint8Array(await doc.save()), verbosity: 0 }).promise;
const p = await pdf.getPage(1), vp = p.getViewport({ scale: 1 }), size = { width: vp.width, height: vp.height };
const boxes = S.tagTextBoxes((await p.getTextContent()).items, vp);
const edges = A.sheetEdges(await p.getOperatorList(), pdfjs.OPS, vp.transform);
assert.ok(edges.length > 80, "the walls, the grids and the border are read as edges");
const flags = A.patternEdges(edges);
const flagged = edges.filter((_, i) => flags[i]);
assert.ok(flagged.length >= 40 && flagged.every(e => e.width < 0.5), "the ceiling grids are a pattern; no wall face is");

const places = A.tagPlaces(boxes, ["ACP-1"], size, "A-121");
assert.equal(places.length, 3, "ACP-1 where it is used: rooms 1, 2 and 4; not ACP-10, not the legend's row");
const sheetGrid = A.boundaryGrid(edges, size, flags);
const found = A.itemAreas(sheetGrid, boxes, ["ACP-1"], size, "A-121");
assert.deepEqual(found.tags, ["ACP-1"]);
assert.equal(found.areas.length, 2, "rooms 1 and 2, each one area");
assert.equal(found.marks.length, 1, "room 4 is open: its tag is marked where it is printed, as before");
const box = loop => { const xs = loop.map(q => q.x * W), ys = loop.map(q => q.y * H); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const near = (got, want, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= 4, `${what}: ${got.map(Math.round)} is the room ${want}`));
const outer = area => area.loops.reduce((a, b) => box(b)[2] - box(b)[0] > box(a)[2] - box(a)[0] ? b : a);
const [first, second] = [...found.areas].sort((a, b) => box(outer(a))[0] - box(outer(b))[0]);
near(box(outer(first)), [100, 100, 400, 360], "room 1, out of its tag's box and across its ceiling grid");
near(box(outer(second)), [460, 100, 700, 360], "room 2, across its ceiling grid");
assert.ok(found.areas.every(a => a.share > 0.05 && a.share < 0.1));
assert.ok(Math.abs(found.marks[0].at[0] * W - (250 - width("ACP-1") / 2)) < 2, "the mark is on room 4's tag");
const gwb = A.itemAreas(sheetGrid, boxes, ["GWB-1"], size, "A-121");
assert.equal(gwb.areas.length, 1, "GWB-1's ceiling is room 3 alone");
near(box(outer(gwb.areas[0])), [760, 100, 1000, 360], "room 3");
assert.deepEqual(A.itemAreas(null, boxes, ["ACP-1"], size).marks.length, 3, "a sheet without linework: the tags are marked");
assert.deepEqual(A.itemAreas(sheetGrid, boxes, ["ACP-7"], size), { looked: ["ACP-7"], tags: [], areas: [], marks: [] }, "a tag the sheet doesn't print");

// Without the pattern left out, the grid cuts each ceiling into tiles, each too small to be an area: only the tags are marked.
const tiled = A.itemAreas(A.boundaryGrid(edges, size, new Uint8Array(edges.length)), boxes, ["ACP-1"], size, "A-121");
assert.deepEqual([tiled.areas.length, tiled.marks.length], [0, 3]);

// ── The geometry on its own ──
const e = (a, b, width = 1) => ({ a, b, width });
const sq = (x0, y0, x1, y1, width = 1) => [e([x0, y0], [x1, y0], width), e([x1, y0], [x1, y1], width), e([x1, y1], [x0, y1], width), e([x0, y1], [x0, y0], width)];
// A slanted room: a diamond; its outline keeps the slant, a handful of corners rather than a staircase.
const diamondEdges = [e([500, 100], [700, 300]), e([700, 300], [500, 500]), e([500, 500], [300, 300]), e([300, 300], [500, 100]), ...sq(10, 10, 990, 990)];
const g = A.boundaryGrid(diamondEdges, { width: 1000, height: 1000 });
const d = A.areaAround(g, [490, 295, 20, 10]);
assert.ok(d && d.loops.length === 1 && d.loops[0].length <= 12, `the diamond's outline is its slant: ${d?.loops[0].length} corners`);
assert.ok(Math.abs(d.share - 0.08) < 0.01, "a diamond 400 across is 8% of the sheet");
// A wall pair and a row of rooms aren't patterns; evenly spaced light lines are.
assert.equal(A.patternEdges([e([0, 0], [100, 0], 1.4), e([0, 4], [100, 4], 1.4)]).reduce((n, f) => n + f, 0), 0, "a wall's two faces");
const row = [0, 4, 60, 64, 120, 124, 180, 184].map(y => e([0, y], [400, y], 1.4));
assert.equal(A.patternEdges(row).reduce((n, f) => n + f, 0), 0, "a row of rooms: wall, room, wall, room");
const hatch = [0, 1, 2, 3, 4, 5].map(k => e([0, k * 10], [200, k * 10], 0.2));
assert.equal(A.patternEdges([...hatch, e([0, 60], [200, 60], 1.4)]).reduce((n, f) => n + f, 0), 6, "a hatch's lines, not the heavier wall face lined up with them");
// The tag's room is left by a door: the fill runs into the rest of the sheet and finds no area.
const leaky = A.boundaryGrid([...sq(10, 10, 990, 990), e([300, 300], [600, 300]), e([600, 300], [600, 600]), e([600, 600], [300, 600]), e([300, 600], [300, 500])], { width: 1000, height: 1000 });
assert.equal(A.areaAround(leaky, [440, 445, 20, 10]), null);

// A dense sheet: 120,000 edges, a few rooms among them, worked out quickly when an item is clicked.
const dense = [];
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < 120_000; i++) { const x = 40 + rand() * 2900, y = 40 + rand() * 2000; dense.push(e([x, y], [x + rand() * 6, y + rand() * 6], 0.3)); }
dense.push(...sq(10, 10, 3014, 2150, 2), ...sq(1200, 900, 1500, 1100, 1.4));
const started = performance.now();
const denseGrid = A.boundaryGrid(dense, { width: 3024, height: 2160 });
const one = A.areaAround(denseGrid, [1340, 995, 20, 7]);
const ms = performance.now() - started;
assert.ok(one === null || one.share < 0.02, "the room's fill stays in the room");
assert.ok(ms < 4000, `the grid and a fill on a dense sheet took ${Math.round(ms)} ms`);

// ── A bid form searched by a tag (Marcel, 9 Dec: "I searched for WDC. It doesn't show anything") ──
// Whittier's finish schedule (A-506) as its stored text reads; the lines are Whittier's own.
const schedule = A.legendRows([
  "INTERIOR FINISH SCHEDULES",
  "ACP-1 ACOUSTIC CEILING PANEL THROUGHOUT ARMSTRONG OPTIMA 2X2 WHITE",
  "P-6 PAINT (CEILING) AT EXPOSED NON-WOOD CEILINGS SHERWIN WILLIAMS - TBD, FLAT FINISH",
  "WDC-1 ACOUSTIC WOOD CEILING DINING TURF SLATE 2 GRILLE ACOUSTIC CEILING & LIGHT FIXTURE STANDARD WOOD FINISH SELECTION",
  "WDF-1 ENGINEERED WOOD FLOORING LIBRARY NYDREE VANILLA - ASH",
].join("\n"));
assert.deepEqual(A.tagQuery("WDC"), { letters: "WDC", number: "", suffix: "" });
assert.deepEqual(A.tagQuery(" wdc-01 "), { letters: "WDC", number: "01", suffix: "" });
assert.equal(A.tagQuery("wood slat"), null, "words are searched as words");
assert.equal(A.tagQuery("W"), null, "one letter is no tag");
assert.deepEqual(A.tagQuery("p-6"), { letters: "P", number: "6", suffix: "" }, "but one letter with its number is");
assert.deepEqual(A.rowsForTag(schedule, "WDC").map(r => r.tag), ["WDC-1"]);
assert.deepEqual(A.rowsForTag(schedule, "wdc-1").map(r => r.tag), ["WDC-1"]);
assert.deepEqual(A.rowsForTag(schedule, "WDC-2"), []);
assert.deepEqual(A.rowsForTag([...schedule, ...schedule], "WD").length, 0, "the letters are the tag's whole letters");
assert.deepEqual(A.rowsForTag([...schedule, ...schedule], "WDF").map(r => r.tag), ["WDF-1"], "a row printed twice is listed once");
const wdc = A.rowsForTag(schedule, "WDC")[0], families = new Set(schedule.map(r => /^[A-Z]+/.exec(r.tag)[0]));
const describes = title => A.saysTagRow(title, wdc, families);
for (const level of ["01", "02", "03"]) assert.ok(describes(`Furnish and install wood slat ceiling system at Level ${level} Area B.`), "Carpentry's wood slat ceiling lines describe WDC-1");
assert.ok(describes("Provide WDC-01 ceilings at the dining room."), "a line naming the tag");
assert.ok(!describes("Furnish and install ACP-1 acoustic ceiling panel suspension and layout throughout the building."), "a line naming another tag is that tag's");
assert.ok(!describes("Provide wood in-wall blocking and rough hardware for ceiling-mounted items."), "two of its words far apart are not its work");
assert.ok(!describes("Coordinate with the ceiling plan keynotes for the gypsum ceiling and acoustic tile limits."));
assert.ok(!describes("Furnish and install solid wood fire blocking in furred spaces and concealed cavities."));
assert.ok(A.saysTagRow("Paint exposed non-wood ceilings with P-6 ceiling paint (Sherwin Williams).", A.rowsForTag(schedule, "P-6")[0], families));

console.log(`sheet areas: tags from the item and the legend, ${found.areas.length} ACP-1 ceilings found across their grid, ${found.marks.length} open room marked at its tag; dense sheet in ${Math.round(ms)} ms.`);

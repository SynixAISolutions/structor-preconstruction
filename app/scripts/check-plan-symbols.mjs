// Symbols from the legends, found on the floor plans for the 3D model (lib/plan-symbols; Danial, 27 Nov: "make our AI
// understand what each symbol means", "show these symbols on the 3D model too"). A made-up legend sheet and plan sheet, drawn
// the way a CAD set prints them (text boxes 0-1 of the page, lines and curves in points): which legend rows become symbol
// types, what each is and who installs it, and where their copies are on the plan, in feet. No AI is called.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const P = await import("../lib/plan-symbols.ts");
const { assembleFloorPlans } = await import("../lib/schematic-plan-areas.ts");
const { reviewSchematicPlacement, detachedTraceCount } = await import("../lib/schematic-plan-review.ts");
const { STANDARD_TRADES } = await import("../lib/procurement.ts");

// ── Drawing helpers: a 42 x 30 in sheet, in points ──
const W = 3024, H = 2160;
const page = { width: W, height: H }, sheet = { widthPt: W, heightPt: H };
const seg = (a, b, width = 0.5) => ({ a, b, width, color: "#000000" });
const text = (str, cx, cy, h = 6) => { const w = 0.6 * h * str.length; return { str, x: (cx - w / 2) / W, y: (cy - h / 2) / H, w: w / W, h: h / H }; };
/** Text starting at x, as a legend prints its names. */
const left = (str, x, cy, h = 6) => ({ ...text(str, x, cy, h), x: x / W });
const poly = pts => pts.map((p, i) => seg(p, pts[(i + 1) % pts.length]));
const rect = (cx, cy, w, h) => poly([[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]]);
const K = 0.5523;
/** A circle as four cubic curves, as Revit exports one. */
const circle = (cx, cy, r) => [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]].map(([ax, ay, bx, by]) => ({
  from: [cx + ax * r, cy + ay * r], c1: [cx + (ax + bx * K) * r, cy + (ay + by * K) * r], c2: [cx + (bx + ax * K) * r, cy + (by + ay * K) * r], to: [cx + bx * r, cy + by * r], width: 0.5,
}));
const hexagon = (cx, cy, s) => poly(Array.from({ length: 6 }, (_, i) => [cx + s * Math.cos(i * Math.PI / 3), cy + s * Math.sin(i * Math.PI / 3)]));
/** Turn points a quarter turn `k` times about c (y down, as the sheet). */
const turn = (k, c) => ([x, y]) => { let dx = x - c[0], dy = y - c[1]; for (let i = 0; i < k; i++) [dx, dy] = [-dy, dx]; return [c[0] + dx, c[1] + dy]; };
const turnSeg = (s, k, c) => ({ ...s, a: turn(k, c)(s.a), b: turn(k, c)(s.b) });

// The symbols, as both sheets draw them.
const accessPanel = (cx, cy, size = 12) => [...rect(cx, cy, size, size), seg([cx - size / 2, cy - size / 2], [cx + size / 2, cy + size / 2]), seg([cx + size / 2, cy - size / 2], [cx - size / 2, cy + size / 2])];
/** A card reader: a bare triangle, point up (k quarter turns from that). */
const cardReader = (cx, cy, k = 0) => poly([[cx - 6, cy + 5], [cx + 6, cy + 5], [cx, cy - 5]]).map(s => turnSeg(s, k, [cx, cy]));
/** An exit sign: a circle with a bar across and a chevron at its right, as curves and lines. */
const exitSign = (cx, cy, k = 0) => ({
  curves: circle(cx, cy, 7),
  segments: [seg([cx - 7, cy], [cx + 7, cy]), seg([cx + 1, cy - 3], [cx + 4, cy]), seg([cx + 1, cy + 3], [cx + 4, cy])].map(s => turnSeg(s, k, [cx, cy])),
});

// ── The legend sheet (G-001) ──
const legendText = [
  text("SYMBOL LEGEND", 240, 200, 9),
  left("FIRE EXTINGUISHER CABINET,", 260, 231), left("SEMI-RECESSED", 260, 238), text("FEC", 215, 234.5, 5),
  left("ACCESS PANEL", 260, 265), left("CARD READER", 600, 265), // a second column
  left("FLOOR DRAIN", 260, 295), text("FD", 215, 295, 5), left("THERMOSTAT", 600, 295), text("T", 575, 295, 5),
  left("EXIT SIGN", 260, 325),
  left("SMOKE DETECTOR", 260, 355), text("SD", 215, 355, 5),
  left("DOOR TAG", 260, 385), text("101", 215, 385, 5),
  left("COLUMN GRID", 260, 415), text("A", 215, 415, 5),
  left("AFF ABOVE FINISHED FLOOR", 260, 445),
  text("GENERAL NOTES", 760, 200, 9), left("1. ALL WORK SHALL COMPLY WITH THE CODE.", 700, 220), left("BUILDING CODE: IBC 2021", 700, 245),
  text("KEYNOTE LEGEND", 1240, 200, 9), left("FIRE EXTINGUISHER CABINET", 1260, 231), text("1", 1215, 231, 5), // a keynote's tag, not a symbol
  text("SYMBOLS AND ABBREVIATIONS", 2850, 2050, 12), left("DRAWN BY", 2800, 2080), // the title block
];
const exitLegend = exitSign(215, 325);
const legendDrawing = {
  segments: [
    ...rect(215, 234.5, 24, 12), ...accessPanel(215, 265), ...cardReader(575, 265), ...exitLegend.segments, ...hexagon(215, 385, 7),
    seg([674, 241], [682, 249]), seg([682, 241], [674, 249]), // a mark by the code note
    ...hexagon(1215, 231, 7),
    // The legend's table: rules between rows and down the symbol column, longer than any symbol.
    ...[210, 250, 280, 310, 340, 370, 400, 430, 460].map(y => seg([190, y], [520, y], 0.3)), seg([245, 210], [245, 460], 0.3),
    ...rect(2820, 2080, 30, 20), seg([2805, 2070], [2835, 2090]), // a logo in the title block, beside a field
  ],
  curves: [...circle(215, 295, 6), ...circle(575, 295, 5), ...exitLegend.curves, ...circle(215, 355, 6), ...circle(215, 415, 6)],
  fills: [],
};
const legendSource = { documentId: "set", sheet: "G-001", page: 3 };
const legend = P.legendSymbols(legendText, legendDrawing, page, legendSource);
assert.deepEqual(legend.map(s => [s.name, s.letters, s.shape]), [
  ["FIRE EXTINGUISHER CABINET, SEMI-RECESSED", "FEC", "rectangle"],
  ["ACCESS PANEL", "", "square"],
  ["CARD READER", "", "triangle"],
  ["FLOOR DRAIN", "FD", "circle"],
  ["THERMOSTAT", "T", "circle"],
  ["EXIT SIGN", "", "circle"],
  ["SMOKE DETECTOR", "SD", "circle"],
], "Each drawn row is a type, its name across both lines; not a tag, a grid bubble, an abbreviation, the title block, a mark by a note or a keynote");
assert.deepEqual(legend.map(s => [s.trade, s.furnishedBy ?? ""]), [["drywall", "specialties"], ["drywall", ""], ["security", ""], ["plumbing", ""], ["mechanical", ""], ["electrical", ""], ["security", ""]],
  "Marcel's bid forms: Drywall installs the cabinets Specialties furnishes");
assert.ok(legend.every(s => !s.trade || STANDARD_TRADES.some(t => t.id === s.trade)), "Trades are the standard trades");
assert.deepEqual(legend.map(s => s.plain), [false, false, true, false, false, false, false], "Only the card reader is a bare outline");
const named = name => legend.find(s => s.name.startsWith(name));
assert.deepEqual(legend[0].source, { ...legendSource, quote: "FIRE EXTINGUISHER CABINET, SEMI-RECESSED" });
assert.equal(legend[1].key, "ACCESSPANEL");
assert.equal(legend[0].key, "FIREEXTINGUISHERCABINETSEMIRECESSED:FEC");
assert.deepEqual(legend[1].box, [209, 259, 221, 271], "The drawing's box on the sheet, in points: its paper size");
assert.equal(P.symbolLooks(named("SMOKE")), "a circle with SD inside");
assert.equal(P.symbolLooks(named("ACCESS")), "a square");
assert.equal(P.symbolInstaller(legend[0]), "Installed by Drywall · furnished by Specialties");
assert.equal(P.symbolInstaller({ trade: "" }), "Trade not known");
assert.equal(P.symbolLabel(named("FLOOR")), "FLOOR DRAIN · Installed by Plumbing");
assert.deepEqual(legend.map(s => P.symbolMount(s)), ["wall", "wall", "wall", "floor", "wall", "high", "high"]);
assert.deepEqual(P.legendSymbols(legendText.filter(t => t.str !== "SYMBOL LEGEND"), legendDrawing, page, legendSource), [], "No legend heading, no types");
// A row the table can't name is left out (Whittier, 30 Nov: title-block logos, abbreviations, landscape notes and pipe
// fittings became "symbols" whose copies crowded the plans): the same drawings named so give no type.
const unnamed = legendText.map(t => t.str === "ACCESS PANEL" ? { ...t, str: "PIPE ELBOW" } : t.str === "CARD READER" ? { ...t, str: "PLANTING" } : t);
assert.deepEqual(P.legendSymbols(unnamed, legendDrawing, page, legendSource).map(s => s.name), legend.map(s => s.name).filter(n => n !== "ACCESS PANEL" && n !== "CARD READER"));

// The model keeps what each symbol is, not the drawing it was found by (the model is saved for everyone).
const stored = P.storedSymbolTypes(legend);
assert.deepEqual(Object.keys(stored[0]).sort(), ["furnishedBy", "key", "letters", "name", "shape", "source", "trade", "what"]);
assert.ok(!JSON.stringify(stored).includes("strokes") && JSON.stringify(stored).length < 300 * stored.length, "A few hundred characters a type");

// A legend whose title is printed under it, as a Revit legend view's is.
const revitText = [text("SYMBOL LEGEND", 240, 320, 9), ...legendText.slice(1, 10)];
const revit = P.legendSymbols(revitText, legendDrawing, page, legendSource);
assert.deepEqual(revit.map(s => s.name), ["FIRE EXTINGUISHER CABINET, SEMI-RECESSED", "ACCESS PANEL", "CARD READER", "FLOOR DRAIN", "THERMOSTAT"], "Rows over a title printed below");
assert.equal(P.legendSymbols([text("SEE LEGEND ON G-001", 240, 200, 9), ...legendText.slice(1)], legendDrawing, page, legendSource).length, 0, "A note pointing at a legend isn't one");

// ── The plan sheet (A-101), 1/8" = 1'-0": 9 points to the foot ──
const frame = { widthFeet: 336, heightFeet: 240 };
const outline = [[450 / W, 450 / H], [1350 / W, 450 / H], [1350 / W, 1080 / H], [450 / W, 1080 / H]];
const walls = [...rect(900, 765, 900, 630), ...rect(900, 765, 895.5, 625.5)].map(s => ({ ...s, width: 1.2 }));
const exitPlan = exitSign(1200, 500, 2);
const fecTurned = rect(600, 470, 12, 24);
const planDrawing = {
  segments: [
    ...walls,
    ...fecTurned, ...rect(900, 466, 24, 12), // two cabinets, one turned a quarter
    ...accessPanel(700, 700), ...accessPanel(1000, 900), ...accessPanel(1150, 1000, 14.4), // the last a fifth bigger
    ...exitPlan.segments,
    ...accessPanel(750, 950, 24), // twice the size: a shaft, not an access panel
    ...cardReader(1300, 1000, 2), ...cardReader(560, 1000).map(s => ({ ...s, a: [s.a[0] * 1.2 - 112, s.a[1] * 1.2 - 200], b: [s.b[0] * 1.2 - 112, s.b[1] * 1.2 - 200] })), // upside down; a fifth bigger
    ...hexagon(850, 600, 7), // a door tag
    // Two strokes on a short wall return: a triangle only with the wall's help.
    seg([680, 1040], [720, 1040], 1.2), seg([694, 1040], [700, 1030]), seg([700, 1030], [706, 1040]),
    ...accessPanel(1465, 490), // the plan's own legend
  ],
  curves: [...circle(800, 800, 6), ...circle(1100, 600, 6), ...exitPlan.curves, ...circle(1100, 700, 6), ...circle(650, 900, 6), ...circle(1250, 800, 5)],
  fills: [],
};
const planText = [
  text("FEC", 600, 470, 5), text("FEC", 900, 466, 5), text("FD", 800, 800, 5), text("SD", 1100, 600, 5), text("T", 1250, 800, 5),
  text("HD", 1100, 700, 5), // a heat detector the legend doesn't define
  text("101", 850, 600, 5),
  text("FD", 1250, 1000, 5), // letters with no drawing round them, in a note
  text("LEGEND", 1480, 460, 9), left("ACCESS PANEL", 1490, 490),
];
const planSource = { documentId: "set", sheet: "A-101", page: 12 };
const found = P.findSymbols(legend, planDrawing, planText, page);
const keyOf = name => legend.find(s => s.name.startsWith(name)).key;
const at = name => found.filter(f => f.type === keyOf(name)).map(f => f.at.map(v => Math.round(v * 10) / 10)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
assert.deepEqual(at("FIRE EXTINGUISHER"), [[600, 470], [900, 466]], "A cabinet found by its letters, turned or not");
assert.deepEqual(at("ACCESS PANEL"), [[700, 700], [1000, 900], [1150, 1000], [1465, 490]], "By its strokes alone, a little bigger too (the plan's own legend is kept out by sheetSymbols, below)");
assert.deepEqual(at("FLOOR DRAIN"), [[800, 800]], "Letters with no circle round them are not a drain");
assert.deepEqual(at("EXIT SIGN"), [[1200, 500]], "Turned half round; a bare circle is not an exit sign");
assert.deepEqual(at("SMOKE DETECTOR"), [[1100, 600]]);
assert.deepEqual(at("CARD READER"), [[1300, 1000]], "A bare triangle upside down; one a fifth bigger, or one the wall closes, is not");
assert.deepEqual(at("THERMOSTAT"), [[1250, 800]]);
assert.equal(found.length, 11, "Nothing else: not the shaft, the door tag, the heat detector or the bare circle");
assert.ok(found.every(f => f.score > 0.95), "Drawn the same, they match all but exactly");

// In the level's frame: feet from the sheet's top-left, as levelDoors gives doors. The plan's own legend is no copy.
const read = P.sheetSymbols([], { drawing: planDrawing, boxes: planText, page: sheet, frame, outline, source: planSource });
assert.deepEqual(read.legend.map(s => s.name), ["ACCESS PANEL"], "A legend printed on the plan sheet is read too");
const withSet = P.sheetSymbols(legend, { drawing: planDrawing, boxes: planText, page: sheet, frame, outline, source: planSource });
assert.equal(withSet.legend.length, legend.length, "The plan's legend repeats one the set already has");
const feet = name => withSet.symbols.filter(s => s.type === keyOf(name)).map(s => s.at).sort((a, b) => a[0] - b[0]);
assert.deepEqual(feet("FIRE EXTINGUISHER"), [[66.7, 52.2], [100, 51.8]]);
assert.deepEqual(feet("ACCESS PANEL"), [[77.8, 77.8], [111.1, 100], [127.8, 111.1]], "Not the plan legend's own drawing");
assert.deepEqual(feet("EXIT SIGN"), [[133.3, 55.6]]);
assert.equal(withSet.symbols.length, 10);
const elsewhere = P.sheetSymbols(legend, { drawing: planDrawing, boxes: planText, page: sheet, frame, outline: [[0.45, 0.2], [0.5, 0.2], [0.5, 0.25], [0.45, 0.25]], source: planSource });
assert.deepEqual(elsewhere.symbols.map(s => s.type), [keyOf("EXIT SIGN")], "Only in the plan's area round its outline: the far copies are out");
assert.deepEqual(P.sheetSymbols([], { drawing: planDrawing, boxes: planText.filter(t => t.str !== "LEGEND"), page: sheet, frame, outline, source: planSource }), { legend: [], symbols: [] }, "No legend anywhere: no symbols");

// Which sheets hold legends: general and architectural first.
const rows = [
  { sheet: "E-001", title: "ELECTRICAL SYMBOLS AND ABBREVIATIONS", discipline: "Electrical" },
  { sheet: "A-101", title: "FLOOR PLAN - LEVEL 01", discipline: "Architectural" },
  { sheet: "G-001", title: "GENERAL INFORMATION, SYMBOLS AND LEGENDS", discipline: "General" },
  { sheet: "A-001", title: "ABBREVIATIONS", discipline: "Architectural" },
];
assert.deepEqual(P.symbolLegendSheets(rows).map(r => r.sheet), ["G-001", "A-001", "E-001"]);

// ── On the level: joined plan areas move the symbols with their sheet; one off the floor stays off the model ──
const level = { id: "L1", name: "Level 01", order: 1, elevation: 0, height: 14, outline: [[0, 0], [40, 0], [40, 30], [0, 30]], rooms: [],
  source: { documentId: "d", sheet: "A-101", page: 1 }, frame: { widthFeet: 60, heightFeet: 60 }, sizing: "Printed scale, 8 ft per inch",
  walls: [{ a: [0, 0], b: [40, 0], thickness: .5 }], symbols: [{ type: "ACCESSPANEL", at: [10, 10] }, { type: "ACCESSPANEL", at: [90, 90] }] };
const stacked = assembleFloorPlans([{ level, flights: { arriving: [], rising: [] }, registration: null, area: null, grid: [] }], undefined, [5, -2]);
assert.deepEqual(stacked.level.symbols.map(s => [s.at, s.planArea]), [[[15, 8], 0], [[95, 88], 0]], "Moved with the plan's stacking offset");
const [reviewed] = reviewSchematicPlacement([level]);
assert.deepEqual(reviewed.symbols.map(s => [s.outsidePlan, s.excluded]), [[undefined, undefined], [true, true]], "A copy far off the floor is held off the model");
assert.equal(level.symbols[1].outsidePlan, undefined, "Opening a model never rewrites it");
assert.equal(detachedTraceCount(reviewed), 0, "Symbols aren't traces of the building");
assert.equal(reviewSchematicPlacement([reviewed])[0], reviewed, "Placement is idempotent");

console.log("plan symbols ok");

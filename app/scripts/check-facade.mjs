// The facade read from exterior elevations (Marcel, 4 Dec 2026, item 4): material kinds, finding the sheets and views,
// laying an elevation on the plan, the material grid, splitting a drawn view into areas and naming them, and the AI jobs'
// screening. Synthetic drawings only: real sheets are checked locally with scripts/score-facade.mjs.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const M = await import("../lib/facade-materials.ts");
const R = await import("../lib/facade-regions.ts");
const F = await import("../lib/facade-reading.ts");
const { viewTextTags } = await import("../lib/facade-text-tags.ts");
const { EXTRA_JOBS } = await import("../lib/ai-jobs-more.ts");
const { modelViewForScreen } = await import("../lib/model.ts");
const { setFacade } = await import("../lib/schematic-model.ts");

// ── Material kinds, from the words on 2626's legend and Project 1's notes ──
const kinds = {
  "PRECAST CONCRETE PANEL": "precast", "EIFS": "eifs", "CONCRETE MASONRY UNIT": "cmu", "MECHANICAL SCREEN WALL": "screen",
  "RAILING 2 GLASS RAILING WITH METAL TOP RAIL": "railing", "ALUM STOREFRONT W/ INSIDE GLAZED CORNER": "glass",
  "BRICK, FLEMISH BOND W/ EXTRUDED HEADER COURSES": "brick", "BRICK, RUNNING BOND": "brick", "CAST STONE PARAPET CAP": "stone",
  "LIGHT-GAUGE NATURAL COPPER FLAT LOCK PANEL SYSTEM": "copper", "WOOD SIDING KEBONY CLICKIN CLADDING": "wood",
  "FIBER CEMENT PANEL": "fiber-cement", "PARGING": "concrete", "CIP FINISHED CONCRETE": "concrete", "COLOR SPANDREL GLASS": "spandrel",
  "W1": "glass", "GLAZED CURTAIN WALL": "glass", "PREFINISHED METAL COPPER COPING": "copper", "METAL PANEL": "metal", "LOUVER": "louver",
};
for (const [name, kind] of Object.entries(kinds)) assert.equal(M.materialKind(name), kind, name);
assert.equal(M.materialName("CAST STONE, TYP."), "CAST STONE");
assert.equal(M.materialName("Brick, running bond"), "BRICK, RUNNING BOND");
assert.equal(M.materialKey("Brick, running bond"), "BRICK RUNNING BOND");
assert.equal(M.materialKey("BRICK RUNNING BOND, TYP"), "BRICK RUNNING BOND");

// ── The sheets: exterior elevations in, interior/demolition/elevator ones out ──
const rows = [
  ["A4.1", "EXTERIOR ELEVATIONS"], ["A4.2", "EXTERIOR ELEVATIONS - COURTYARD"], ["A0200", "NORTH ELEVATION"], ["A0207", "WEST ANGLED ELEVATION"],
  ["A201", "BUILDING ELEVATIONS"], ["AD0200", "DEMOLITION ELEVATION - NORTH"], ["A0654", "ENLARGED BATHROOM PLANS & INTERIOR ELEVATIONS"],
  ["ID-500", "INTERIOR ELEVATIONS"], ["A0502", "ELEVATOR PLANS AND SECTIONS"], ["A1.1", "LEVEL 01 - FIRST FLOOR PLAN"], ["A0300", "BUILDING SECTIONS"],
].map(([sheet, title]) => ({ sheet, title, discipline: "Architectural" }));
rows.push({ sheet: "S0303", title: "SHEAR WALL ELEVATIONS", discipline: "Structural" });
assert.deepEqual(M.exteriorElevationSheets(rows).map(r => r.sheet), ["A4.1", "A4.2", "A0200", "A0207", "A201"]);

// ── A view's facing from its title ──
const facing = title => M.elevationFacing(title);
assert.deepEqual(facing("NORTH ELEVATION"), { facing: 0, angled: false });
assert.deepEqual(facing("EAST ELEVATION - SOUTH"), { facing: 90, angled: false }, "the dash names the part of the east side");
assert.deepEqual(facing("SOUTH ELEVATION - EAST"), { facing: 180, angled: false });
assert.deepEqual(facing("COURTYARD WEST ELEVATION"), { facing: 270, angled: false });
assert.deepEqual(facing("NORTH ANGLED ELEVATION"), { facing: 0, angled: true });
assert.equal(facing("NORTHEAST ELEVATION").facing, 45);
assert.equal(facing("NORTH-WEST ELEVATION").facing, 315);
assert.equal(facing("ELEVATIONS"), null);

// ── Plan to elevation: a 100 x 60 ft building, north up. The north elevation shows its east end on the left. ──
const close = (a, b, message) => assert(Math.abs(a - b) < 1e-6, `${message}: ${a} vs ${b}`);
const box = [[0, 0], [100, 0], [100, 60], [0, 60]];
close(M.elevationX([100, 0], 0, M.planSpan(box, 0), [10, 110]), 10, "north: the north-east corner is the view's left end");
close(M.elevationX([0, 0], 0, M.planSpan(box, 0), [10, 110]), 110, "north: the north-west corner its right end");
close(M.elevationX([0, 60], 180, M.planSpan(box, 180), [5, 105]), 5, "south: the south-west corner on the left");
close(M.elevationX([100, 0], 90, M.planSpan(box, 90), [0, 60]), 60, "east: north is on the viewer's right");
close(M.elevationX([0, 0], 270, M.planSpan(box, 270), [0, 60]), 0, "west: north is on the viewer's left");
close(M.elevationX([50, 0], 0, M.planSpan(box, 0), [0, 110]), 55, "a plan 100 ft wide drawn 110 ft wide is stretched to meet the ends");
close(M.elevationX([50, 0], 0, M.planSpan(box, 0), [0, 200]), 62.5, "the stretch stops at 1.25");

// ── Views' boxes trimmed apart: side by side cut in x, stacked cut in y, apart left alone ──
assert.deepEqual(M.separateViews([[.1, .1, .5, .4], [.45, .12, .9, .38]]).map(b => b.map(v => Math.round(v * 1000) / 1000)), [[.1, .1, .475, .4], [.475, .12, .9, .38]]);
assert.deepEqual(M.separateViews([[.1, .1, .6, .45], [.12, .42, .58, .8]]).map(b => b.map(v => Math.round(v * 1000) / 1000)), [[.1, .1, .6, .435], [.12, .435, .58, .8]]);
assert.deepEqual(M.separateViews([[.1, .1, .3, .3], [.5, .5, .7, .7]]), [[.1, .1, .3, .3], [.5, .5, .7, .7]]);

// ── The material grid's text round trip and lookup ──
const cells = Int16Array.from([-1, -1, 0, 0, 0, 1, 1, 1, -1, 2, 2, 2]);
const runs = M.encodeGrid(cells, 6, 2);
assert.equal(runs, "-1*2,0*3,1;1*2,-1,2*3");
assert.deepEqual([...M.decodeGrid(runs, 6, 2)], [...cells]);
const elevation = { title: "NORTH ELEVATION", facing: 0, angled: false, source: { documentId: "d", sheet: "A1", page: 1 }, view: [0, 0, 1, 1], feetPerInch: 8, width: 6, height: 2, top: 2, building: [0, 6], cell: 1, cols: 6, rows: 2, runs, areas: [], levels: [], named: { tags: 0, notes: 0, hatch: 0, unnamed: 0 } };
assert.equal(M.materialAt(elevation, 2.5, 1.5), 0, "top row, third cell");
assert.equal(M.materialAt(elevation, 5.5, .5), 2, "bottom row, last cell");
assert.equal(M.materialAt(elevation, 9, .5), -1, "off the grid");

// ── Faces: a footprint walked either way gives faces facing out ──
const levels = outline => [{ id: "L1", elevation: 0, height: 14, outlines: [outline] }];
for (const outline of [box, [...box].reverse()]) {
  const faces = M.facadeFaces(levels(outline));
  assert.deepEqual(faces.map(f => Math.round(f.facing)).sort((a, b) => a - b), [0, 90, 180, 270]);
  const north = faces.find(f => Math.round(f.facing) === 0);
  assert.equal(north.a[1] + north.b[1], 0, "the north face is the top edge");
}

// ── Which elevation shows each face ──
const view = (title, building = [0, 100]) => ({ ...elevation, ...M.elevationFacing(title), title, building });
const squares = ["NORTH ELEVATION", "EAST ELEVATION", "SOUTH ELEVATION", "WEST ELEVATION"].map(title => view(title));
const square = M.assignFaces(M.facadeFaces(levels(box)), squares);
assert.deepEqual(M.facadeFaces(levels(box)).map((f, i) => squares[square[i].elevation].title), ["NORTH ELEVATION", "EAST ELEVATION", "SOUTH ELEVATION", "WEST ELEVATION"]);
// An east side drawn in two views (Project 1's A4.1): a building stepped on its east side, 60 ft deep.
const stepped = [[0, 0], [80, 0], [80, 30], [100, 30], [100, 60], [0, 60]];
const halves = [view("EAST ELEVATION - SOUTH", [0, 30]), view("EAST ELEVATION - NORTH", [0, 30])];
const steppedFaces = M.facadeFaces(levels(stepped)), shared = M.assignFaces(steppedFaces, halves);
const eastNorth = steppedFaces.findIndex(f => Math.round(f.facing) === 90 && f.a[1] < 30), eastSouth = steppedFaces.findIndex(f => Math.round(f.facing) === 90 && f.a[1] >= 30);
assert.equal(halves[shared[eastNorth].elevation].title, "EAST ELEVATION - NORTH", "the north part of the east side goes to the - NORTH view");
assert.equal(halves[shared[eastSouth].elevation].title, "EAST ELEVATION - SOUTH");
// An angled wing (2626): its face, 30° off east, goes to the angled view, not the square one.
const angledFace = [{ level: "L1", a: [0, 0], b: [Math.cos(Math.PI / 3) * 50, Math.sin(Math.PI / 3) * 50], facing: 60, base: 0, top: 10 }];
const angledViews = [view("EAST ELEVATION"), view("EAST ANGLED ELEVATION")];
assert.equal(angledViews[M.assignFaces(angledFace, angledViews)[0].elevation].title, "EAST ANGLED ELEVATION");
assert.equal(M.assignFaces(angledFace, angledViews)[0].facing, 60, "an angled view looks square onto the face");
assert.equal(M.assignFaces([{ ...angledFace[0], facing: 3 }], angledViews)[0], null, "no view faces north");
// A courtyard's views (Project 1's A4.2) face into a yard the outline doesn't hold: the outer west face keeps the west view.
const withCourt = [...squares, view("COURTYARD WEST ELEVATION", [0, 400])];
const courtFaces = M.facadeFaces(levels(box)), court = M.assignFaces(courtFaces, withCourt);
assert.equal(withCourt[court[courtFaces.findIndex(f => Math.round(f.facing) === 270)].elevation].title, "WEST ELEVATION");

// ── Splitting a drawn view into areas ──
const W = 400, H = 220, data = new Uint8Array(W * H).fill(255);
const ink = (x, y, v) => { if (x >= 0 && y >= 0 && x < W && y < H) data[y * W + x] = Math.min(data[y * W + x], v); };
const hline = (y, x0, x1, v = 0) => { for (let x = x0; x <= x1; x++) ink(x, y, v); };
const vline = (x, y0, y1, v = 0) => { for (let y = y0; y <= y1; y++) ink(x, y, v); };
// The building 20..380 x 20..200, a floor band at y 100..106 (blank, like cast stone), brick hatch above (gray coursing every 4 px
// with short dark head joints), a blank wall below, a window 60..120 x 130..180, and a ribbed panel 300..360 x 120..190 whose
// dark ribs every 3 px are a hatch, not edges.
hline(20, 20, 380); hline(200, 20, 380); vline(20, 20, 200); vline(380, 20, 200); hline(100, 20, 380); hline(106, 20, 380);
for (let y = 24; y < 100; y += 4) { hline(y, 21, 379, 190); for (let x = 22 + (y % 8 ? 0 : 8); x < 379; x += 16) { ink(x, y + 1, 100); ink(x, y + 2, 100); } }
hline(130, 60, 120); hline(180, 60, 120); vline(60, 130, 180); vline(120, 130, 180);
hline(120, 300, 360); hline(190, 300, 360); vline(300, 120, 190); vline(360, 120, 190);
for (let x = 303; x < 360; x += 3) vline(x, 121, 189, 30);
// A dashed level line across the whole view, as separate strokes (wiped from the outlines).
const dashes = Array.from({ length: 12 }, (_, i) => ({ a: [10 + i * 32, 150], b: [30 + i * 32, 150], width: .5, color: "#000000" }));
for (const d of dashes) hline(150, d.a[0], d.b[0], 0);
const image = { width: W, height: H, data };
const dashed = R.dashedStrokes(dashes);
assert.equal(dashed.size, 12, "a row of short strokes on one line is a dashed line");
assert.equal(R.dashedStrokes([{ a: [0, 0], b: [300, 0], width: 1, color: "#000000" }]).size, 0, "one long stroke is not");
const mask = R.outlineMask(image, [], 12, 2, 24, dashes.map(d => ({ a: d.a, b: d.b, width: 1 })));
const { labels, regions } = R.regionsOf(image, mask);
const at = (x, y) => labels[y * W + x];
const big = regions.filter(r => !r.open && r.area > 400);
assert.equal(at(200, 60), at(40, 90), "the brick above is one area: its head joints aren't outlines");
assert.notEqual(at(200, 60), at(200, 160), "the floor band's lines split the wall");
assert.equal(at(330, 150), at(310, 170), "the ribbed panel's ribs are a hatch, so it stays one area");
assert.notEqual(at(330, 150), at(200, 160), "but the panel's own outline sets it apart from the wall");
assert.equal(at(200, 140), at(200, 170), "the dashed level line splits nothing");
assert.notEqual(at(90, 155), at(200, 170), "the window is its own area");
assert(regions[at(200, 60)].ink > R.BLANK_INK && regions[at(200, 170)].ink < R.BLANK_INK, "brick is hatched, the wall below blank");
assert(big.length >= 4, `brick, wall, window and panel: ${big.length}`);
// A tag in its own small box: its area is passed over for the one round it.
hline(150, 236, 250); hline(162, 236, 250); vline(236, 150, 162); vline(250, 150, 162);
const tagged = R.regionsOf(image, R.outlineMask(image, [], 12, 2, 24));
assert.equal(R.regionAt(tagged.labels, tagged.regions, W, H, [243, 156], 400), tagged.labels[175 * W + 200], "a tag names the area round its box");

// Naming: a note on the brick, a tag on the window; the band below the floor line takes the band's material by row.
const materials = [{ id: "BRICK", kind: "brick" }, { id: "W1", kind: "glass" }, { id: "CAST STONE", kind: "stone" }];
const seeds = [{ material: 0, at: [200, 60], weight: 1, basis: "note" }, { material: 1, at: [90, 155], weight: 2, basis: "tag" }];
const naming = R.nameRegions(regions, seeds, seeds.map(s => R.regionAt(labels, regions, W, H, s.at, 400)), { minArea: 400, band: 18, spreads: i => materials[i].kind !== "glass" });
assert.equal(naming.material[at(200, 60)], 0); assert.equal(naming.basis[at(200, 60)], "note");
assert.equal(naming.material[at(90, 155)], 1); assert.equal(naming.basis[at(90, 155)], "tag");
assert.equal(naming.material[at(200, 170)], -1, "the blank wall isn't named by anything");
const pixels = R.materialPixels(labels, naming, W, H, 4);
assert.equal(pixels[100 * W + 200], 0, "the outline between two areas goes to one beside it");
const grid = R.materialCells(pixels, W, H, 10);
assert.equal(grid.cells[6 * grid.cols + 20], 0, "a cell in the brick");

// ── One view read end to end, as the browser reads it ──
const read = F.readElevationView({
  title: "SOUTH ELEVATION", source: { documentId: "d", sheet: "A4.1", page: 55 }, view: [0, 0, 1, 1], feetPerInch: 8,
  page: { width: W / 2, height: H / 2 }, strokes: [], image, pxPerPt: 2,
  levels: [{ name: "LEVEL 01 - FIRST FLOOR", elevation: 0, at: [.97, 200 / H] }, { name: "LEVEL 02 - SECOND FLOOR", elevation: 14, at: [.97, 100 / H] }],
  notes: [{ text: "BRICK, RUNNING BOND", tag: "", points: [[.5, 60 / H]] }, { text: "W1", tag: "W1", points: [[90 / W, 155 / H]] }],
  textTags: [], legend: [],
}, [], [{ order: 1, elevation: 0 }, { order: 2, elevation: 5.5 }]);
assert(read.elevation, read.warnings.join(" "));
const e = read.elevation;
assert.equal(e.facing, 180);
assert(Math.abs(e.top - 200 / 18) < .01, `the view's top: level 01 at the bottom line, 18 px a foot: ${e.top}`);
assert.deepEqual(e.areas.map(a => a.material), ["BRICK RUNNING BOND", "W1"]);
assert(e.building[0] < 1.5 && e.building[1] > 20.5, `the building's ends: ${e.building}`);
assert.equal(e.named.notes, 1); assert.equal(e.named.tags, 1);

// noteMaterial: a legend tag takes the legend's name; a window tag is glazing; a note its words; "TYP" drops out.
const named = [], legend = [{ tag: "PCP", name: "PRECAST CONCRETE PANEL", note: "" }];
const src = { documentId: "d", sheet: "A0200", page: 19 };
assert.equal(F.noteMaterial(named, legend, "PCP", "PCP", src), 0);
assert.equal(F.noteMaterial(named, legend, "PCP", "", src), 0, "the same tag is the same material");
assert.equal(F.noteMaterial(named, legend, "W8", "W8", src), 1);
assert.equal(F.noteMaterial(named, legend, "CAST STONE, TYP", "", src), 2);
assert.equal(F.noteMaterial(named, legend, "CAST STONE", "", src), 2);
assert.deepEqual(named.map(m => [m.id, m.kind]), [["PCP", "precast"], ["W8", "glass"], ["CAST STONE", "stone"]]);

// Tags in the PDF's own text inside a view.
const boxes = [{ str: "PCP", x: .5, y: .5, w: .02, h: .01 }, { str: "W1", x: .6, y: .55, w: .01, h: .01 }, { str: "PCP", x: .9, y: .9, w: .02, h: .01 }, { str: "NOTE", x: .5, y: .5, w: .02, h: .01 }];
assert.deepEqual(viewTextTags(boxes, [.4, .4, .4, .4], legend).map(t => t.tag), ["PCP", "W1"]);

// ── The AI jobs' screening ──
const views = EXTRA_JOBS["elevation-views"].screen({ views: [{ title: "NORTH ELEVATION", scale: "1/8\" = 1'-0\"", box: [.1, .1, .6, .45] }, { title: "TINY", box: [.1, .1, .11, .11] }, { title: "", box: [0, 0, 1, 1] }], legend: [{ tag: "pcp", name: "PRECAST CONCRETE PANEL" }, { name: "" }] });
assert.deepEqual(views.views.map(v => v.title), ["NORTH ELEVATION"]);
assert.deepEqual(views.legend, [{ tag: "PCP", name: "PRECAST CONCRETE PANEL", note: "" }]);
const notes = EXTRA_JOBS["elevation-notes"].screen({ levels: [{ name: "LEVEL 02 - SECOND FLOOR", elevation: "14'-0\"", at: [.9, .4] }, { name: "X", elevation: "nope", at: [0, 0] }], notes: [{ text: "BRICK, RUNNING BOND", points: [[.3, .7], [2, 2]] }, { text: "NO POINT", points: [] }] });
assert.deepEqual(notes.levels, [{ name: "LEVEL 02 - SECOND FLOOR", elevation: 14, at: [.9, .4] }]);
assert.deepEqual(notes.notes, [{ text: "BRICK, RUNNING BOND", tag: "", points: [[.3, .7]] }]);
assert.throws(() => EXTRA_JOBS["elevation-notes"].parse({ image: "data:image/png;base64,AAAA" }), /JPEG/);

// ── Screens and the model ──
assert.equal(modelViewForScreen("model-site"), "site");
assert.equal(modelViewForScreen("model-exterior"), "exterior");
const model = { levels: [], warnings: [], builtAt: "x" }, reading = { elevations: [], materials: [], readAt: "y", warnings: [] };
assert.equal(setFacade(model, reading).facade, reading);
assert.equal("facade" in setFacade(setFacade(model, reading), null), false);
const totals = M.facadeTotals({ ...reading, materials: [{ id: "A", name: "A", kind: "brick" }, { id: "B", name: "B", kind: "glass" }], elevations: [{ ...elevation, areas: [{ material: "B", sf: 40 }, { material: "A", sf: 10 }] }, { ...elevation, title: "EAST", areas: [{ material: "A", sf: 50 }] }] });
assert.deepEqual(totals.map(t => [t.material.id, t.sf]), [["A", 60], ["B", 40]]);

console.log("Facade checked: material kinds, sheets and views, plan to elevation, the grid, faces and split sides, areas and naming, one view end to end, AI screening.");

// ── From the first live run on Project 1 (4 Dec): notes that name no material, near-duplicate readings, thin elements ──
{
  const m = [], src = { documentId: "d", sheet: "A4.1", page: 55 };
  assert.equal(F.noteMaterial(m, [], "REF. ELECTRICAL FOR LIGHTING TYP.", "", src), -1, "a reference names nothing");
  assert.equal(F.noteMaterial(m, [], "3/8\" CONTROL JOINT W/ BACKER ROD AND SEALANT AT BRICK WITH MORTAR JOINT", "", src), -1, "a joint is not brick");
  assert.equal(F.noteMaterial(m, [], "BRONZE DOWNSPOUT NOZZLE", "", src), -1);
  assert.equal(F.noteMaterial(m, [], "BUILT-IN DESK ADA DRINKING FOUNTAIN", "", src), -1);
  assert.equal(F.noteMaterial(m, [], "ELEC. PANEL BD.", "", src), -1, "a panel board is not a panel");
  const storefront = F.noteMaterial(m, [], "ALUM STOREFRONT W/ INSIDE GLAZED CORNER", "", src);
  assert.equal(F.noteMaterial(m, [], "ALUMINUM STOREFRONT WITH INSIDE GLAZED CORNER", "", src), storefront, "the same note in other words");
  assert.equal(F.noteMaterial(m, [], "ALUM STOREFRONT W/ GLAZED CORNER", "", src), storefront);
  assert.notEqual(F.noteMaterial(m, [], "ALUM STOREFRONT ENTRANCE DOORS", "", src), storefront, "entrance doors stay their own");
  const band = F.noteMaterial(m, [], "CAST STONE, TYP", "", src);
  assert.notEqual(F.noteMaterial(m, [], "CAST STONE HEADER, TYP", "", src), band, "a header is not the band");
  assert.equal(F.noteMaterial(m, [], "BRICK SOLDIER COURSE HEADER, TYP", "", src), F.noteMaterial(m, [], "SOLDIER COURSE HEADER", "", src), "a word more or less");
}
// A coping's arrow that lands in the wall below names nothing; on the coping itself it names the coping.
{
  const Wc = 300, Hc = 160, dc = new Uint8Array(Wc * Hc).fill(255);
  const put = (x, y, v) => { if (x >= 0 && y >= 0 && x < Wc && y < Hc) dc[y * Wc + x] = Math.min(dc[y * Wc + x], v); };
  for (const y of [20, 34, 150]) for (let x = 10; x <= 290; x++) put(x, y, 0);
  for (const x of [10, 290]) for (let y = 20; y <= 150; y++) put(x, y, 0);
  for (let y = 38; y < 150; y += 4) for (let x = 11; x < 290; x++) put(x, y, 190);
  const view = (points) => F.readElevationView({ title: "NORTH ELEVATION", source: { documentId: "d", sheet: "A4.2", page: 56 }, view: [0, 0, 1, 1], feetPerInch: 8, page: { width: Wc / 2, height: Hc / 2 }, strokes: [], image: { width: Wc, height: Hc, data: dc }, pxPerPt: 2, levels: [], notes: [{ text: "BRICK, RUNNING BOND", tag: "", points: [[150 / Wc, 120 / Hc]] }, { text: "CAST STONE COPING", tag: "", points }], textTags: [], legend: [] }, [], [{ order: 1, elevation: 0 }]);
  const onWall = view([[150 / Wc, 80 / Hc]]).elevation;
  assert.deepEqual(onWall.areas.map(a => a.material), ["BRICK RUNNING BOND"], "the coping's arrow in the brick names nothing");
  const onCoping = view([[150 / Wc, 27 / Hc]]).elevation;
  assert(onCoping.areas.some(a => a.material === "CAST STONE COPING"), "on the coping it names the coping");
}

// ── A legend in the sheet's own text: code, its name to the left, the swatch left of that; a title block's pairs aren't one ──
{
  const { textLegend } = await import("../lib/facade-text-tags.ts");
  const row = (name, code, y) => [{ str: name, x: .835, y, w: .04, h: .006 }, { str: code, x: .885, y, w: .012, h: .006 }];
  const boxes = [...row("PRECAST CONCRETE PANEL", "PCP", .23), ...row("WOOD SIDING", "WDS", .26), ...row("EIFS", "EFS", .29), ...row("MECHANICAL SCREEN WALL", "MTL1", .35),
    { str: "CIVIL", x: .93, y: .37, w: .01, h: .005 }, { str: "CIP FINISHED", x: .9, y: .37, w: .025, h: .005 }, { str: "PCP", x: .5, y: .5, w: .01, h: .005 }];
  const read = textLegend(boxes, [[.2, .1, .78, .8]]);
  assert.deepEqual(read.map(e => `${e.tag}=${e.name}`), ["PCP=PRECAST CONCRETE PANEL", "WDS=WOOD SIDING", "EFS=EIFS", "MTL1=MECHANICAL SCREEN WALL"], "the legend's column, EIFS's own name kept, the title block left out");
  assert(read[0].swatch[2] < .835 && read[0].swatch[0] > .8, "the swatch sits left of the name");
  assert.deepEqual(textLegend([{ str: "PCP", x: .5, y: .5, w: .01, h: .005 }], [[0, 0, 1, 1]]), [], "codes on the view are not a legend");
}
console.log("Facade legend in text checked.");

// The facade reader (lib/facade-reading, lib/facade-regions) on a real elevation sheet, with no AI: a local tool like
// score-model, not part of `pnpm check`. It reads client drawings, so everything it writes goes outside the repository.
//
//   node --experimental-strip-types --no-warnings scripts/score-facade.mjs --pdf "C:\path\drawings.pdf" --page 55
//     --box 0.15,0.28,0.75,0.475 --title "NORTH ELEVATION" --scale 1/8 --out "C:\outside\the\repo" [--reading view.json]
//
// --box is the view on the sheet as page fractions (x0,y0,x1,y1, as the sheet is viewed). --reading stands in for the AI's
// reading of the view: { "levels": [{ "name", "elevation", "at": [x, y] }], "notes": [{ "text", "tag", "points": [[x, y]] }],
// "legend": [{ "tag", "name", "note" }], "levelsModel": [{ "order", "elevation" }] }, points as fractions of the box.
// Tags in the PDF's own text inside the box are found here as the app finds them. Writes <page>-materials.png (the named
// materials over the view, each piece boxed) and <page>-facade.json (the reading as the app keeps it), and prints each
// material's square feet, then the windows, doors, louvers, railings and screen walls as pieces (lib/facade-pieces).
// --types-page 82 also reads that page's window type sizes (lib/facade-window-types, as the app reads 2626's A1015) and
// sets them beside the pieces.

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire, register } from "node:module";
import { fileURLToPath } from "node:url";
import { relative, resolve } from "node:path";

register("./ts-resolver.mjs", import.meta.url);
const { vectorsFromOperators } = await import("../lib/plan-vectors.ts");
const R = await import("../lib/facade-regions.ts");
const M = await import("../lib/facade-materials.ts");
const { readElevationView } = await import("../lib/facade-reading.ts");
const { pageTextBoxes } = await import("../lib/text-anchor.ts");
const { viewTextTags } = await import("../lib/facade-text-tags.ts");
const P = await import("../lib/facade-pieces.ts");
const { legendTypeSizes, typeKey } = await import("../lib/facade-window-types.ts");
const { drawingTextRuns } = await import("../lib/drawing-dimensions.ts");

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => (a.startsWith("--") ? [...pairs, [a.slice(2), all[i + 1]]] : pairs), []));
if (!args.pdf || !existsSync(args.pdf) || !args.out || !args.page || !args.box) {
  console.error('Usage: score-facade.mjs --pdf "C:\\path\\drawings.pdf" --page 55 --box 0.15,0.28,0.75,0.475 --title "NORTH ELEVATION" --scale 1/8 --out "C:\\outside\\the\\repo" [--reading view.json]');
  process.exit(2);
}
const out = resolve(args.out);
if (!relative(resolve(fileURLToPath(new URL("../..", import.meta.url))), out).startsWith("..")) {
  console.error("--out must be outside the repository: the images show client drawings.");
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const pxPerPt = Number(args.px ?? 2);
const [bx0, by0, bx1, by1] = args.box.split(",").map(Number);
const view = [bx0, by0, bx1 - bx0, by1 - by0];

const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const pdfUrl = import.meta.resolve("pdfjs-dist/legacy/build/pdf.mjs");
pdfjs.GlobalWorkerOptions.workerSrc = import.meta.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
const { createCanvas } = createRequire(realpathSync(fileURLToPath(pdfUrl)))("@napi-rs/canvas");
const pdf = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(args.pdf)), verbosity: 0 }).promise;
const page = await pdf.getPage(Number(args.page)), vp = page.getViewport({ scale: 1 });

const left = view[0] * vp.width, top = view[1] * vp.height, width = Math.ceil(view[2] * vp.width * pxPerPt), height = Math.ceil(view[3] * vp.height * pxPerPt);
let started = Date.now();
const canvas = createCanvas(width, height), g = canvas.getContext("2d");
g.fillStyle = "#fff"; g.fillRect(0, 0, width, height);
await page.render({ canvas, canvasContext: g, viewport: page.getViewport({ scale: pxPerPt, offsetX: -left * pxPerPt, offsetY: -top * pxPerPt }) }).promise;
const rgba = g.getImageData(0, 0, width, height).data, gray = new Uint8Array(width * height);
for (let i = 0; i < gray.length; i++) gray[i] = (rgba[i * 4] * 299 + rgba[i * 4 + 1] * 587 + rgba[i * 4 + 2] * 114) / 1000;
const { segments, fills } = vectorsFromOperators(await page.getOperatorList(), pdfjs.OPS, vp.transform);
const boxes = pageTextBoxes((await page.getTextContent()).items, vp);
console.log(`rendered ${width} x ${height} px, read ${segments.length} strokes and ${boxes.length} words in ${Date.now() - started} ms`);

const reading = args.reading ? JSON.parse(readFileSync(args.reading, "utf8")) : { levels: [], notes: [], legend: [] };
const feetPerInch = { "1/8": 8, "1/16": 16, "3/16": 16 / 3, "1/4": 4, "3/32": 32 / 3 }[args.scale ?? "1/8"];
const textTags = viewTextTags(boxes, view, reading.legend ?? []);
// The legend's swatches, measured as the app measures them: the middle 70% of each box, at the view's resolution.
const swatches = [];
for (const entry of reading.legend ?? []) {
  if (!entry.swatch) continue;
  const [x0, y0, x1, y1] = entry.swatch, w = x1 - x0, h = y1 - y0, sx = (x0 + .15 * w) * vp.width, sy = (y0 + .15 * h) * vp.height;
  const sw = Math.ceil(.7 * w * vp.width * pxPerPt), sh = Math.ceil(.7 * h * vp.height * pxPerPt);
  const c = createCanvas(sw, sh), cg = c.getContext("2d"); cg.fillStyle = "#fff"; cg.fillRect(0, 0, sw, sh);
  await page.render({ canvas: c, canvasContext: cg, viewport: page.getViewport({ scale: pxPerPt, offsetX: -sx * pxPerPt, offsetY: -sy * pxPerPt }) }).promise;
  const px4 = cg.getImageData(0, 0, sw, sh).data, g1 = new Uint8Array(sw * sh);
  for (let i = 0; i < g1.length; i++) g1[i] = (px4[i * 4] * 299 + px4[i * 4 + 1] * 587 + px4[i * 4 + 2] * 114) / 1000;
  const hatch = R.hatchOf({ width: sw, height: sh, data: g1 });
  swatches.push({ tag: entry.tag, name: entry.name, hatch });
  console.log(`swatch ${(entry.tag || entry.name).padEnd(6)} ink ${hatch.ink.toFixed(3)} across ${hatch.across.toFixed(2)} down ${hatch.down.toFixed(2)} diag ${hatch.diagonal.toFixed(2)}`);
}
console.log(`${textTags.length} tags in the PDF's text inside the view`);
started = Date.now();
const materials = [];
const { elevation, warnings } = readElevationView({
  title: args.title ?? "NORTH ELEVATION", source: { documentId: "local", sheet: args.sheet ?? `p${args.page}`, page: Number(args.page) },
  view, feetPerInch, page: { width: vp.width, height: vp.height }, strokes: segments, fills, image: { width, height, data: gray }, pxPerPt,
  levels: reading.levels ?? [], notes: reading.notes ?? [], textTags, legend: reading.legend ?? [], swatches,
}, materials, reading.levelsModel ?? [{ order: 1, elevation: 0 }, { order: 2, elevation: 14 }]);
console.log(`read in ${Date.now() - started} ms`);
for (const w of warnings) console.log("warning:", w);
if (!elevation) process.exit(1);
console.log(`${elevation.title}: ${elevation.width} x ${elevation.height} ft view, top at ${elevation.top} ft, building ${elevation.building.join(" to ")} ft, grid ${elevation.cols} x ${elevation.rows} of ${elevation.cell} ft, runs ${elevation.runs.length} chars`);
console.log("named areas:", elevation.named);
for (const a of elevation.areas) { const m = materials.find(x => x.id === a.material); console.log(`  ${M.KIND_LABELS[m.kind].padEnd(16)} ${String(a.sf).padStart(6)} sf  ${m.id === m.name ? m.name : `${m.id}: ${m.name}`}`); }

// The pieces, as the Exterior model lists them, with the type sizes from a schedule page when one is named.
let openingTypes = [];
if (args["types-page"]) {
  const typesPage = await pdf.getPage(Number(args["types-page"])), tvp = typesPage.getViewport({ scale: 1 });
  const text = drawingTextRuns((await typesPage.getTextContent()).items.filter(item => "str" in item), tvp);
  const typeStrokes = vectorsFromOperators(await typesPage.getOperatorList(), pdfjs.OPS, tvp.transform).segments;
  openingTypes = legendTypeSizes(text, typeStrokes).map(t => ({ ...t, source: { documentId: "local", sheet: `p${args["types-page"]}`, page: Number(args["types-page"]) } }));
  console.log(`${openingTypes.length} opening types on page ${args["types-page"]}: ${openingTypes.map(t => `${t.tag} ${t.widthLabel} x ${t.heightLabel}`).join(", ")}`);
}
const pieces = P.elevationPieces(elevation, 0, materials);
const placed = pieces.map(piece => ({ ...piece, parts: [], inner: true, counted: true }));
const facade = { elevations: [elevation], materials, readAt: "", warnings: [], openingTypes };
console.log(`${pieces.length} pieces:`);
for (const row of P.pieceSummaries(facade, placed, [])) {
  const m = row.material, type = row.type ? `  schedule ${row.type.widthLabel} x ${row.type.heightLabel}` : "";
  const size = row.kind === "opening" ? `typical ${P.feetInches(row.width)} x ${P.feetInches(row.height)}${type}` : `${row.length} ft long, ${P.feetInches(row.height)} high`;
  console.log(`  ${row.kind.padEnd(8)} ${String(row.count).padStart(3)} x ${(m.tag ?? m.name).padEnd(8)} (${row.pieces} pieces) ${String(row.sf).padStart(5)} sf (${row.sfBasis}; ${row.drawnSf} drawn)  ${size}`);
}

// The material grid as stored, over the faded view.
const shot = createCanvas(width, height), s = shot.getContext("2d");
s.drawImage(canvas, 0, 0);
s.fillStyle = "rgba(255,255,255,.45)"; s.fillRect(0, 0, width, height);
const cells = M.decodeGrid(elevation.runs, elevation.cols, elevation.rows), cellPx = elevation.cell * pxPerPt * 72 / feetPerInch;
for (let r = 0; r < elevation.rows; r++) for (let c = 0; c < elevation.cols; c++) {
  const v = cells[r * elevation.cols + c];
  if (v < 0) continue;
  s.fillStyle = M.materialColor(materials[v], materials) + "c0";
  s.fillRect(c * cellPx, r * cellPx, cellPx + .5, cellPx + .5);
}
// Each piece's box, as the model places it.
const ptPerFt = 72 / feetPerInch;
s.lineWidth = 3;
for (const piece of pieces) {
  s.strokeStyle = piece.kind === "opening" ? "#0050ff" : piece.kind === "railing" ? "#ff6a00" : "#00a0a0";
  s.strokeRect(piece.x[0] * ptPerFt * pxPerPt, (elevation.top - piece.z[1]) * ptPerFt * pxPerPt, (piece.x[1] - piece.x[0]) * ptPerFt * pxPerPt, (piece.z[1] - piece.z[0]) * ptPerFt * pxPerPt);
}
s.fillStyle = "#ff00ff";
for (const note of reading.notes ?? []) for (const [x, y] of note.points) { s.beginPath(); s.arc(x * width, y * height, 6, 0, 7); s.fill(); }
s.fillStyle = "#00c000";
for (const tag of textTags) { s.beginPath(); s.arc(tag.at[0] * width, tag.at[1] * height, 5, 0, 7); s.fill(); }
writeFileSync(resolve(out, `p${args.page}-materials.png`), shot.encodeSync("png"));
// The reading as the app keeps it, for a stand-in model on the local dev server.
writeFileSync(resolve(out, `p${args.page}-facade.json`), JSON.stringify({ ...facade, readAt: new Date().toISOString(), warnings }));
console.log("wrote", resolve(out, `p${args.page}-materials.png`));

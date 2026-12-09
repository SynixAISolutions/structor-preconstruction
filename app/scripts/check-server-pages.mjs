// Sheets drawn, laid out and read by OCR on the server (6 Dec, lib/server-pages, app/api/project-files/page): Marcel's and
// Rawad's tabs ran out of memory drawing and OCR-reading sheets for the AI run, so the run asks the server instead. These
// checks hold the server's pictures and word boxes to what the browser made, and the browser's asking to its limits.
// OCR itself needs Tesseract's English model from jsDelivr: set STRUCTOR_CHECK_OCR=1 to read a strip too.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const S = await import("../lib/server-pages.ts");
const T = await import("../lib/text-anchor.ts");
const { loadImage } = await import("@napi-rs/canvas");
const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");

// A 36" × 24" sheet: a black block top left, a note in Helvetica (a font the PDF names but doesn't carry), a big title.
const made = await PDFDocument.create(), font = await made.embedFont(StandardFonts.Helvetica);
const sheet = made.addPage([2592, 1728]);
sheet.drawRectangle({ x: 100, y: 1428, width: 300, height: 200, color: rgb(0, 0, 0) });
sheet.drawText("GYPSUM BOARD CEILING", { x: 800, y: 900, size: 72, font });
sheet.drawText("A-101", { x: 2300, y: 120, size: 48, font });
made.addPage([612, 792]).drawText("Page two", { x: 72, y: 700, size: 24, font });
const bytes = await made.save();
let reads = 0;
const source = { key: "test-sheet", size: bytes.length, read: async (b, e) => { reads++; return bytes.slice(b, e); } };
const pixels = async dataUrl => {
  const image = await loadImage(Buffer.from(dataUrl.split(",")[1], "base64"));
  const { createCanvas } = await import("@napi-rs/canvas");
  const canvas = createCanvas(image.width, image.height), context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  const data = context.getImageData(0, 0, image.width, image.height).data;
  return { width: image.width, height: image.height, at: (x, y) => data[(Math.round(y) * image.width + Math.round(x)) * 4] };
};

{
  assert.deepEqual(await S.pageSize(source, 1), { width: 2592, height: 1728 }, "A page's size in points");
  await assert.rejects(S.pageSize(source, 3), /no page 3/, "A page the file doesn't have");

  // Word boxes: the same as the browser's (lib/text-anchor pageTextBoxes on pdf.js's text), with the page's size.
  const words = await S.pageWords(source, 1);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const page = await (await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise).getPage(1);
  assert.deepEqual(words.boxes, T.pageTextBoxes((await page.getTextContent()).items, page.getViewport({ scale: 1 })), "Word boxes as the browser read them");
  assert.ok(words.boxes.some(b => b.str === "GYPSUM BOARD CEILING") && words.width === 2592 && words.height === 1728);

  // The whole sheet, longest side 1296 px (half scale): the block is black, the paper white, the note drawn in its font.
  const whole = await S.renderRegion(source, 1, [0, 0, 1, 1], { size: 1296 });
  assert.match(whole.image, /^data:image\/jpeg;base64,/);
  assert.equal(whole.aspect, 2592 / 1728);
  const p = await pixels(whole.image);
  assert.deepEqual([p.width, p.height], [1296, 864], "Longest side as asked");
  assert.ok(p.at(125, 100) < 40, "The black block, top left");
  assert.ok(p.at(1000, 300) > 215, "White paper");
  let ink = 0;
  for (let x = 400; x < 1100; x += 2) for (let y = 395; y < 430; y += 2) if (p.at(x, y) < 128) ink++;
  assert.ok(ink > 200, `The note drawn from pdf.js's own Helvetica (${ink} dark samples)`);

  // A part of it, and the title-block strip at the whole sheet's scale (the upload's title-block reading).
  const part = await pixels((await S.renderRegion(source, 1, [0, 0, 0.25, 0.25], { size: 800 })).image);
  assert.deepEqual([part.width, part.height], [800, 534], "A part, longest side as asked");
  assert.ok(part.at(300, 250) < 40 && part.at(600, 450) > 215, "The block, in the top-left part, and paper beside it");
  const strip = await pixels((await S.renderRegion(source, 1, [0.915, 0.5, 0.085, 0.5], { pageSize: 2200 })).image);
  assert.deepEqual([strip.width, strip.height], [Math.ceil(0.085 * 2592 * (2200 / 2592)), Math.ceil(0.5 * 1728 * (2200 / 2592))], "The title-block strip at the whole sheet's scale");

  // A row of parts drawn as one strip and cut apart: each part's box as drawn, side by side, with the page's height share.
  const row = await S.renderRow(source, 1, [[0, 0.5, 0.25, 0.5], [0.25, 0.5, 0.25, 0.5], [0.5, 0.5, 0.25, 0.5]], 648);
  assert.equal(row.length, 3);
  assert.deepEqual(row.map(r => [r.width, r.height]), [[486, 648], [486, 648], [486, 648]], "Each part at the strip's scale, 648 px on its longest side");
  row.forEach((r, i) => { assert.ok(Math.abs(r.box[0] - i * 0.25) < 1e-6 && Math.abs(r.box[2] - 0.25) < 1e-6 && r.box[1] === 0.5, `Part ${i + 1}'s box as drawn`); assert.match(r.image, /^data:image\/jpeg;base64,/); });

  // The document stays open between requests: a second drawing fetches nothing more.
  const before = reads;
  await S.renderRegion(source, 1, [0, 0, 1, 1], { size: 200 });
  assert.equal(reads, before, "Kept open, nothing fetched again");

  // A sheet's text and lines for the 3D model's and Drawing Flip's readers (9 Dec, lib/page-drawing): exactly what the
  // browser read with pdf.js before, packed to travel and unpacked into the same shapes.
  const D = await import("../lib/page-drawing.ts"), V = await import("../lib/plan-vectors.ts"), A = await import("../lib/sheet-areas.ts"), Y = await import("../lib/tag-symbols.ts");
  // A plan-like sheet: walls as lines, a door swing as a curve, a filled column, a room tag in a box.
  const plan = await PDFDocument.create(), planPage = plan.addPage([2592, 1728]);
  for (const [x1, y1, x2, y2] of [[200, 200, 2200, 200], [2200, 200, 2200, 1400], [2200, 1400, 200, 1400], [200, 1400, 200, 200], [1200, 200, 1200, 1400]]) planPage.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 6 });
  planPage.drawSvgPath("M 0 0 C 0 -60 60 -120 120 -120", { x: 1200, y: 900, borderWidth: 1 });
  planPage.drawSvgPath("M 0 0 L 6 0 L 6 -6 L 0 -6 Z", { x: 600, y: 640, color: rgb(0, 0, 0) });
  planPage.drawRectangle({ x: 1500, y: 700, width: 160, height: 70, borderWidth: 2, borderColor: rgb(0, 0, 0) });
  planPage.drawText("101", { x: 1530, y: 720, size: 36, font: await plan.embedFont(StandardFonts.Helvetica) });
  const planBytes = await plan.save();
  const planSource = { key: "plan-sheet", size: planBytes.length, read: async (b, e) => planBytes.slice(b, e) };
  const local = await (await pdfjs.getDocument({ data: planBytes.slice(), verbosity: 0 }).promise).getPage(1);
  const lview = local.getViewport({ scale: 1 }), lops = await local.getOperatorList(), litems = D.textItems((await local.getTextContent()).items);
  const lvec = V.vectorsFromOperators(lops, pdfjs.OPS, lview.transform, true);
  const drawing = D.unpackDrawing(await S.pageDrawing(planSource, 1, { clips: true, edges: true }));
  assert.deepEqual([drawing.view.width, drawing.view.height, drawing.view.transform], [lview.width, lview.height, lview.transform], "The sheet's size and viewport");
  assert.deepEqual(drawing.items, litems, "Its text as pdf.js gave it");
  assert.deepEqual([drawing.segments, drawing.curves, drawing.fills, drawing.clips], [lvec.segments, lvec.curves, lvec.fills, lvec.clips], "Its lines, curves, fills and clips");
  assert.deepEqual(drawing.edges, A.sheetEdges(lops, pdfjs.OPS, lview.transform), "The edges its areas are filled between");
  assert.ok(drawing.segments.length >= 5 && drawing.curves.length > 0 && drawing.fills.length > 0 && drawing.edges.length > 0 && drawing.items.length > 0, `The plan has lines, a curve, a fill, edges and text (${drawing.segments.length}, ${drawing.curves.length}, ${drawing.fills.length}, ${drawing.edges.length}, ${drawing.items.length})`);
  assert.deepEqual(drawing.view.convertToViewportPoint(100, 200), lview.convertToViewportPoint(100, 200), "Points convert as pdf.js converts them");
  assert.deepEqual(T.pageTextBoxes(drawing.items, drawing.view), T.pageTextBoxes(litems, lview), "Word boxes made from it are the same");
  const again = D.unpackDrawing(JSON.parse(JSON.stringify(D.packDrawing(drawing))));
  for (const key of ["items", "segments", "curves", "fills", "clips", "edges"]) assert.deepEqual(again[key], drawing[key], `Packing loses nothing: ${key}`);
  assert.deepEqual([again.view.width, again.view.height, again.view.transform], [drawing.view.width, drawing.view.height, drawing.view.transform]);
  const textOnly = D.unpackDrawing(await S.pageDrawing(planSource, 1, { lines: false }));
  assert.deepEqual([textOnly.items, textOnly.segments.length, textOnly.edges], [litems, 0, undefined], "Text alone when the lines aren't wanted");
  // Drawing Flip's area grid, built on the server from the edges (9 Dec: Whittier Vol 1 p58's 843,072 edges were 5.9 MB
  // gzipped, over what a Vercel function may send; its grid is 0.07 MB): the grid the browser built from them, cell for cell.
  const gridded = D.unpackDrawing(JSON.parse(JSON.stringify(await S.pageDrawing(planSource, 1, { lines: false, grid: true }))));
  const builtHere = A.boundaryGrid(A.sheetEdges(lops, pdfjs.OPS, lview.transform), { width: lview.width, height: lview.height });
  assert.deepEqual([gridded.grid.w, gridded.grid.h, gridded.grid.cell, gridded.grid.page], [builtHere.w, builtHere.h, builtHere.cell, builtHere.page], "The grid's size and cells");
  assert.ok(gridded.grid.blocked.length === builtHere.blocked.length && gridded.grid.blocked.every((v, i) => v === builtHere.blocked[i]) && builtHere.blocked.some(v => v), "The grid's blocked cells, as the browser drew them");
  assert.deepEqual([gridded.edges, gridded.segments.length, gridded.items], [undefined, 0, litems], "The grid and the text, without the edges or the lines");
  const blank = D.unpackDrawing(await S.pageDrawing(source, 1, { lines: false, grid: true }));
  assert.ok(blank.grid === null || blank.grid.blocked.length > 0, "A sheet without edges has no grid; one with edges has its grid");
  // The symbols around tags, as the browser worked them out.
  const targets = [{ box: [1530, 1728 - 760, 60, 40], size: 36 }, { box: [300, 300, 60, 40], size: 36 }];
  const symbols = await S.pageSymbols(planSource, 1, targets);
  assert.deepEqual(symbols, Y.symbolsAround(lops, pdfjs.OPS, lview.transform, targets), "Tag symbols read on the server");
  assert.ok(symbols[0].vectors, "The room tag's box is found around it");
  // Gray pixels: the black block black, the paper white.
  const gray = await S.pageGray(source, 1, [0, 0, 0.25, 0.25], 0.5);
  assert.deepEqual([gray.width, gray.height], [Math.ceil(0.25 * 2592 * 0.5), Math.ceil(0.25 * 1728 * 0.5)]);
  assert.ok(gray.data[Math.round(130 * 0.5) * gray.width + Math.round(200 * 0.5)] < 40 && gray.data[Math.round(20 * 0.5) * gray.width + Math.round(20 * 0.5)] > 240, "Gray pixels: the block dark, the paper white");
}

// A range the store won't give fails the request at once instead of leaving it waiting.
{
  // 3 MB of image-like bytes first, so the page sits past the first megabyte range, as in a real set.
  const big = await PDFDocument.create();
  big.context.register(big.context.stream((await import("node:crypto")).randomBytes(3_000_000)));
  big.addPage([612, 792]).drawText("Late page", { x: 72, y: 700, size: 24, font: await big.embedFont(StandardFonts.Helvetica) });
  const bigBytes = await big.save();
  let calls = 0;
  const broken = { key: "broken", size: bigBytes.length, read: async (b, e) => { if (calls++) throw new Error("The stored file could not be read (403)."); return bigBytes.slice(b, e); } };
  await assert.rejects(Promise.race([S.renderRegion(broken, 1, [0, 0, 1, 1], { size: 200 }), new Promise((_, reject) => setTimeout(() => reject(new Error("still waiting")), 10_000))]), /could not be read \(403\)/);

  // A page of many small images (8 Dec: each Whittier Vol 1 title block paints ~4,500, and a strip asked for 13,406 new
  // canvases, which on Vercel ran the server out of memory): pdf.js's scratch canvases are handed out again, not made anew.
  const P = await import("../lib/server-pdfjs.ts");
  const tiles = await PDFDocument.create(), tilePage = tiles.addPage([2592, 1728]);
  const dot = await tiles.embedPng(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z8DAwMDAAAAMAAH8lCbXAAAAAElFTkSuQmCC", "base64"));
  for (let i = 0; i < 400; i++) tilePage.drawImage(dot, { x: (i % 40) * 60 + 10, y: Math.floor(i / 40) * 60 + 10, width: 40, height: 40 });
  const tileBytes = await tiles.save();
  P.scratchCanvases.made = 0; P.scratchCanvases.reused = 0;
  await S.renderRegion({ key: "tiles", size: tileBytes.length, read: async (b, e) => tileBytes.slice(b, e) }, 1, [0, 0, 1, 1], { size: 1500 });
  assert.ok(P.scratchCanvases.reused >= 300 && P.scratchCanvases.made <= 8, `Scratch canvases handed out again (${P.scratchCanvases.made} made, ${P.scratchCanvases.reused} reused)`);

  // A page is read once to be drawn (9 Dec: reading its drawing steps on their own first made pdf.js read it again to paint
  // and keep both, every image decoded twice; Whittier Vol 1 p92 held 1.6 GB of stamps and ran busy servers out of memory).
  const probe = await P.openServerPdf(tileBytes.length, async (b, e) => tileBytes.slice(b, e));
  const pageKind = Object.getPrototypeOf(await probe.pdf.getPage(1)), ownList = pageKind.getOperatorList;
  await probe.destroy();
  let lists = 0;
  pageKind.getOperatorList = function (...args) { lists++; return ownList.apply(this, args); };
  try {
    const once = await S.renderRegion({ key: "tiles-once", size: tileBytes.length, read: async (b, e) => tileBytes.slice(b, e) }, 1, [0, 0, 1, 1], { size: 600 });
    assert.match(once.image, /^data:image\/jpeg;base64,/);
  } finally { pageKind.getOperatorList = ownList; }
  assert.equal(lists, 0, "Drawing a page doesn't read its drawing steps a second time");

  // A sheet that would run the server out of memory is stopped first (9 Dec: Whittier Vol 2 p154, 1.4 million drawing
  // steps, took each Vercel server it was asked of past 2 GB, and they were killed with every job on them): too big when the
  // sheet itself is (past `steps` drawing steps, or growing the server by `sheetMb`), the server too full otherwise; the page
  // asked after it is drawn.
  const limits = { ...S.memoryLimits };
  // The 400-image sheet above, at 3000 px: long enough for the memory check (every 1 ms here) to look in while it is drawn.
  const heavy = { key: "tiles-guard", size: tileBytes.length, read: async (b, e) => tileBytes.slice(b, e) };
  const drawHeavy = () => S.renderRegion(heavy, 1, [0, 0, 1, 1], { size: 3000 }).catch(error => error);
  Object.assign(S.memoryLimits, limits, { everyMs: 1, steps: 10 });
  const tooMany = await drawHeavy();
  assert.ok(tooMany instanceof S.TooBig && /drawing steps read/.test(tooMany.message), `A sheet past the drawing steps a server can hold is too big (${tooMany})`);
  Object.assign(S.memoryLimits, limits, { everyMs: 1, rssMb: 1 });
  const full = await drawHeavy();
  assert.ok(full instanceof S.ServerFull && !(full instanceof S.TooBig), `A server already past its memory is too full; the sheet isn't too big (${full})`);
  Object.assign(S.memoryLimits, limits, { everyMs: 1, rssMb: 1, sheetMb: -1_000_000 });
  assert.ok(await drawHeavy() instanceof S.TooBig, "A sheet that grew the server by its limit is too big");
  Object.assign(S.memoryLimits, limits);
  assert.match((await S.renderRegion(source, 1, [0, 0, 1, 1], { size: 200 })).image, /^data:image\/jpeg;base64,/, "The page asked after it is drawn");
  assert.ok(!((await drawHeavy()) instanceof Error), "With the real limits, the same sheet is drawn");

  // A job that never settles (its bytes never come) fails as too slow once its time is up, and the page asked after it is
  // drawn (8 Dec on Vercel: requests waited 290 s behind one that never finished).
  const limit = S.jobLimits.ms;
  S.jobLimits.ms = 300;
  const stuck = { key: "stuck", size: bigBytes.length, read: () => new Promise(() => {}) };
  const hanging = S.renderRegion(stuck, 1, [0, 0, 1, 1], { size: 200 });
  const next = S.renderRegion(source, 1, [0, 0, 1, 1], { size: 200 });
  await assert.rejects(hanging, error => error instanceof S.SlowPage && /took over 0.3 s/.test(error.message));
  assert.match((await Promise.race([next, new Promise((_, reject) => setTimeout(() => reject(new Error("still behind the stuck page")), 10_000))])).image, /^data:image\/jpeg;base64,/, "The next page isn't held behind it");
  S.jobLimits.ms = limit;
}

if (process.env.STRUCTOR_CHECK_OCR === "1") {
  const tiles = await S.ocrRow(source, 1, [[0.25, 0.4, 0.4, 0.2]], 2000);
  assert.ok(T.sheetWords(tiles).some(w => w.str === "GYPSUM"), "OCR reads the note");
}
await S.closeServerPages();

// The route: only what it can do, only parts of a page, pictures no bigger than a function's answer allows.
{
  const { POST } = await import("../app/api/project-files/page/route.ts");
  const ask = body => POST(new Request("http://x/api/project-files/page", { method: "POST", body: JSON.stringify(body) }));
  const good = { projectId: "proj0001", docId: "doc00001", page: 3 };
  for (const [bad, why] of [
    [{ ...good, op: "print" }, "an unknown operation"],
    [{ ...good, page: 0, op: "size" }, "page 0"],
    [{ ...good, projectId: "../x", op: "size" }, "a bad project id"],
    [{ ...good, op: "render", box: [0, 0, 1, 1], size: 5000 }, "a picture too big for an answer"],
    [{ ...good, op: "render", box: [0.5, 0, 0.8, 1], size: 1000 }, "a part past the page's edge"],
    [{ ...good, op: "render", box: [0, 0, 1, 1] }, "no size"],
    [{ ...good, op: "render", box: [0, 0, 1, 1], size: 1000, pageSize: 2000 }, "two sizes"],
    [{ ...good, op: "ocr", boxes: Array(9).fill([0, 0, 0.1, 0.1]), size: 2400 }, "more than 8 parts"],
    [{ ...good, op: "row", boxes: [], size: 2400 }, "no parts"],
    [{ ...good, op: "symbols" }, "no tags"],
    [{ ...good, op: "symbols", targets: [{ box: [0, 0, 1], size: 10 }] }, "a tag without a whole box"],
    [{ ...good, op: "symbols", targets: Array(5001).fill({ box: [0, 0, 1, 1], size: 10 }) }, "too many tags"],
    [{ ...good, op: "gray", box: [0, 0, 1, 1] }, "gray without a resolution"],
    [{ ...good, op: "gray", box: [0, 0, 1, 1], pxPerPt: 9 }, "gray finer than 4 pixels a point"],
  ]) assert.equal((await ask(bad)).status, 400, `Refused: ${why}`);
}

// The browser asking: server errors tried again, other refusals at once, never more than PAGE_CALLS_AT_ONCE at a time.
{
  globalThis.localStorage = { getItem: () => null };
  const C = await import("../lib/project-files-client.ts");
  assert.equal(C.pagesOnServer(), true, "On the server unless the browser is set otherwise");
  globalThis.localStorage = { getItem: key => key === "structor-pages" ? "browser" : null };
  assert.equal(C.pagesOnServer(), false, "\"structor-pages\" = \"browser\" draws here");
  delete globalThis.localStorage;
  const doc = { projectId: "p1", id: "d1" };
  let tries = 0;
  const flaky = async () => (++tries < 3 ? new Response("busy", { status: 503 }) : Response.json({ width: 1, height: 2 }));
  assert.deepEqual(await C.askPageServer(doc, 1, "size", {}, [0, 0, 0], flaky), { width: 1, height: 2 });
  assert.equal(tries, 3, "Asked again after each server error");
  let refused = 0;
  await assert.rejects(C.askPageServer(doc, 1, "size", {}, [0, 0, 0], async () => { refused++; return Response.json({ error: "No such document." }, { status: 404 }); }), /No such document/);
  assert.equal(refused, 1, "A refusal isn't asked again");
  let open = 0, most = 0;
  const slow = async (_url, init) => { most = Math.max(most, ++open); await new Promise(r => setTimeout(r, 5)); open--; return Response.json(JSON.parse(init.body)); };
  const answers = await Promise.all(Array.from({ length: 11 }, (_, i) => C.askPageServer(doc, i + 1, "words", {}, [], slow)));
  assert.equal(most, C.PAGE_CALLS_AT_ONCE, "Never more page requests at once than the limit");
  // A page the server gave up on as too slow (422): asked once more on the server, then it fails; never drawn here.
  let slowAsked = 0;
  const tooSlow = async () => { slowAsked++; return Response.json({ error: "Page 7 was too slow to draw on the server.", drawHere: true }, { status: 422 }); };
  const failed = await C.askPageServer(doc, 7, "render", {}, [0, 0, 0], tooSlow).catch(error => error);
  assert.ok(failed instanceof Error && /too slow/.test(failed.message) && slowAsked === 2, "A slow page is asked once more, then fails");
  let slowOnce = 0;
  assert.deepEqual(await C.askPageServer(doc, 7, "render", {}, [0, 0, 0], async () => (++slowOnce === 1 ? Response.json({ error: "too slow", drawHere: true }, { status: 422 }) : Response.json({ image: "x" }))), { image: "x" }, "Another instance may draw it");
  // A sheet too big for any server (9 Dec: Whittier Vol 2 p154 ran each server asked out of memory): not asked again, and
  // marked so the title reader counts it as tried, not failed.
  let bigAsked = 0;
  const tooBig = await C.askPageServer(doc, 8, "render", {}, [0, 0, 0], async () => { bigAsked++; return Response.json({ error: "Page 8 is too big to draw on the server.", tooBig: true }, { status: 422 }); }).catch(error => error);
  assert.ok(tooBig instanceof Error && /too big/.test(tooBig.message) && bigAsked === 1 && C.isTooBig(tooBig), "A too-big sheet is asked once");
  assert.equal(C.isTooBig(failed), false, "A slow page isn't a too-big one");

  // A drawing that never comes back (6 and 8 Dec, live: requests hung on Vercel until the function's 290 s): the browser
  // stops waiting and asks the server again. Nothing is drawn in this tab, and later drawings still go to the server
  // (8 Dec: the 6 Dec rule, draw everything here for ten minutes, ran Marcel's tab out of memory).
  C.pageServerLimits.drawMs = 50;
  let hung = 0;
  const never = async (_url, init) => { hung++; return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal.reason))); };
  const stalled = await C.askPageServer(doc, 9, "render", {}, [0, 0, 0], never).catch(error => error);
  assert.ok(stalled instanceof Error && /took over/.test(stalled.message) && hung === 4, "No answer in time: asked again on the server after each wait, then it fails");
  assert.equal(C.drawingOnServer(), true, "Drawing stays on the server after a page that didn't come back");
  let late = 0;
  const thenAnswers = async (_url, init) => (++late === 1 ? never(_url, init) : Response.json({ image: "y" }));
  assert.deepEqual(await C.askPageServer(doc, 10, "ocr", {}, [0, 0, 0], thenAnswers), { image: "y" }, "A request that hung is answered when asked again");
  assert.deepEqual(await C.askPageServer(doc, 10, "size", {}, [], async () => Response.json({ width: 1, height: 1 })), { width: 1, height: 1 }, "Word boxes and sizes still come from the server");
  assert.deepEqual(answers.map(a => [a.page, a.op, a.projectId, a.docId]), Array.from({ length: 11 }, (_, i) => [i + 1, "words", "p1", "d1"]), "Every request answered, each with its own page");
}

console.log("server pages: ok");

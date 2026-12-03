// Every line the contractor's memory gives a trade, checked against the project on every scan (Danial, 24 Nov: "it
// should be in memory so it is compared and looked for in every scan for the respective trade, and extract matching
// information"): which lines are looked for, on which pages, what the AI may answer, and what reaches the bid form.
// Made-up lines and pages only.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const K = await import("../lib/memory-check.ts");
const { EXTRA_JOBS } = await import("../lib/ai-jobs-more.ts");

const entry = (o) => ({ id: o.text, kind: "example", status: "approved", origin: "import", projectId: null, trades: ["09 29 00", "drywall"], section: null, detail: "", seen: 1, events: ["import:x"], source: {}, history: [], version: 1, createdAt: "", createdBy: "", updatedAt: "", updatedBy: "", ...o });
const dw = { code: "09 29 00", name: "Drywall" };

// ── The trade's lines ──
const entries = [
  entry({ text: "Provide Level 4 finish at gypsum board exposed to view." }),
  entry({ text: "Provide level 4 finish at gypsum board exposed to view" }),
  entry({ text: "Comply with specified R-values for batt insulation in partitions.", detail: 'Under "Insulation"' }),
  entry({ text: "Receiving and installation of materials furnished by others, including the following:", detail: "Access doors and frames; Toilet accessories." }),
  entry({ text: "Install FRP wall panels at janitor closets." }),
  entry({ text: "Furnish and install FRP wall panels at the janitor closets" }),
  entry({ text: "- At wall corner guards", detail: 'Under "Wood or sheet metal in-wall blocking, including but not limited to the following:"' }),
  entry({ text: "- At parapet", detail: 'Under "Wood or sheet metal in-wall blocking, including but not limited to the following:"' }),
  entry({ text: "Drywall doesn't carry: Painting.", kind: "rule" }),
  entry({ text: "A proposal not approved yet.", status: "proposed" }),
  entry({ text: "Paint all gypsum board.", trades: ["09 91 23", "painting"] }),
  entry({ text: "A correction, not an import.", origin: "correction" }),
];
const lines = K.tradeLines(entries, dw, "p1");
assert.deepEqual(lines.map(l => [l.id, l.text, l.detail]), [
  ["L1", "Provide Level 4 finish at gypsum board exposed to view.", ""],
  ["L2", "Comply with specified R-values for batt insulation in partitions.", 'On the bid form under "Insulation"'],
  ["L3", "Receiving and installation of materials furnished by others, including the following:", "Access doors and frames; Toilet accessories."],
  ["L4", "Install FRP wall panels at janitor closets.", ""],
  ["L5", "Wood or sheet metal in-wall blocking, including but not limited to the following: At wall corner guards", ""],
  ["L6", "Wood or sheet metal in-wall blocking, including but not limited to the following: At parapet", ""],
], "The trade's approved scope lines from its bid forms and checklists, each once (two forms wording the same work count once); a bullet reads with its heading, another line keeps it as context; a lead-in keeps its items; not its exclusions, another trade's, a proposal or a correction");

// ── Which pages each line is looked for on ──
const page = (document, page, text, where, sheet = null) => ({ document, page, text, where, sheet });
const pages = [
  page("Manual.pdf", 440, "3.6 FINISHING. B. Level 4: At panel surfaces that will be exposed to view unless otherwise indicated. Gypsum board finish levels.", "09 29 00"),
  page("Manual.pdf", 441, "2.4 INSULATION. Batt insulation in partitions: R-13 minimum thermal resistance, R-values as specified for sound attenuation.", "09 29 00"),
  page("Manual.pdf", 442, "2.5 ACCESS DOORS AND FRAMES furnished under Section 08 31 13 and installed in gypsum board partitions; toilet accessories installed by the drywall installer.", "09 29 00"),
  page("Drawings.pdf", 12, "GENERAL NOTES: PROVIDE LEVEL 5 FINISH AT LOBBY WALLS. GYPSUM BOARD EXPOSED TO VIEW.", "A-501", "A-501"),
];
const frp = { text: "Install FRP wall panels at janitor closets and showers", source: "06 64 00", cites: ["Manual.pdf#300"] };
const level = { text: "Tape and finish gypsum board joints to Level 4", source: "09 29 00 · §3.6", cites: ["Manual.pdf#440"] };
const plan = K.planLineCheck(lines.slice(0, 4), pages, [frp, level]);
assert.deepEqual([plan.covered, plan.checked, plan.unplaced.map(l => l.id)], [1, 3, []], "A line the reading already wrote isn't checked again");
assert.deepEqual(plan.requests.map(r => [r.document, r.pages.map(p => p.page), r.lines.map(l => l.id), r.existing]), [
  ["Drawings.pdf", [12], ["L1"], []],
  ["Manual.pdf", [440, 441, 442], ["L1", "L2", "L3"], ["Tape and finish gypsum board joints to Level 4"]],
], "Each line goes with the pages sharing most of its words (at most two); each file's pages are sent together with the lines pointing at them and what the bid form already has from them");
// The rarer shared word decides: "R-values" (one word) is on one page, "gypsum" and "board" on most.
const ranked = K.planLineCheck([{ id: "R", text: "Comply with specified R-values at gypsum board partitions", detail: "" }],
  [page("M.pdf", 1, "gypsum board partitions gypsum board", "09 29 00"), page("M.pdf", 2, "gypsum board partitions", "09 29 00"), page("M.pdf", 3, "gypsum board partitions", "09 29 00"), page("M.pdf", 9, "Insulation R-value R-13 in partitions", "07 21 00")], []);
assert.deepEqual(ranked.requests.flatMap(r => r.pages.map(p => p.page)), [1, 9], "Pages ranked by their rarer shared words");
// A bullet is looked for by its own item: the heading's words ("receive, unload, catalogue, store") are on every
// installed product's pages, so they only break ties. Plurals count as one word; a page about the item says it often.
const R = 'Under "Receive, Unload, Catalogue, Store, and Install Only the following items"';
const bullets = K.tradeLines([entry({ text: "- Toilet accessories", detail: R }), entry({ text: "- Markerboards, tackboards", detail: R }), entry({ text: "- Wood doors", detail: R })], dw, "p1");
assert.deepEqual(bullets.map(l => [l.text, l.focus]), [
  ["Receive, Unload, Catalogue, Store, and Install Only the following items: Toilet accessories", "Toilet accessories"],
  ["Receive, Unload, Catalogue, Store, and Install Only the following items: Markerboards, tackboards", "Markerboards, tackboards"],
  ["Receive, Unload, Catalogue, Store, and Install Only the following items: Wood doors", "Wood doors"],
], "A bullet reads with its heading and is looked for by its item");
const product = [
  page("M.pdf", 700, "Door hardware: receive, unload, catalogue and store hardware; wood door and hollow metal door hardware sets.", "08 71 00"),
  page("M.pdf", 719, "FLUSH WOOD DOORS. Wood doors, five-ply. Factory-finished wood doors. Install wood doors per WDMA.", "08 14 16"),
  page("M.pdf", 1049, "VISUAL DISPLAY UNITS. Porcelain-enamel markerboard; vinyl-fabric tackboard.", "10 11 00"),
  page("M.pdf", 1089, "TOILET ACCESSORIES. Grab bars, mirrors and toilet accessories; install accessories plumb and level.", "10 28 00"),
];
const pagesOf = focus => K.planLineCheck(bullets.filter(l => l.focus === focus), product, []).requests.flatMap(r => r.pages.map(p => p.page));
assert.deepEqual([pagesOf("Toilet accessories"), pagesOf("Markerboards, tackboards"), pagesOf("Wood doors")], [[1089], [1049], [700, 719]],
  "Each item on its own pages (markerboards on the markerboard page), not only on the hardware page that shares the heading's words");
const none = K.planLineCheck([{ id: "L9", text: "Provide seismic bracing for ceiling grids.", detail: "" }], pages, []);
assert.deepEqual([none.requests.length, none.unplaced.map(l => l.id)], [0, ["L9"]], "A line no page mentions costs no AI request: nothing on this project calls for it");
// Five pages a request at most, 40 lines at most.
const many = Array.from({ length: 7 }, (_, i) => page("Manual.pdf", i + 1, "gypsum board level finish partitions insulation", "09 29 00"));
const manyLines = Array.from({ length: 45 }, (_, i) => ({ id: `L${i + 1}`, text: `Gypsum board partitions with level finish ${i}`, detail: "" }));
const big = K.planLineCheck(manyLines, many, []);
assert(big.requests.every(r => r.pages.length <= K.CHECK_LIMITS.pages && r.lines.length <= K.CHECK_LIMITS.lines) && big.requests.length === 2, "Within a request's limits");

// ── The AI request ──
const job = EXTRA_JOBS["memory-check"];
assert.ok(job, "The AI route knows the job");
const input = job.parse({ trade: "Drywall", code: "09 29 00", document: "Manual.pdf", pages: plan.requests[1].pages, lines: plan.requests[1].lines, existing: plan.requests[1].existing });
assert.throws(() => job.parse({ trade: "Drywall", document: "x", pages: [], lines: lines }), /Send 1 to 5 pages/);
assert.throws(() => job.parse({ trade: "Drywall", document: "x", pages: pages.slice(0, 1), lines: [] }), /Send 1 to 40 lines/);
const [system, user] = job.messages(input);
assert(system.content.includes("Which trade carries the work comes from the contractor's line, not from the pages") && system.content.includes("a line setting a requirement")
  && system.content.includes("Never write a line, a value or a product the pages don't support") && system.content.includes("a line already on the bid form covers the same work")
  && user.content.includes("L2. Comply with specified R-values") && user.content.includes("[[page 441]] 09 29 00") && user.content.includes("Already on this bid form from these pages (don't write this work again):\n- Tape and finish gypsum board joints to Level 4"),
  "The AI is told to write only what the pages support and the bid form doesn't have, and gets the lines, the pages and what the form has");
const screened = job.screen({ found: [
  { line: "L1", title: "Provide Level 4 finish at gypsum board exposed to view.", detail: "", page: 440, quote: "Level 4: At panel surfaces that will be exposed to view unless otherwise indicated." },
  { line: "L2", title: "Provide R-13 batt insulation in partitions.", detail: "R-13 minimum.", page: 441, quote: "R-30 minimum thermal resistance for all walls in the building" },
  { line: "L77", title: "A line it wasn't asked about.", page: 440, quote: "Level 4: At panel surfaces that will be exposed to view" },
  { line: "L3", title: "Install access doors and frames furnished by others in gypsum board partitions.", detail: "", page: 442, quote: "ACCESS DOORS AND FRAMES furnished under Section 08 31 13 and installed in gypsum board partitions" },
] }, input);
assert.deepEqual([screened.found.map(f => [f.line, f.page]), screened.dropped.map(d => d.what)], [[["L1", 440], ["L3", 442]], ["Provide R-13 batt insulation in partitions."]],
  "Only answers whose quote is printed on the cited page, for lines it was asked about");

// ── What reaches the bid form ──
const drafts = K.lineCheckDrafts([
  { request: plan.requests[0], found: [{ line: "L1", title: "Provide Level 5 finish at lobby walls.", detail: "", page: 12, quote: "PROVIDE LEVEL 5 FINISH AT LOBBY WALLS" }] },
  { request: plan.requests[1], found: [...screened.found, { line: "L1", title: "Provide Level 4 finish again.", detail: "", page: 440, quote: "x" }] },
], "dw", [frp]);
assert.deepEqual(drafts.map(d => [d.key, d.title, d.source, d.citations[0].page, d.citations[0].sheet]), [
  ["memory-L1", "Provide Level 5 finish at lobby walls.", "A-501 · your bid forms", 12, "A-501"],
  ["memory-L3", "Install access doors and frames furnished by others in gypsum board partitions.", "09 29 00 · your bid forms", 442, null],
], "Each line once, its first answer, keyed by the line; written as this project's pages say it, citing the page and where it is");
assert.deepEqual(K.lineCheckDrafts([{ request: plan.requests[1], found: [{ line: "L4", title: "Install FRP wall panels at janitor closets.", detail: "", page: 440, quote: "q" }] }], "dw", [frp]), [],
  "Nothing the reading already wrote");

// ── The lines a trade's own pages don't settle, looked for on the rest of the project (Danial, 1 Dec) ──
{
  const page = (document, n, where, text) => ({ document, page: n, text, where, sheet: null });
  const own = [page("Manual.pdf", 41, "09 21 16", "x")], some = [own[0], page("Manual.pdf", 70, "07 21 00", "y"), page("Manual.pdf", 41, "09 21 16", "same page, another copy")];
  assert.deepEqual(K.otherPages(some, own).map(p => p.page), [70], "The project's pages the trade didn't read");
  // The trade's own part of the work: Division 01 and the building's sections and sheets for a building trade. A sheet the
  // register reads as "Other" goes by its number (2626's civil set, C-001…).
  const sheet = (n, number, discipline) => ({ document: "Drawings.pdf", page: n, text: "t", where: number, sheet: number, discipline });
  const mixed = [page("Manual.pdf", 5, "01 81 13", "g"), page("Manual.pdf", 80, "26 05 44", "e"), page("Manual.pdf", 90, "32 17 13", "s"), page("Manual.pdf", 70, "07 21 00", "y"),
    sheet(1, "C-001", "Other"), sheet(2, "E-101", "Electrical"), sheet(3, "A-501", "Architectural"), sheet(4, "ID-013", "Other"), sheet(5, "CS0001", "Other"), sheet(6, "L-100", "Landscape"), sheet(7, "M-201", "Other")];
  assert.deepEqual(K.otherPages(mixed, own, "09 21 16").map(p => p.where), ["01 81 13", "07 21 00", "A-501", "ID-013", "CS0001"], "Drywall's lines go to Division 01, the building's sections and its sheets; not electrical, site, civil or mechanical ones");
  assert.deepEqual(K.otherPages(mixed, own, "26 05 00").map(p => p.where), ["01 81 13", "26 05 44", "E-101", "M-201"], "An electrical trade's go to Division 01 and the services' sections and sheets");
  const lines = [{ id: "L1", text: "a" }, { id: "L2", text: "b" }, { id: "L3", text: "c" }, { id: "L4", text: "d" }];
  assert.deepEqual(K.linesLeft(lines, { unplaced: [lines[0]], pagesOf: new Map([["L2", own], ["L3", own]]) }, new Set(["L3"])).map(l => l.id), ["L1", "L2"],
    "Left: a line on none of the trade's pages, and one checked there and not found; not one found, nor one already written");

  const F = await import("../lib/project-files.ts");
  const { readTradeScope } = await import("../lib/scope-reading.ts");
  const at = "2026-12-01T12:00:00.000Z";
  const manual = { id: "man", projectId: "p", name: "Manual.pdf", category: "Specifications", kind: "manual", series: "man", revision: 1, size: 1, pageCount: 80, uploadedAt: at, sourcePath: "", sourceUrl: "", textChunk: 100, textChunks: 1, sheets: [],
    sections: [{ section: "09 21 16", title: "Gypsum Board Assemblies", first: 40, last: 42 }, { section: "07 21 00", title: "Thermal Insulation", first: 70, last: 71 }] };
  const text = {
    40: "SECTION 092116 GYPSUM BOARD ASSEMBLIES\nPART 1 GENERAL\n1.1 SECTION INCLUDES\nA. Gypsum wallboard.\nB. Acoustic insulation in interior stud walls.\nC. Joint treatment.",
    41: "PART 3 EXECUTION\n3.1 INSTALLATION\nA. Finish levels: Level 4 at gypsum board exposed to view.\nB. Install acoustic insulation in interior stud partitions.",
    42: "3.2 CLEANING\nA. Remove debris daily.\nEND OF SECTION 092116",
    70: "SECTION 072100 THERMAL INSULATION\n1.1 SECTION INCLUDES\nA. Batt insulation in exterior stud walls and ceilings.\nPART 2 PRODUCTS\n2.1 MATERIALS\nA. Batt insulation in exterior stud walls: mineral wool, R-21.",
    71: "PART 3 EXECUTION\n3.1 INSTALLATION\nA. Install batts tight in the stud cavities.\nEND OF SECTION 072100",
  };
  // The project's pages: the manual's, and sheets of a drawing set the reading doesn't open (a civil one too, never searched).
  const pool = [...Object.entries(text).map(([n, t]) => ({ document: "Manual.pdf", page: Number(n), text: t, where: Number(n) >= 70 ? "07 21 00" : "09 21 16", sheet: null, documentPages: 80 })),
    { document: "Drawings.pdf", page: 12, text: "ID-605 STONE FINISH DETAILS\n1. PROVIDE CEMENT BOARD IN LIEU OF GYPSUM BOARD BEHIND ST-3 STONE FINISH", where: "ID-605", sheet: "ID-605", discipline: "Other", documentPages: 40 },
    { document: "Civil.pdf", page: 3, text: "C-301 GRADING PLAN\nCEMENT BOARD SIDEWALK FORMS AT THE STONE PLAZA", where: "C-301", sheet: "C-301", discipline: "Other", documentPages: 30 }];
  const memoryLines = [{ id: "L1", text: "Furnish and install batt insulation at exterior stud walls", detail: "" }, { id: "L2", text: "Provide a Level 4 finish at gypsum board exposed to view", detail: "" },
    { id: "L3", text: "Provide cement board behind stone finishes", detail: "" }];
  const check = EXTRA_JOBS["memory-check"], paragraphsJob = EXTRA_JOBS["spec-paragraphs"];
  const asked = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("/api/project-files/text")) return Response.json(Object.entries(text).map(([n, t]) => ({ page: Number(n), text: t })));
    const body = JSON.parse(init.body);
    if (body.job === "spec-paragraphs") {
      const parsed = paragraphsJob.parse(body.input);
      return Response.json({ model: "test", ...paragraphsJob.screen({ lines: [{ title: "Furnish and install gypsum wallboard.", paragraphs: [parsed.paragraphs[0].p] }], none: parsed.paragraphs.slice(1).map(x => x.p) }, parsed) });
    }
    if (body.job === "memory-check") {
      const parsed = check.parse(body.input);
      asked.push(parsed.pages.map(p => p.page));
      // The insulation line is on 07 21 00's page only; the finish line on the trade's own.
      const found = [];
      if (parsed.pages.some(p => p.page === 70) && parsed.lines.some(l => l.id === "L1")) found.push({ line: "L1", title: "Furnish and install batt insulation at exterior stud walls.", detail: "Mineral wool, R-21.", page: 70, quote: "Batt insulation in exterior stud walls: mineral wool, R-21" });
      if (parsed.pages.some(p => p.page === 41) && parsed.lines.some(l => l.id === "L2")) found.push({ line: "L2", title: "Provide a Level 4 finish at gypsum board exposed to view.", detail: "", page: 41, quote: "Level 4 at gypsum board exposed to view" });
      if (parsed.document === "Drawings.pdf" && parsed.lines.some(l => l.id === "L3")) found.push({ line: "L3", title: "Provide cement board behind the ST-3 stone finish.", detail: "In lieu of gypsum board, ID-605.", page: 12, quote: "PROVIDE CEMENT BOARD IN LIEU OF GYPSUM BOARD BEHIND ST-3 STONE FINISH" });
      if (parsed.document === "Civil.pdf") found.push({ line: parsed.lines[0].id, title: "Never asked: the civil set isn't the building's.", detail: "", page: 3, quote: "CEMENT BOARD SIDEWALK FORMS AT THE STONE PLAZA" });
      return Response.json({ model: "test", ...check.screen({ found }, parsed) });
    }
    return Response.json({ error: `No answer for ${body.job}.` }, { status: 500 });
  };
  const read = projectPages => readTradeScope({ pkg: { id: "drywall", name: "Drywall", code: "09 21 16" }, sections: F.specificationSections([manual]).filter(s => s.section === "09 21 16"), sheets: [], memoryLines, ...(projectPages ? { projectPages } : {}), signal: new AbortController().signal, onProgress: () => {}, addFlipPages: () => null });

  const wide = await read(async () => pool);
  assert.deepEqual(asked.map(String).sort(), ["12", "40,41", "70,71"], "First the trade's own pages that share a line's words; then, for what they didn't settle, the project's other pages: never the civil sheet");
  assert.deepEqual(wide.input.drafts.filter(d => d.source.endsWith("your bid forms")).map(d => [d.title, d.source, d.citations[0].document, d.citations[0].page]),
    [["Provide a Level 4 finish at gypsum board exposed to view.", "09 21 16 · your bid forms", "Manual.pdf", 41],
     ["Provide cement board behind the ST-3 stone finish.", "ID-605 · your bid forms", "Drawings.pdf", 12],
     ["Furnish and install batt insulation at exterior stud walls.", "07 21 00 · your bid forms", "Manual.pdf", 70]],
    "The insulation line found on 07 21 00's page and the cement board line on a sheet this trade doesn't read cite those pages");
  assert.deepEqual(wide.input.documents.find(d => d.name === "Drawings.pdf"), { name: "Drawings.pdf", pages: 40 }, "The sheet's file joins the run's documents, with its page count");
  assert(!wide.input.documents.some(d => d.name === "Civil.pdf"), "Never the civil set's");
  // One run holds both rounds' lines, and a run refuses two findings with one key (it failed on 2626, 1 Dec: both rounds
  // numbered their lines from 1). Recorded here as the app records it.
  assert.equal(new Set(wide.input.drafts.map(d => d.key)).size, wide.input.drafts.length, "Every finding of the reading has its own key");
  const E = await import("../lib/extraction.ts"), R = await import("../lib/procurement.ts");
  const procurement = { ...R.EMPTY_PROCUREMENT ?? { packages: [] }, packages: [{ id: "drywall", name: "Drywall", code: "09 21 16", division: "09", owner: "", due: "" }] };
  assert.doesNotThrow(() => E.recordRun({ runs: [], drafts: [] }, procurement, wide.input), "The reading is recorded");
  assert.match(wide.dropped.find(d => d.what === "Your bid-form lines").reason, /3 lines from your bid forms and scope checklists checked against this project's documents: 0 already written, 1 found on the pages this trade read and added with their quotes, 2 found elsewhere in the project and added, 0 not called for in the project's documents\./);

  // The app's readings leave the rest of the project alone for now (Danial, 3 Dec: one real line and four of other trades' work
  // on 2626 Drywall); the round above runs only when a caller passes the project's pages.
  const { SEARCH_REST_OF_PROJECT } = await import("../lib/project-pages-client.ts");
  assert.equal(SEARCH_REST_OF_PROJECT, false, "The wider search is switched off until it is measured on another trade or project");

  asked.length = 0;
  const narrow = await read(null);
  assert.deepEqual(asked, [[40, 41]], "Without the project's pages, only the trade's own, as before");
  assert.match(narrow.dropped.find(d => d.what === "Your bid-form lines").reason, /checked against the pages read: 0 already written, 1 found on the pages this trade read and added with their quotes, 2 not called for on these pages \(1 of them on no page at all\)\./);
  assert.deepEqual(narrow.input.documents.map(d => d.name), ["Manual.pdf"]);
}

console.log("Memory check: the trade's lines from its bid forms and checklists, the pages each is looked for on (no AI for a line no page mentions), the AI's request and what it may answer (only what a cited page prints), the lines that reach the bid form, and the lines a trade's own pages don't settle looked for on the rest of the project.");

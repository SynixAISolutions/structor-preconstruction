// A specification section read paragraph by paragraph (lib/spec-paragraphs; Danial, 30 Nov: the same Drywall sections gave
// 87, 95 and 82 lines in three runs): how a section's text is split, what a request carries, what the AI must answer,
// what reaches the bid form, and the second ask of paragraphs an answer left undecided. Made-up pages only.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const S = await import("../lib/spec-paragraphs.ts");
const { EXTRA_JOBS } = await import("../lib/ai-jobs-more.ts");

const head = n => `Studio North Architects 100 Main Street\nSpringfield, ST\nBid Set – 1/2/2026\nGYPSUM BOARD ASSEMBLIES 092116 - ${n}`;
const pages = [
  { page: 40, text: `${head(1)}\nB. Clean up the end of the section before.\nEND OF SECTION 092000\nSECTION 092116\nGYPSUM BOARD ASSEMBLIES\nPART 1 GENERAL\n1.1 SECTION INCLUDES\nA. Gypsum wallboard.\nB. Acoustic insulation.\n1.2 SUBMITTALS\nA. Product Data:\n1. Provide data on gypsum board and accessories.\nB. Shop Drawings: Indicate special details at fire-rated and acoustic\nassemblies.` },
  { page: 41, text: `${head(2)}\nPART 2 PRODUCTS\n2.1 BOARD MATERIALS\nA. Gypsum Wallboard: Paper-faced gypsum panels; sizes to minimize joints.\n1. Thickness: As indicated on drawings.\n2. Mold Resistance: Score of 10 when tested; required wherever board is\ninstalled before the building is enclosed.\nB. Shaftwall Board: Type X; 1 inch thick by 24 inches wide.\n1. Thickness: As indicated on drawings.` },
  { page: 42, text: `${head(3)}\na. Edges: Beveled.\n2.2 ACCESSORIES\nA. Acoustic Sealant: Acrylic latex; set to a minimum depth of\n1.5 inches at partition heads.\nPART 3 EXECUTION\n3.1 EXAMINATION\nVerify that framing is ready to receive the work.\n3.2 JOINT TREATMENT\nA. Finish gypsum board to Level 4 unless indicated otherwise.\nEND OF SECTION 092116\nSECTION 092216\nNON-STRUCTURAL METAL FRAMING` },
];

// ── The page furniture ──
const furniture = S.pageFurniture(pages);
assert.ok(furniture.has("studio north architects # main street") && furniture.has("gypsum board assemblies # - #"), "the lines at the top of every page are furniture, page number aside");
assert.ok(![...furniture].some(l => /thickness/.test(l)), "a requirement repeated in the body is never furniture");

// ── The paragraphs ──
const paragraphs = S.specParagraphs(pages, furniture, "09 21 16");
assert.deepEqual(paragraphs.map(p => p.ref), ["1.1.A", "1.1.B", "1.2.A", "1.2.B", "2.1.A", "2.1.B", "2.2.A", "3.1", "3.2.A"], "lettered paragraphs under their articles; an article with unlettered text is one paragraph; the section before and after are left out");
const shaft = paragraphs.find(p => p.ref === "2.1.B");
assert.equal(shaft.text, "B. Shaftwall Board: Type X; 1 inch thick by 24 inches wide.\n1. Thickness: As indicated on drawings.\na. Edges: Beveled.", "a paragraph keeps its items, onto the next page, without the next page's header");
assert.equal(shaft.page, 41);
assert.equal(shaft.heading, "2.1 BOARD MATERIALS");
assert.match(paragraphs.find(p => p.ref === "2.2.A").text, /minimum depth of\n1\.5 inches at partition heads/, "a wrapped line starting with a number isn't an article");
assert.equal(paragraphs.find(p => p.ref === "1.2.B").quote, "B. Shop Drawings: Indicate special details at fire-rated and acoustic assemblies.", "the quote is the paragraph's first words on its own page");
assert.ok(paragraphs.every(p => !/Studio North|END OF SECTION|SECTION 0922/.test(p.text)));
assert.deepEqual(S.specParagraphs([{ page: 1, text: "SCANNED PAGE WITH NO NUMBERING\nSome words of a scan." }]), [], "a section with no numbered paragraphs gives none: it is read as before");

// ── Requests ──
const many = Array.from({ length: 130 }, (_, i) => ({ ...paragraphs[0], ref: `3.${i}.A`, text: "x".repeat(100) }));
assert.deepEqual(S.paragraphBatches(many).map(b => b.length), [60, 60, 10], "a whole section a request, up to 60 paragraphs");
assert.deepEqual(S.paragraphBatches(Array.from({ length: 6 }, () => ({ text: "y".repeat(9_000) }))).map(b => b.length), [2, 2, 2], "and 24,000 characters");

// ── The request ──
const job = EXTRA_JOBS["spec-paragraphs"];
const sent = paragraphs.map((p, i) => ({ ...p, p: `P${i + 1}` }));
const input = job.parse({ pkg: { id: "drywall", name: "Drywall", code: "09 21 16" }, document: "Manual.pdf", section: { section: "09 21 16", title: "GYPSUM BOARD ASSEMBLIES" }, paragraphs: sent, memory: "This contractor's memory: rules.\n- Drywall carries: acoustic sealant." });
const [system, user] = job.messages(input);
assert.match(system.content, /Decide every paragraph for this trade/);
assert.match(system.content, /Every paragraph id appears in one line's paragraphs or in "none"/);
assert.match(system.content, /installation instructions, tolerances, standards and means and methods that add no work/);
assert.match(system.content, /Never write work, a product or a value the paragraphs don't state/);
assert.match(user.content, /## 2\.1 BOARD MATERIALS\nP5 \[2\.1\.A\] A\. Gypsum Wallboard: Paper-faced/, "each paragraph under its article, with its id and number");
assert.match(user.content, /Drywall carries: acoustic sealant/, "the trade's memory");
assert.throws(() => job.parse({ ...input, paragraphs: [] }), /Send 1 to 60 paragraphs/);
assert.throws(() => job.parse({ ...input, paragraphs: [{ ...sent[0], quote: "words that are not in the paragraph" }] }), /its first words/, "a quote must be the paragraph's own words");

// ── What reaches the bid form ──
const answer = job.screen({
  lines: [
    { title: "Furnish and install shaftwall board, Type X, 1 inch thick.", detail: "Beveled edges.", paragraphs: ["P6"] },
    { title: "Provide product data and shop drawings.", detail: "", paragraphs: ["P3", "P4", "P99"] },
    { title: "Install mold-resistant board where board goes up before enclosure.", detail: "", paragraphs: ["P5"] },
    { title: "Paint the walls.", detail: "", paragraphs: ["P42"] },
  ],
  none: ["P1", "P2", "P8"],
}, input);
assert.deepEqual(answer.drafts.map(d => [d.title.split(" ").slice(0, 4).join(" "), d.source, d.citations.map(c => `p${c.page}`).join(" ")]), [
  ["Furnish and install shaftwall", "09 21 16 · §2.1.B", "p41"],
  ["Provide product data and", "09 21 16 · §1.2.A", "p40 p40"],
  ["Install mold-resistant board where", "09 21 16 · §2.1.A", "p41"],
], "each line cites the paragraphs it was written from, in their own words");
assert.ok(answer.drafts.every(d => d.citations.every(c => c.document === "Manual.pdf" && c.sheet === null)));
assert.equal(answer.drafts[0].citations[0].quote, shaft.quote);
assert.deepEqual(answer.dropped.map(d => d.what), ["Paint the walls."], "a line naming no paragraph that was sent is dropped");
assert.deepEqual(answer.undecided, ["P7", "P9"], "paragraphs neither written from nor set aside are undecided");
assert.equal(new Set(answer.drafts.map(d => d.key)).size, answer.drafts.length);

// ── Asking again (lib/spec-paragraphs-client) ──
{
  const asked = [];
  globalThis.fetch = async (_url, init) => {
    const { input: sentInput } = JSON.parse(init.body);
    asked.push(sentInput.paragraphs.map(p => p.ref));
    const parsed = job.parse(sentInput);
    // The first answer leaves the last two paragraphs undecided; asked again, it sets them aside.
    const output = asked.length === 1 ? { lines: [{ title: "Furnish and install gypsum wallboard.", paragraphs: ["P5"] }], none: parsed.paragraphs.slice(0, -2).filter(p => p.p !== "P5").map(p => p.p) } : { lines: [], none: parsed.paragraphs.map(p => p.p) };
    return new Response(JSON.stringify({ model: "test", ...job.screen(output, parsed) }), { status: 200 });
  };
  const { readSpecParagraphs } = await import("../lib/spec-paragraphs-client.ts");
  const progress = [];
  const run = await readSpecParagraphs({ pkg: { id: "drywall", name: "Drywall", code: "09 21 16" }, document: { name: "Manual.pdf", pages: 900 }, sections: [{ section: "09 21 16", title: "GYPSUM BOARD ASSEMBLIES", paragraphs }], onProgress: (done, total) => progress.push(`${done}/${total}`) });
  assert.deepEqual(asked, [paragraphs.map(p => p.ref), ["3.1", "3.2.A"]], "the undecided paragraphs are asked once more, on their own");
  assert.deepEqual(progress, ["0/1", "1/2", "2/2"], "the second ask adds to the parts");
  assert.deepEqual(run.input.drafts.map(d => d.title), ["Furnish and install gypsum wallboard."]);
  assert.ok(!run.dropped.some(d => /specification paragraph/.test(d.what)), "nothing is left undecided");
  assert.equal(run.input.engine.model, "test");
}

// ── A trade's reading (lib/scope-reading): numbered sections paragraph by paragraph, the rest as before ──
{
  const F = await import("../lib/project-files.ts");
  const J = await import("../lib/ai-jobs.ts");
  const { readTradeScope } = await import("../lib/scope-reading.ts");
  const at = "2026-11-30T12:00:00.000Z";
  const manual = { id: "man", projectId: "p", name: "Manual.pdf", category: "Specifications", kind: "manual", series: "man", revision: 1, size: 1, pageCount: 60, uploadedAt: at, sourcePath: "", sourceUrl: "", textChunk: 100, textChunks: 1, sheets: [],
    sections: [{ section: "09 21 16", title: "Gypsum Board Assemblies", first: 40, last: 42 }, { section: "09 22 16", title: "Non-Structural Metal Framing", first: 43, last: 44 }] };
  // 09 22 16 is printed without paragraph numbers, like a scan: read a few pages at a time, its findings merged into lines.
  const text = { ...Object.fromEntries(pages.map(p => [p.page, p.text])), 43: "SECTION 09 22 16 - NON-STRUCTURAL METAL FRAMING\nMetal studs at all interior partitions, 20 gauge minimum.", 44: "Deflection track at the head of every partition.\nEND OF SECTION 09 22 16" };
  const sentJobs = [];
  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (href.startsWith("/api/project-files/text")) return Response.json(Object.entries(text).map(([page, t]) => ({ page: Number(page), text: t })));
    const body = JSON.parse(init.body);
    sentJobs.push([body.job, body.input.section?.section ?? body.input.section ?? "", body.input.findings?.length ?? body.input.paragraphs?.length ?? 0]);
    if (body.job === "spec-paragraphs") {
      const parsed = job.parse(body.input);
      return Response.json({ model: "test", ...job.screen({ lines: parsed.paragraphs.map(x => ({ title: `Provide the work of ${x.ref}.`, paragraphs: [x.p] })), none: [] }, parsed) });
    }
    if (body.job === "scope") {
      const parsed = J.parseScopeJob(body.input);
      const findings = Array.from({ length: 13 }, (_, i) => ({ title: `Provide metal stud item ${i + 1}.`, detail: "", paragraph: "", citations: [{ page: 43, quote: "Metal studs at all interior partitions, 20 gauge minimum" }] }));
      return Response.json({ model: "test", ...J.screenScope({ findings }, parsed) });
    }
    if (body.job === "scope-consolidate") {
      const consolidate = EXTRA_JOBS["scope-consolidate"], parsed = consolidate.parse(body.input);
      return Response.json({ model: "test", ...consolidate.screen({ lines: [{ title: "Furnish and install metal studs at all interior partitions.", detail: "", members: parsed.findings.map((_, i) => i) }] }, parsed) });
    }
    return Response.json({ error: `No answer for ${body.job}.` }, { status: 500 });
  };
  const progress = [];
  const run = await readTradeScope({ pkg: { id: "drywall", name: "Drywall", code: "09 21 16" }, sections: F.specificationSections([manual]), sheets: [], signal: new AbortController().signal, onProgress: p => progress.push(p), addFlipPages: () => null });
  assert.deepEqual(sentJobs, [["spec-paragraphs", "09 21 16", 9], ["scope", "09 22 16", 0], ["scope-consolidate", "09 22 16 Non-Structural Metal Framing", 13]], "the numbered section in one request of its paragraphs; the other a few pages at a time, and only its findings merged");
  assert.deepEqual(run.input.drafts.map(d => d.source), [...paragraphs.map(p => `09 21 16 · §${p.ref}`), "09 22 16"], "a line for each priced paragraph, as answered, then the merged line");
  assert.equal(new Set(run.input.drafts.map(d => d.key)).size, run.input.drafts.length);
  assert.deepEqual([Math.max(...progress.map(p => p.counts.parts)), progress.some(p => p.note === "Reading part 2 of 2")], [2, true], "progress counts both sections' requests");
}

// ── What a section covers, from its Summary article (the bid packages read it with each section's title) ──
{
  const masterSpec = [{ page: 40, text: [
    "SECTION 092900 - GYPSUM BOARD", "PART 1 - GENERAL", "1.1 RELATED DOCUMENTS",
    "A. Drawings and general provisions of the Contract, including General and Supplementary Conditions and Division 01",
    "Specification Sections, apply to this Section.", "1.2 SUMMARY", "A. Section Includes:", "1. Interior gypsum board.", "2. Tile backing panels.",
    "B. Related Requirements:", "1. Section 061600 \"Sheathing\" for gypsum sheathing for exterior walls.",
    "2. Section 092216 \"Non-Structural Metal Framing\" for non-structural framing and suspension systems that support gypsum board panels.",
    "1.3 ACTION SUBMITTALS", "A. Product Data: For each type of product.",
  ].join("\n") }];
  const summary = S.sectionSummary(masterSpec, "09 29 00");
  assert(summary.startsWith("Interior gypsum board; Tile backing panels; related: 06 16 00 Sheathing for gypsum sheathing for exterior walls; 09 22 16"), `"1.2 SUMMARY" with "Section Includes:" items and related sections: ${summary}`);
  assert(summary.length <= S.SUMMARY_LIMITS.chars && !/Drawings and general provisions|Product Data/.test(summary), "Within its limit, without the boilerplate or the next article");
  // 2626's manual: "1.1 SECTION INCLUDES" with its items as lettered paragraphs.
  const penn = [{ page: 269, text: [
    "Bonstra I Haresign 2626 Pennsylvania Ave. NW", "THERMAL INSULATION 072100 - 1", "SECTION 072100", "THERMAL INSULATION", "PART 1 GENERAL", "1.1 SECTION INCLUDES",
    "A. Board insulation at perimeter foundation wall, underside of floor slabs, exterior wall behind", "exterior wall finish.",
    "B. Batt insulation in exterior wall and ceiling construction .", "1.2 SUBMITTALS", "A. Product Data: Provide data on product characteristics.",
  ].join("\n") }];
  assert.equal(S.sectionSummary(penn, "07 21 00"), "Board insulation at perimeter foundation wall, underside of floor slabs, exterior wall behind exterior wall finish; Batt insulation in exterior wall and ceiling construction", "\"1.1 SECTION INCLUDES\" with lettered items, joined across lines");
  // A section whose text isn't numbered: the lines after its heading, up to the next one.
  const plain = [{ page: 7, text: "SECTION 081113\nHOLLOW METAL DOORS AND FRAMES\nSECTION INCLUDES\nHollow metal doors and frames at interior openings.\nBorrowed lite frames.\nSUBMITTALS\nShop drawings for each opening." }];
  assert.equal(S.sectionSummary(plain, "08 11 13"), "Hollow metal doors and frames at interior openings. Borrowed lite frames", "Unnumbered: the lines under the heading, to the next heading");
  assert.equal(S.sectionSummary([{ page: 1, text: "SECTION 099123\nINTERIOR PAINTING\nPART 1 GENERAL\n1.1 SUBMITTALS\nA. Product data.\nB. Samples.\nC. Warranty." }], "09 91 23"), "", "No Summary article: nothing, and the section goes by its title");
  const long = [{ page: 2, text: ["1.1 SECTION INCLUDES", ...Array.from({ length: 30 }, (_, i) => `${String.fromCharCode(65 + (i % 26))}. Item number ${i} of a very long list of things this section covers.`)].join("\n") }];
  assert(S.sectionSummary(long).length <= S.SUMMARY_LIMITS.chars && S.sectionSummary(long).endsWith("…"), "A long list is cut, and says so");
}

console.log("Specification paragraphs checked: what a section includes from its Summary article (2626's and MasterSpec's layouts, unnumbered text, none), page furniture, every lettered paragraph with its items under its article (across pages, without the sections before and after), sections with no numbering left to the old reading, whole sections a request, every paragraph decided or asked again, lines citing the paragraphs they were written from, and a trade reading numbered sections this way and only the rest a few pages at a time, merged.");

// Green-building lines in every trade (lib/green-sections; Danial, 27 Nov): on 2626 Penn Ave, Marcel's Drywall form had
// lines from the Division 01 sustainability requirements and Structor wrote none, because each trade read only its own
// sections. Checked here: the green sections found in a manual's section list, each trade's reading sending them after its
// own with the brief, every green line screened and cited like the rest, a trade they ask nothing of writing nothing, a
// repeat of the trade's own line joined to it on the bid form, a revision reading only changed green sections, and the
// extra pages in the estimates. A made-up manual and recorded answers, through the server's own request checks and
// screening: no AI is called.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const G = await import("../lib/green-sections.ts");
const F = await import("../lib/project-files.ts");
const A = await import("../lib/auto-scope-plan.ts");
const K = await import("../lib/ai-cost.ts");
const J = await import("../lib/ai-jobs.ts");
const E = await import("../lib/extraction.ts");
const P = await import("../lib/procurement.ts");
const { EXTRA_JOBS } = await import("../lib/ai-jobs-more.ts");
const { readTradeScope } = await import("../lib/scope-reading.ts");

// ── The green sections in a manual's section list ──
const at = "2026-11-30T09:00:00.000Z";
const sec = (section, title, first, last = first) => ({ section, title, first, last });
const doc = (id, name, sections) => ({ id, projectId: "penn", name, category: "Specifications", kind: "manual", series: id, revision: 1, size: 1, pageCount: 60, uploadedAt: at, sourcePath: "", sourceUrl: "", textChunk: 100, textChunks: 1, sheets: [], sections });
// Like 2626 Penn Ave: Division 01 in Vol 1, the trades' sections in Vol 2.
const vol1 = doc("vol1", "Project manual Vol 1.pdf", [
  sec("00 01 10", "Table of Contents", 1, 2), sec("01 10 00", "Summary", 3, 4), sec("01 33 00", "Submittal Procedures", 5, 6),
  sec("01 33 29", "Sustainable Design Reporting", 7), sec("01 35 43", "Environmental Procedures", 8), sec("01 35 66", "DC Green Construction Code Requirements", 9),
  sec("01 57 19", "Temporary Environmental Controls", 10), sec("01 61 16", "Volatile Organic Compound (VOC) Content Restrictions", 11),
  sec("01 74 19", "Construction Waste Management and Disposal", 12, 13), sec("01 81 13", "Sustainable Design Requirements", 14, 19),
  sec("01 81 19", "Indoor Air Quality Requirements", 20, 21), sec("01 91 13", "General Commissioning Requirements", 22, 23),
]);
const vol2 = doc("vol2", "Project manual Vol 2.pdf", [
  sec("09 29 00", "Gypsum Board", 30, 33), sec("26 05 19", "Low-Voltage Electrical Power Conductors and Cables", 40, 41), sec("32 18 16.13", "Playground Protective Surfacing - Recycled Rubber", 50),
]);
const specs = F.specificationSections([vol2, vol1]);
const green = G.greenSections(specs);
assert.deepEqual(green.map(s => s.section), ["01 33 29", "01 35 66", "01 61 16", "01 74 19", "01 81 13", "01 81 19"], "Sustainability, the green code, VOC limits, waste and IAQ; not the summary, environmental procedures or controls, commissioning, nor recycled rubber in Division 32");
assert.ok(green.every(s => s.doc.id === "vol1"), "Each with the volume it is printed in, which its lines cite");
const titled = G.greenSections([sec("01 35 13", "LEED v4 Requirements", 1), sec("01 35 14", "WELL Building Standard Requirements", 2), sec("01 57 20", "Construction Indoor Air Quality Management", 3), sec("01 62 00", "Low-Emitting Materials", 4), sec("01 74 00", "Cleaning and Waste Management", 5), sec("01 50 00", "Temporary Facilities and Controls", 6), sec("01 77 00", "Closeout Procedures", 7), sec("09 91 23", "Interior Painting - Low VOC", 8)]);
assert.deepEqual(titled.map(s => s.section), ["01 35 13", "01 35 14", "01 57 20", "01 62 00", "01 74 00"], "By title too, in Division 01 only: never a trade's own section, whatever its title says");
assert.deepEqual(G.greenFor(green, [green[4]]).map(s => s.section), ["01 33 29", "01 35 66", "01 61 16", "01 74 19", "01 81 19"], "A section a trade reads as its own isn't read again as a green one");
assert.deepEqual(G.greenWork(green), { pages: 13, requests: 7 }, "13 pages, a request for every five pages of a section");

// ── The brief ──
const brief = G.greenBrief("Drywall");
assert.match(brief, /^These pages are the project's Division 01 green-building requirements, which bind every trade\. Write only what they require of Drywall's own products and work, one line for each requirement/);
assert.match(brief, /recycled content.*Drywall furnishes;/);
assert.match(brief, /VOC limits for the adhesives, sealants, paints and coatings.*Drywall installs/);
assert.match(brief, /sorting and recycling Drywall's own construction waste, and the indoor air quality measures for its work: dust control/);
assert.match(brief, /If nothing on these pages applies to Drywall, return no findings\.$/);
assert.match(G.greenBrief("Flooring"), /Skip requirements for other trades' products \(a drywall contractor skips lamps, flooring and plumbing fixtures\)/, "The products to skip are one trade's example, so Flooring isn't told to skip flooring");
assert.ok(G.greenBrief("Fire Suppression Sprinkler Systems").length < 20_000, "Within the scope job's brief limit");

// ── Each trade's reading: its own sections, then the green ones with the brief ──
const pageText = {
  vol1: {
    7: "SECTION 01 33 29 - SUSTAINABLE DESIGN REPORTING\n1.1 A. The Contractor shall compile the LEED documentation submitted by subcontractors into the credit templates.",
    9: "SECTION 01 35 66 - DC GREEN CONSTRUCTION CODE REQUIREMENTS\n1.2 A. The project shall comply with the District of Columbia Green Construction Code.",
    11: "SECTION 01 61 16 - VOLATILE ORGANIC COMPOUND (VOC) CONTENT RESTRICTIONS\n2.1 A. Interior paints and coatings shall not exceed the VOC limits of Green Seal GS-11.",
    12: "SECTION 01 74 19 - CONSTRUCTION WASTE MANAGEMENT AND DISPOSAL\n3.2 SOURCE SEPARATION\nA. Separate recyclable gypsum board scrap from other waste and deliver it to the gypsum recycler.",
    13: "3.3 A. Recycle at least 75 percent of nonhazardous construction waste by weight.\nEND OF SECTION 01 74 19",
    // Printed without paragraph numbers, like a scanned section, so this check follows the reading a few pages at a time
    // (a section with its numbered paragraphs is read paragraph by paragraph: scripts/check-spec-paragraphs).
    14: "SECTION 01 81 13 - SUSTAINABLE DESIGN REQUIREMENTS\nSUBMITTALS\nProduct data for each material with recycled content, showing the percentage of postconsumer and preconsumer content.",
    15: "Regional materials: products extracted and manufactured within 500 miles of the project site.",
    16: "MATERIALS\nGypsum board shall contain a minimum of 20 percent recycled content.\nAdhesives and joint compounds shall not exceed the VOC limits of SCAQMD Rule 1168.",
    17: "LIGHTING\nLamps shall be low-mercury types.",
    18: "PLUMBING FIXTURES\nWater closets shall be WaterSense labeled.",
    19: "CONSTRUCTION IAQ MANAGEMENT\nStore gypsum board in a dry location protected from moisture.\nEND OF SECTION 01 81 13",
    20: "SECTION 01 81 19 - INDOOR AIR QUALITY REQUIREMENTS\n3.1 A. Use vacuum sanders with HEPA filtration when finishing gypsum board joints.",
    21: "3.2 A. Replace air filters before occupancy.\nEND OF SECTION 01 81 19",
  },
  vol2: {
    30: "SECTION 09 29 00 - GYPSUM BOARD\n2.1 A. Gypsum board: provide a minimum of 20 percent recycled content.",
    31: "2.2 A. Interior gypsum board, Type X, 5/8 inch thick, ASTM C1396.",
    32: "3.4 A. Level 4 finish at panel surfaces that will be exposed to view.",
    33: "END OF SECTION 09 29 00",
    40: "SECTION 26 05 19 - LOW-VOLTAGE ELECTRICAL POWER CONDUCTORS AND CABLES\n2.1 A. Copper conductors, THHN-THWN-2 insulation, in raceway.",
    41: "END OF SECTION 26 05 19",
  },
};
const finding = (title, paragraph, page, quote) => ({ title, detail: "", paragraph, citations: [{ page, quote }] });
// What the model answers for a trade's section. The green sections ask things of Drywall (and Interiors, below), nothing of Electrical.
const greenAnswers = {
  "01 74 19": [finding("Separate gypsum board scrap for recycling and deliver it to the gypsum recycler.", "3.2.A", 12, "Separate recyclable gypsum board scrap from other waste and deliver it to the gypsum recycler")],
  "01 81 13": [
    finding("Submit product data showing the recycled content of the gypsum board.", "1.4.A", 14, "Product data for each material with recycled content, showing the percentage"),
    finding("Provide gypsum board with minimum 20 percent recycled content.", "2.1.A", 16, "Gypsum board shall contain a minimum of 20 percent recycled content"),
    finding("Use joint compounds and adhesives within the VOC limits of SCAQMD Rule 1168.", "2.1.B", 16, "Adhesives and joint compounds shall not exceed the VOC limits of SCAQMD Rule 1168"),
    // Not what page 15 prints: the screening holds it back, as it would any line.
    finding("Provide gypsum board manufactured within 500 miles of the site.", "1.5.A", 15, "gypsum board manufactured within 500 miles of the project site"),
    finding("Protect stored gypsum board from moisture.", "3.1.A", 19, "Store gypsum board in a dry location protected from moisture"),
  ],
  "01 81 19": [finding("Use vacuum sanders with HEPA filtration when finishing gypsum board joints.", "3.1.A", 20, "Use vacuum sanders with HEPA filtration when finishing gypsum board joints")],
};
const ownAnswers = {
  "drywall|09 29 00": [
    finding("Provide gypsum board with a minimum of 20 percent recycled content.", "2.1.A", 30, "Gypsum board: provide a minimum of 20 percent recycled content"),
    finding("Provide Level 4 finish at gypsum board exposed to view.", "3.4.A", 32, "Level 4 finish at panel surfaces that will be exposed to view"),
  ],
  // Thirteen paragraph findings: enough for the trade's own findings to be merged into bid-form lines.
  "interiors|09 29 00": Array.from({ length: 13 }, (_, i) => finding(`Provide Type X gypsum board at wall type W${i + 1}.`, "2.2.A", 31, "Interior gypsum board, Type X, 5/8 inch thick, ASTM C1396")),
  "electrical|26 05 19": [finding("Provide copper conductors with THHN-THWN-2 insulation in raceway.", "2.1.A", 40, "Copper conductors, THHN-THWN-2 insulation, in raceway")],
};
const bodies = [];
let failGreen = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const href = String(url);
  if (href.startsWith("/api/project-files/text")) {
    const q = new URL(href, "http://local").searchParams;
    return Response.json(Object.entries(pageText[q.get("doc")] ?? {}).map(([page, text]) => ({ page: Number(page), text })));
  }
  const body = JSON.parse(init.body);
  bodies.push(body);
  if (body.job === "scope") {
    // The server's own checks of the request, and its screening of the answer (app/api/ai/route.ts).
    const job = J.parseScopeJob(body.input), section = job.section.section, isGreen = section.startsWith("01");
    if (isGreen && failGreen) return Response.json({ error: "Claude took too long." }, { status: 502 });
    const answer = isGreen ? (["drywall", "interiors"].includes(job.pkg.id) ? greenAnswers[section] : []) : ownAnswers[`${job.pkg.id}|${section}`];
    const findings = (answer ?? []).filter(f => f.citations.every(c => job.pages.some(p => p.page === c.page)));
    return Response.json({ model: "claude-haiku-5-5", ...J.screenScope({ findings }, job) });
  }
  if (body.job === "scope-consolidate") {
    const job = EXTRA_JOBS["scope-consolidate"], input = job.parse(body.input);
    return Response.json({ model: "claude-haiku-5-5", ...job.screen({ lines: [{ title: "Provide Type X gypsum board at every wall type.", detail: "W1 to W13.", members: input.findings.map((_, i) => i) }] }, input) });
  }
  return Response.json({ error: `No answer recorded for ${body.job}.` }, { status: 500 });
};
const read = async (pkg, sections, extra = {}) => {
  const progress = [], from = bodies.length;
  const run = await readTradeScope({ pkg, sections, sheets: [], green, signal: new AbortController().signal, onProgress: p => progress.push(p), addFlipPages: () => null, ...extra });
  return { run, progress, sent: bodies.slice(from) };
};
const own = code => specs.filter(s => s.section === code);
const sentAs = b => [b.input.section.section, b.input.pages.map(p => p.page).join(",")];
const linesOf = run => run.input.drafts.map(d => [d.title, d.source, d.citations.map(c => `${c.document} p${c.page}`).join(" ")]);

try {
  const memory = "This contractor's memory: rules.\n- Drywall carries: gypsum board and joint treatment.";
  const drywall = { id: "drywall", name: "Drywall", code: "09 29 00" };
  const { run, progress, sent } = await read(drywall, own("09 29 00"), { memory });
  const scope = sent.filter(b => b.job === "scope");
  const greenSent = scope.filter(b => b.input.section.section.startsWith("01"));
  assert.deepEqual(sentAs(scope[0]), ["09 29 00", "30,31,32,33"], "Its own section first");
  assert.equal(scope.findLastIndex(b => !b.input.section.section.startsWith("01")), 0, "Every green request after its own sections are read");
  assert.deepEqual(greenSent.map(sentAs).sort(), [["01 33 29", "7"], ["01 35 66", "9"], ["01 61 16", "11"], ["01 74 19", "12,13"], ["01 81 13", "14,15,16,17,18"], ["01 81 13", "19"], ["01 81 19", "20,21"]], "Every green-building section, from the volume it is in, five pages a request");
  assert.ok(greenSent.every(b => b.input.brief === brief && b.input.memory === memory && b.input.document === "Project manual Vol 1.pdf"), "Each green request carries the brief for Drywall and the trade's memory");
  assert.ok(!("brief" in scope[0].input) && scope[0].input.memory === memory, "Its own section is read as before, with no brief");
  const [, user] = J.scopeMessages(J.parseScopeJob(greenSent.find(b => b.input.section.section === "01 81 13").input));
  assert.match(user.content, /Bid-form responsibility brief[^\n]*\nThese pages are the project's Division 01 green-building requirements, which bind every trade\. Write only what they require of Drywall's own products and work/, "The model reads the brief before the pages");
  assert.match(user.content, /Specification section 01 81 13 Sustainable Design Requirements, from Project manual Vol 1\.pdf\.\n\n\[\[page 14\]\]/);

  assert.deepEqual(linesOf(run), [
    ["Provide gypsum board with a minimum of 20 percent recycled content.", "09 29 00 · §2.1.A", "Project manual Vol 2.pdf p30"],
    ["Provide Level 4 finish at gypsum board exposed to view.", "09 29 00 · §3.4.A", "Project manual Vol 2.pdf p32"],
    ["Separate gypsum board scrap for recycling and deliver it to the gypsum recycler.", "01 74 19 · §3.2.A", "Project manual Vol 1.pdf p12"],
    ["Submit product data showing the recycled content of the gypsum board.", "01 81 13 · §1.4.A", "Project manual Vol 1.pdf p14"],
    ["Provide gypsum board with minimum 20 percent recycled content.", "01 81 13 · §2.1.A", "Project manual Vol 1.pdf p16"],
    ["Use joint compounds and adhesives within the VOC limits of SCAQMD Rule 1168.", "01 81 13 · §2.1.B", "Project manual Vol 1.pdf p16"],
    ["Protect stored gypsum board from moisture.", "01 81 13 · §3.1.A", "Project manual Vol 1.pdf p19"],
    ["Use vacuum sanders with HEPA filtration when finishing gypsum board joints.", "01 81 19 · §3.1.A", "Project manual Vol 1.pdf p20"],
  ], "Drywall's own lines, then its green lines, each citing its section, file and page");
  assert.ok(run.input.drafts.every(d => d.kind === "scope" && d.packageId === "drywall"), "Every green line is Drywall's, for its own bid form, not a general section");
  assert.equal(new Set(run.input.drafts.map(d => d.key)).size, run.input.drafts.length, "Keys stay unique across own and green readings");
  assert.equal(run.input.error, undefined);
  assert.match(run.dropped.find(d => d.what === "Provide gypsum board manufactured within 500 miles of the site.")?.reason ?? "", /No matching non-heading quote/, "A green line whose words aren't on its page is held back, like any line");
  assert.equal(run.dropped.find(d => d.what === "Green-building sections")?.reason, "01 33 29 Sustainable Design Reporting, 01 35 66 DC Green Construction Code Requirements, 01 61 16 Volatile Organic Compound (VOC) Content Restrictions, 01 74 19 Construction Waste Management and Disposal, 01 81 13 Sustainable Design Requirements, 01 81 19 Indoor Air Quality Requirements read for Drywall's own products and work: 6 lines written, each citing its page.", "The run's notes say what the green reading did");
  assert.deepEqual([Math.max(...progress.map(p => p.counts.parts)), Math.max(...progress.map(p => p.counts.partsDone)), progress.some(p => p.note === "Reading part 8 of 8")], [8, 8, true], "Progress counts the green requests: 1 of its own and 7 green");

  // On the bid form: the green line that repeats Drywall's own is joined to it, the others are added as drafts.
  const proc = P.addPackage({ packages: [], scopes: [], invitations: [], outreach: [], notifications: [] }, { id: "drywall", name: "Drywall", code: "09 29 00" });
  const recorded = E.recordRun(E.EMPTY_EXTRACTION, proc, run.input);
  const placed = E.addRunToBidForms({ extraction: recorded, procurement: proc }, recorded.runs[0].id, at);
  const form = placed.procurement.scopes.filter(s => s.packageId === "drywall");
  assert.deepEqual([placed.added, placed.duplicates, form.length], [7, 1, 7], "Seven lines: the recycled-content repeat isn't a second line");
  assert.deepEqual([form[0].title, form[0].source, form[0].detail], ["Provide gypsum board with a minimum of 20 percent recycled content.", "09 29 00 · §2.1.A", "Also on 01 81 13 · §2.1.A."], "The repeat's section goes on Drywall's own line");
  assert.deepEqual(form.slice(2).map(s => [s.source, s.status, s.origin]), [["01 74 19 · §3.2.A", "draft", "ai"], ["01 81 13 · §1.4.A", "draft", "ai"], ["01 81 13 · §2.1.B", "draft", "ai"], ["01 81 13 · §3.1.A", "draft", "ai"], ["01 81 19 · §3.1.A", "draft", "ai"]], "The other green lines wait in Drywall's bid form for approval");

  // A trade the green sections ask nothing of writes nothing from them, and that isn't a failed reading.
  const electrical = { id: "electrical", name: "Electrical", code: "26 00 00" };
  const elec = await read(electrical, own("26 05 19"));
  const elecGreen = elec.sent.filter(b => b.job === "scope" && b.input.section.section.startsWith("01"));
  assert.ok(elecGreen.length === 7 && elecGreen.every(b => b.input.brief === G.greenBrief("Electrical")), "Electrical reads the same green pages, with Electrical's brief");
  assert.deepEqual([linesOf(elec.run).map(l => l[0]), elec.run.input.error], [["Provide copper conductors with THHN-THWN-2 insulation in raceway."], undefined], "Only its own line");
  assert.match(elec.run.dropped.find(d => d.what === "Green-building sections").reason, /read for Electrical's own products and work: nothing in them applies to this trade\.$/);
  const greenOnly = await read(electrical, [], { green: green.filter(s => s.section === "01 81 13") });
  assert.deepEqual([greenOnly.run.input.drafts.length, greenOnly.run.input.error, greenOnly.run.failures.length], [0, undefined, 0], "Read for a revised green section alone, nothing for Electrical: no lines and no error (the run says nothing new was found)");
  failGreen = true;
  const failed = await read(electrical, [], { green: green.filter(s => s.section === "01 81 13") });
  failGreen = false;
  assert.ok(failed.run.input.error && failed.run.failures.length === 2, "Green requests that fail are a failed reading, not nothing found");
  assert.match(failed.run.dropped.find(d => d.what === "Green-building sections").reason, /: no lines written; 2 request\(s\) failed\.$/);

  // A trade whose own findings run long: only they are merged into bid-form lines; its green lines stay one per requirement.
  const interiors = await read({ id: "interiors", name: "Interiors", code: "09 29 00" }, own("09 29 00"));
  const merged = interiors.sent.filter(b => b.job === "scope-consolidate");
  assert.deepEqual(merged.map(b => [b.input.section, b.input.findings.length]), [["09 29 00 Gypsum Board", 13]], "One merge request, for its own section's 13 findings, none for the green sections");
  assert.deepEqual(linesOf(interiors.run).map(l => l[1]), ["09 29 00", "01 74 19 · §3.2.A", "01 81 13 · §1.4.A", "01 81 13 · §2.1.A", "01 81 13 · §2.1.B", "01 81 13 · §3.1.A", "01 81 19 · §3.1.A"], "Its merged line, then six green lines as written");
} finally {
  globalThis.fetch = realFetch;
}

// ── The automatic run's trades carry the green sections, and the estimate counts them ──
const packages = [{ id: "drywall", name: "Drywall", division: "09", code: "09 29 00" }, { id: "electrical", name: "Electrical", division: "26", code: "26 00 00" }, { id: "painting", name: "Painting", division: "09", code: "09 91 23" }];
const reads = A.tradesToRead(packages, [vol1, vol2]);
assert.deepEqual(reads.map(t => [t.pkg.id, t.sections.map(s => s.section), t.green.map(s => s.section)]), [["drywall", ["09 29 00"], green.map(s => s.section)], ["electrical", ["26 05 19"], green.map(s => s.section)]], "Each trade with something of its own to read also reads the green sections; Painting, with nothing here, isn't read for them alone");
const withGreen = A.readingWork(reads), without = A.readingWork(reads.map(({ green: _, ...t }) => t));
assert.deepEqual([withGreen.requests - without.requests, withGreen.chars - without.chars, withGreen.images - without.images], [14, 26 * 3_500, 0], "13 green pages in 7 requests for each of the two trades");
assert.deepEqual(G.greenWork(green, 2), { pages: 26, requests: 14 }, "What Write scopes with AI adds for two chosen trades");
const cost = work => K.estimateCost("claude-haiku-5-5", work);
assert.ok(Math.abs(cost(withGreen) - cost(without) - cost({ requests: 14, chars: 26 * 3_500 })) < 1e-12 && cost(withGreen) > cost(without), `The estimate grows by the green pages' cost (${K.dollars(cost(withGreen) - cost(without))} here)`);
assert.deepEqual(A.biggestFirst(reads).map(t => t.pkg.id), ["drywall", "electrical"], "Every trade reads the same green pages: the biggest still start first");

// ── After a revision: only the green sections that changed are read again, by every trade ──
const revisedGreen = A.onlyChanged(reads, { sheets: [], sections: ["01 81 13"] });
assert.deepEqual(revisedGreen.map(t => [t.pkg.id, t.sections.length, t.sheets.length, t.green.map(s => s.section)]), [["drywall", 0, 0, ["01 81 13"]], ["electrical", 0, 0, ["01 81 13"]]], "A revised green section is read again by every trade, and only it");
assert.deepEqual(A.readingWork(revisedGreen), { requests: 4, chars: 12 * 3_500, images: 0 });
assert.deepEqual(A.onlyChanged(reads, { sheets: [], sections: ["09 29 00"] }).map(t => [t.pkg.id, t.sections.map(s => s.section), t.green]), [["drywall", ["09 29 00"], []]], "A revision that leaves the green sections alone doesn't read them again");

console.log("Green sections checked: found in a manual's section list (by number and title, Division 01 only), read by each trade after its own sections with the brief and its memory, every line screened and cited like the rest, a trade they ask nothing of writing nothing without failing, failed requests still a failed reading, green lines kept one per requirement when the trade's own findings are merged, a repeat of the trade's own line joined to it on the bid form, revisions reading only changed green sections, and the extra pages in both estimates.");

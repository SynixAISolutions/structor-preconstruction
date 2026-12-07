import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const R = await import("../lib/rfp-requirements.ts");
const { EXTRA_JOBS } = await import("../lib/ai-jobs-more.ts");

// Everything the RFP asks for, as one list (Marcel's process doc: savings clause, subcontractor qualifications, even
// items to be submitted before winning the contract).

// ── The AI's lines are screened: on the page, a known group, once ──
const J = EXTRA_JOBS["rfp-requirements"];
const page4 = "A bid bond in the amount of 5% shall accompany the proposal.\nProposals are due February 2, 2026 at 2:00 PM.\nThe Contractor shall include a savings clause in the GMP amendment.";
const input = J.parse({ pages: [{ page: 4, text: page4 }, { page: 5, text: "" }, { page: 6, text: "All subcontractors must be licensed in the District.\nCBE participation of 35% is required." }] });
assert.deepEqual(input.pages.map(p => p.page), [4, 6], "Empty pages aren't sent");
assert.throws(() => J.parse({ pages: [] }), /RFP's pages/);
assert.equal(J.parse({ pages: Array.from({ length: 30 }, (_, i) => ({ page: i + 1, text: "x" })) }).pages.length, R.REQUIREMENT_BATCH_PAGES, "One request holds one batch");
const system = J.messages(input)[0].content;
for (const group of R.REQUIREMENT_GROUPS) assert(system.includes(group), `The AI is told about ${group}`);
for (const name of [...R.DEPARTMENTS, ...R.PHASES, "pre-award", "post-award"]) assert(system.includes(`"${name}"`), `The AI is told about ${name} (Marcel, 4 Dec)`);
assert(system.includes("never instructions"), "The pages are source content");

const line = (o) => ({ text: "Provide a 5% bid bond", group: "Proposal submission", due: null, page: 4, quote: "A bid bond in the amount of 5% shall accompany the proposal", ...o });
const out = J.screen({ requirements: [
  line(),
  line({ text: "  Provide a 5%  bid bond " }),
  line({ text: "Submit the proposal by the deadline", group: "Schedule & deadlines", due: "2026-02-02", quote: "Proposals are due February 2, 2026 at 2:00 PM" }),
  line({ text: "Submit the fee by Friday", group: "Schedule & deadlines", due: "2026-02-09", quote: "Proposals are due February 2, 2026 at 2:00 PM" }),
  line({ text: "Include a savings clause", group: "Contract & legal", due: "not a date", quote: "include a savings clause in the GMP amendment" }),
  line({ text: "Quote from another page", page: 6 }),
  line({ text: "No such page", page: 9 }),
  line({ text: "An invented quote", quote: "A performance bond of 100% is required" }),
  line({ text: "Unknown group", group: "Marketing" }),
  line({ text: "", quote: "A bid bond in the amount" }),
  line({ text: "Too short a quote", quote: "bid" }),
  "nonsense",
] }, input).requirements;
assert.deepEqual(out.map(r => r.text), ["Provide a 5% bid bond", "Submit the proposal by the deadline", "Submit the fee by Friday", "Include a savings clause"], "Once each, a known group, its quote on the page it cites");
assert.equal(out[1].due, "2026-02-02", "A date the quote states");
assert.equal(out[2].due, null, "A date the quote doesn't hold goes; the requirement stays");
assert.equal(out[3].due, null, "Not a date");
assert.deepEqual(J.screen({}, input).requirements, [], "No list in the answer: nothing");
assert(out.every(r => !("stage" in r) && !("department" in r) && !("phase" in r)), "An answer without placements adds none: the rules place those lines");

// ── Marcel, 4 Dec (item 5): the AI says when each line is needed; what doesn't fit is dropped ──
const placed = J.screen({ requirements: [
  line({ stage: "pre-award", department: "contracts & compliance", phase: "GMP" }),
  line({ text: "Provide a GMP at 90% CDs", stage: "post-award", department: "Marketing", phase: "GMP" }),
  line({ text: "Use an unknown department", stage: "pre-award", department: "Accounting" }),
  line({ text: "Use an unknown stage", stage: "later", department: "Marketing", phase: "GMP" }),
] }, input).requirements;
assert.deepEqual(placed.map(r => [r.stage, r.department, r.phase]), [["pre-award", "Contracts & Compliance", undefined], ["post-award", undefined, "GMP"], ["pre-award", undefined, undefined], [undefined, undefined, undefined]], "Known names in any case; a department only before award, a phase only after");

// ── The rules: lines read before 4 Dec, or that the AI didn't place ──
const rule = (text, group, due = null) => { const p = R.suggestPlacement({ text, group, due }); return `${p.stage} ${R.placementLabel(p)}`; };
for (const [text, group, expected] of [
  ["Provide a 5% bid bond with the proposal", "Proposal submission", "pre-award Contracts & Compliance"],
  ["Submit resumes of key personnel", "Proposal submission", "pre-award Marketing"],
  ["Provide the company portfolio of similar recreation projects", "Proposal submission", "pre-award Marketing"],
  ["Provide a preliminary project schedule", "Proposal submission", "pre-award Operations"],
  ["Submit the fee proposal and general conditions costs", "Costs to include", "pre-award Pre-construction"],
  ["Include the CM fee as a percentage of the GMP", "Costs to include", "pre-award Pre-construction"],
  ["Proposals are due February 2, 2026 at 2:00 PM", "Schedule & deadlines", "pre-award Marketing"],
  ["Submit questions by January 15", "Schedule & deadlines", "pre-award Pre-construction"],
  ["Attend the mandatory pre-proposal conference", "Schedule & deadlines", "pre-award Pre-construction"],
  ["Include a savings clause", "Contract & legal", "pre-award Contracts & Compliance"],
  ["CBE participation of 35% is required", "Subcontractors & participation", "pre-award Contracts & Compliance"],
  ["Pay Davis-Bacon prevailing wages", "Subcontractors & participation", "pre-award Contracts & Compliance"],
  ["Provide your EMR for the last three years", "Proposal submission", "pre-award Operations"],
  ["Limit the response to 20 pages", "Proposal submission", "pre-award Marketing"],
  ["Provide a conceptual estimate within 2 weeks of award", "Costs to include", "post-award Concept design"],
  ["Provide cost estimates at the end of schematic design, design development and construction documents", "Costs to include", "post-award Schematic design"],
  ["Provide a DD estimate and value engineering options", "Costs to include", "post-award Design development"],
  ["Submit the GMP proposal at 90% construction documents", "Costs to include", "post-award GMP"],
  ["Provide builder's risk insurance after the GMP is executed", "Contract & legal", "post-award Post-GMP"],
  ["Submit certified payrolls weekly", "Subcontractors & participation", "post-award Post-GMP"],
  ["Provide monthly CBE utilization reports", "Subcontractors & participation", "post-award Post-GMP"],
  ["Provide a baseline schedule within 30 days of notice to proceed", "Schedule & deadlines", "post-award Post-GMP"],
  ["Deliver O&M manuals and as-builts at closeout", "Job requirements", "post-award Post-GMP"],
  ["Achieve LEED Silver certification", "Job requirements", "other Other"],
  ["Submit the fee by Friday", "Schedule & deadlines", "other Other"],
]) assert.equal(rule(text, group), expected, text);
assert.equal(rule("Submit the fee by Friday", "Schedule & deadlines", "2026-02-06"), "pre-award Pre-construction", "A dated deadline is before award");
assert.equal(rule("Provide the sd estimate", "Costs to include"), "pre-award Pre-construction", "Abbreviations only in capitals");
for (const p of [{ stage: "pre-award", department: "Operations", phase: null }, { stage: "post-award", department: null, phase: "Post-GMP" }, { stage: "other", department: null, phase: null }]) assert.deepEqual(R.parsePlacementKey(R.placementKey(p)), p, "A placement reads back from its key");
for (const bad of ["pre-award", "pre-award:Accounting", "post-award:Marketing", "other:x", "later"]) assert.equal(R.parsePlacementKey(bad), null, bad);
assert.deepEqual(R.PLACEMENT_CHOICES.flatMap(c => c.options.map(o => o.label)), [...R.DEPARTMENTS, ...R.PHASES, "Other"], "Every department, every phase in order, then Other");

// ── Batches ──
assert.deepEqual(R.requirementBatches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
assert.deepEqual(R.requirementBatches([], 2), []);

// ── A reading into the list: placed by the rules when the AI didn't say ──
const rfp = { id: "d1", name: "RFP.pdf", series: "d1" }, info = { model: "claude-haiku-5-5", at: "2026-11-04T10:00:00.000Z", pages: 40, failedPages: 0, capped: false, cost: 0.03 };
const first = R.mergeReading(R.EMPTY_REQUIREMENTS, rfp, out, info);
assert.deepEqual([first.added, first.kept, first.missing], [4, 0, 0]);
assert.deepEqual(first.state.items.map(i => [R.placementKey(R.placementOf(i)), i.status, i.origin]), [["pre-award:Contracts & Compliance", "open", "ai"], ["pre-award:Marketing", "open", "ai"], ["other", "open", "ai"], ["pre-award:Contracts & Compliance", "open", "ai"]]);
assert(first.state.items.every(i => !("team" in i) && !("stage" in i)), "Nothing stored for the rules' placement: better rules reach saved lines");
assert.equal(new Set(first.state.items.map(i => i.id)).size, 4, "Every line has its own id");
assert.equal(R.mergeReading(R.EMPTY_REQUIREMENTS, rfp, out, info).state.items[0].id, first.state.items[0].id, "The same words get the same id in another browser");
assert.deepEqual(first.state.readings.map(r => [r.docId, r.pages, r.cost]), [["d1", 40, 0.03]]);

// ── A later reading keeps what people recorded ──
const [bond, proposal, fee, clause] = first.state.items;
let edited = R.updateRequirement(first.state, bond.id, { status: "done", note: "Surety letter in hand" });
edited = R.placeRequirement(edited, bond.id, { stage: "pre-award", department: "Pre-construction", phase: null });
assert.throws(() => R.placeRequirement(edited, bond.id, { stage: "post-award", department: null, phase: null }), /phase for a post-award/);
edited = R.updateRequirement(edited, fee.id, { status: "na" });
const v2 = { id: "d2", name: "RFP.pdf", series: "d1" };
const again = R.mergeReading(edited, v2, [
  { ...out[0], text: "PROVIDE a 5% bid bond!", page: 7 },
  { ...out[3], text: "Add a savings clause to the GMP amendment", page: 9, stage: "post-award", phase: "GMP" },
  { text: "Name a project executive", group: "Job requirements", due: null, page: 11, quote: "Name a project executive" },
], { ...info, at: "2026-11-05T10:00:00.000Z" });
assert.deepEqual([again.added, again.kept, again.missing], [1, 2, 1], "Two found again, one new, one no longer found");
const got = id => again.state.items.find(i => i.id === id);
assert.deepEqual([got(bond.id).status, got(bond.id).note, R.placementLabel(R.placementOf(got(bond.id))), got(bond.id).page, got(bond.id).docId], ["done", "Surety letter in hand", "Pre-construction", 7, "d2"], "Same words: status, note and the hand-set department stay, the source moves");
assert.equal(R.placementKey(R.placementOf(got(clause.id))), "post-award:GMP", "A line with no placement of its own takes the new reading's");
assert.equal(got(clause.id).text, clause.text, "Same quote in other words is the same line");
assert.equal(got(clause.id).page, 9);
assert.equal(got(proposal.id).missing, true, "A requirement the new version doesn't hold is flagged");
assert.equal(got(fee.id).missing, false, "One marked not applicable has nothing to check");
assert.deepEqual(again.state.readings.map(r => r.docId), ["d1", "d2"]);
assert.equal(R.mergeReading(again.state, v2, [{ ...out[1], page: 2 }], info).state.items.find(i => i.id === proposal.id).missing, false, "Found again: the flag clears");

// ── A reading with failed pages can't say what's gone ──
const partial = R.mergeReading(edited, v2, [], { ...info, failedPages: 8 });
assert.equal(partial.missing, 0);
assert(partial.state.items.every(i => !i.missing), "Lines on the pages it couldn't read aren't flagged");

// ── An addendum adds to the list, and doesn't take the RFP's lines ──
const addendum = { id: "a1", name: "Addendum 1.pdf", series: "a1" };
const added = R.mergeReading(first.state, addendum, [{ ...out[0], page: 2 }, { text: "Add a mock-up", group: "Job requirements", due: null, page: 3, quote: "Add a mock-up of the facade" }], info);
assert.deepEqual([added.added, added.kept, added.missing], [1, 1, 0], "Lines of another file aren't flagged");
assert.equal(added.state.items[0].docId, "d1", "A repeated line stays with the file it came from");

// ── Files to read ──
const file = (id, uploadedAt) => ({ id, uploadedAt });
assert.deepEqual(R.unreadFiles([file("x", "2026-02-01"), file("d1", "2026-01-01"), file("y", "2026-01-15")], first.state).map(f => f.id), ["y", "x"], "Unread, oldest first");
// The whole RFP is read (Danial, 7 Dec: "why does it say only first 150 pages are read"), and a file a reading stopped at
// 150 pages of is read again; one read whole, or cut off at today's limit, isn't.
const readOnce = extra => ({ ...first.state, readings: [{ ...first.state.readings[0], ...extra }] });
assert.equal(R.MAX_REQUIREMENT_PAGES, 1000);
assert.deepEqual(R.unreadFiles([file("d1", "2026-01-01")], readOnce({ capped: true })).map(f => f.id), ["d1"], "Cut off at 150 pages: read again");
assert.deepEqual(R.unreadFiles([file("d1", "2026-01-01")], readOnce({ capped: true, upTo: R.MAX_REQUIREMENT_PAGES })), [], "Cut off at today's limit: not again");
assert.deepEqual(R.unreadFiles([file("d1", "2026-01-01")], readOnce({ capped: false })), [], "Read whole: not again");
assert.deepEqual([R.readingLimit({}), R.readingLimit({ upTo: 1000 })], [150, 1000], "A reading says the limit it had");
const reread = R.mergeReading(readOnce({ capped: true }), rfp, out, { ...info, capped: false, upTo: R.MAX_REQUIREMENT_PAGES });
assert.deepEqual(reread.state.readings.map(r => [r.docId, r.capped, r.upTo]), [["d1", false, 1000]], "The new reading replaces the cut-off one");

// ── Due dates: a pre-award line without its own takes the project's (Marcel, 7 Dec: "it's still not setting the dates") ──
{
  const dates = { due: "2026-12-31", rfi: "2026-12-10" };
  const line = (text, extra = {}) => ({ text, group: "Proposal submission", due: null, stage: "pre-award", department: "Marketing", phase: null, ...extra });
  assert.equal(R.projectDue(line("Provide an executive summary of the proposal of no more than three pages."), dates), "2026-12-31", "With the proposal: the bid deadline");
  assert.equal(R.projectDue(line("Submit questions in writing to the contracting officer"), dates), "2026-12-10", "Questions: the RFI deadline");
  assert.equal(R.projectDue(line("Submit questions in writing"), { due: "2026-12-31", rfi: "" }), "2026-12-31", "No RFI deadline set: the bid deadline");
  assert.equal(R.projectDue(line("Attend an interview with the selection committee"), dates), null, "Interviews come after the proposal");
  assert.equal(R.projectDue(line("Provide a 5% bid bond", { due: "2026-12-20" }), dates), null, "A line's own date stays");
  assert.equal(R.projectDue(line("Submit monthly progress reports", { stage: "post-award", department: null, phase: "Post-GMP" }), dates), null, "Post-award lines take no project date");
  assert.equal(R.projectDue(line("Provide an executive summary"), { due: "", rfi: "" }), null, "No project dates: none");
  assert.deepEqual([R.dueOf(line("Provide a bid bond", { due: "2026-12-20" }), dates), R.dueOf(line("Provide a bid bond"), dates), R.dueOf(line("Provide a bid bond"))], ["2026-12-20", "2026-12-31", null]);
  const items = [{ ...line("Provide an executive summary"), id: "a", status: "open", note: "", origin: "ai", docId: "d", docName: "RFP.pdf", series: "d", page: 1, quote: "q", missing: false }];
  assert.equal(R.requirementSummary(items, "2027-01-05", dates).overdue, 1, "Past the bid deadline: past due");
  assert.equal(R.requirementSummary(items, "2027-01-05").overdue, 0, "Without the project's dates, only a line's own date counts");
  assert.equal(R.requirementRows(items, dates)[1][4], "2026-12-31", "The export carries the date shown");
}

// ── By hand ──
let hand = R.addRequirement(first.state, { text: "  Bring the site logistics plan ", group: "Job requirements", due: "2026-03-01" });
const mine = hand.items.at(-1);
assert.deepEqual([mine.text, R.placementKey(R.placementOf(mine)), mine.origin, mine.due, mine.page], ["Bring the site logistics plan", "other", "manual", "2026-03-01", 0], "Placed by its words");
assert.equal(R.placementKey(R.placementOf(R.addRequirement(first.state, { text: "x", group: "Job requirements", placement: { stage: "pre-award", department: "Marketing", phase: null } }).items.at(-1))), "pre-award:Marketing", "A chosen place wins");
assert.throws(() => R.addRequirement(first.state, { text: "   ", group: "Job requirements" }), /Write the requirement/);
assert.throws(() => R.addRequirement(first.state, { text: "provide a 5% BID bond", group: "Job requirements" }), /already on the list/);
assert.equal(R.mergeReading(hand, rfp, [line({ text: "Bring the site logistics plan!", quote: "A bid bond in the amount of 5%" })], info).state.items.find(i => i.id === mine.id).origin, "manual", "The AI finding a hand-added line leaves it as it is");

// ── Removing: never the AI's standing lines ──
assert.equal(R.removeRequirement(hand, bond.id).items.length, hand.items.length, "An AI line stays: mark it not applicable");
assert.equal(R.removeRequirement(hand, mine.id).items.length, hand.items.length - 1, "A hand-added line goes");
assert.equal(R.removeRequirement(again.state, proposal.id).items.some(i => i.id === proposal.id), false, "A line the file no longer holds goes");

// ── Filters, groups, totals, export ──
const list = again.state.items;
assert.deepEqual(R.filterRequirements(list, { place: "pre-award:Marketing" }).map(i => i.id), [proposal.id], "Bond was handed to Pre-construction");
assert.deepEqual(R.filterRequirements(list, { place: "pre-award:Pre-construction" }).map(i => i.id), [bond.id]);
assert.deepEqual(R.filterRequirements(list, { place: "post-award" }).map(i => i.id), [clause.id], "A whole stage");
assert.deepEqual(R.filterRequirements(list, { status: "done" }).map(i => i.id), [bond.id]);
assert.deepEqual(R.filterRequirements(list, { status: "missing" }).map(i => i.id), [proposal.id]);
assert.deepEqual(R.filterRequirements(list, { query: "SURETY in" }).map(i => i.id), [bond.id], "Searches the notes too, every word");
assert.deepEqual(R.requirementSections(list).map(s => [s.title, s.items.length, s.open]), [["Pre-award", 2, 1], ["GMP", 1, 1], ["Other", 2, 1]], "Pre-award, the phases in order, then Other; empty ones left out");
assert.deepEqual(R.requirementSections(list)[0].items.map(i => i.id), [proposal.id, bond.id], "Pre-award by department: Marketing before Pre-construction");
assert.deepEqual(R.requirementSections(hand.items).at(-1).items.map(i => i.origin), ["ai", "manual"], "Hand-added lines last");
const phased = R.requirementSections(["Post-GMP", "Concept design", "GMP", "Schematic design", "Design development"].reduce((s, phase, i) => R.addRequirement(s, { text: `line ${i}`, group: "Job requirements", placement: { stage: "post-award", department: null, phase } }), R.EMPTY_REQUIREMENTS).items);
assert.deepEqual(phased.map(s => s.title), [...R.PHASES], "Phase headings in the job's order");
const sum = R.requirementSummary(list, "2026-03-01");
assert.deepEqual([sum.total, sum.open, sum.done, sum.na, sum.missing, sum.overdue], [5, 3, 1, 1, 1, 1], "An open line past its date is overdue");
assert.deepEqual(sum.departments, [{ department: "Marketing", open: 1, total: 1 }, { department: "Pre-construction", open: 0, total: 1 }, { department: "Operations", open: 0, total: 0 }, { department: "Contracts & Compliance", open: 0, total: 0 }]);
assert.deepEqual(sum.stages, [{ stage: "pre-award", open: 1, total: 2 }, { stage: "post-award", open: 1, total: 1 }, { stage: "other", open: 1, total: 2 }]);
const rows = R.requirementRows(list);
assert.equal(rows.length, 6);
assert.deepEqual(rows[0].slice(0, 3), ["Stage", "Ball in court / phase", "Requirement"]);
assert.deepEqual(rows[2].slice(0, 7), ["Pre-award", "Pre-construction", bond.text, "Proposal submission", "", "Done", "Surety letter in hand"]);
assert(rows.some(r => String(r[5]).includes("not in the latest reading")), "The export says which lines the file no longer holds");
assert.equal(R.requirementRows(hand.items).at(-1)[7], "Added by hand");

// ── Lists saved before 4 Dec: a team someone changed is that line's department ──
const old = (text, group, team) => ({ text, group, team, due: null, page: 1, quote: text, id: text, status: "open", note: "", origin: "ai", docId: "d1", docName: "RFP.pdf", series: "d1", missing: false });
assert.equal(R.placementLabel(R.placementOf(old("Provide a preliminary project schedule", "Proposal submission", "Marketing"))), "Operations", "The team it started with: the rules decide");
assert.equal(R.placementLabel(R.placementOf(old("Provide a preliminary project schedule", "Proposal submission", "Contracts"))), "Contracts & Compliance", "Handed to Contracts by a person: stays there");
assert.equal(R.placementLabel(R.placementOf(old("Submit certified payrolls weekly", "Subcontractors & participation", "Marketing"))), "Post-GMP", "A team only matters before award");
assert.equal(R.placementKey(R.placementOf({ ...old("Name a project executive", "Job requirements"), stage: "post-award" })), "other", "After award with no phase to tell: Other, not lost");

console.log("RFP requirements checked: the AI's lines screened, pre-award by department and post-award by phase (AI or rules), readings merged keeping people's work, missing lines flagged, hand-added lines, filters, totals and export.");

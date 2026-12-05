// Compliance (Marcel's feedback log, 7 Nov): awarded subcontractors against the wage scale and certification targets.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const C = await import("../lib/compliance.ts");
const { EMPTY_KICKOFF } = await import("../lib/projects.ts");

const project = (extra = {}) => ({ certifications: ["CBE", "First Source"], certificationTargets: { CBE: 35 }, kickoff: { ...EMPTY_KICKOFF, wageScale: true, wageScaleType: "Davis Bacon Wages" }, value: 100_000_000, ...extra });
const award = (id, bidderId, company, amount, trade = "Drywall", code = "09 20 00", cancelled = null) => ({ id, packageId: `pkg-${id}`, bidderId, amount, cancelled, snapshot: { packageName: trade, packageCode: code, company: { name: company } } });
const directory = [
  { id: "dc", company: "District Drywall", certifications: [{ program: "CBE", percent: 100 }] },
  { id: "jv", company: "Capital JV", certifications: [{ program: "cbe", percent: 40 }, { program: "First Source", percent: 100 }] },
  { id: "none", company: "Northern Steel" },
];

// Marcel's worked example: 35% CBE of $100M is $35M; a 100% CBE sub awarded $1,000,000 counts all of it, $34M to go.
const one = C.complianceReport({ project: project(), budgetTotal: null, awards: [award("a1", "dc", "District Drywall", 1_000_000)], directory, state: C.EMPTY_COMPLIANCE });
const cbe = one.programs.find(p => p.program === "CBE");
assert.deepEqual([one.base, one.baseSource], [100_000_000, "project value"], "Without a budget, targets are shares of the project value");
assert.deepEqual([cbe.target, cbe.required, cbe.counted, cbe.shortfall, cbe.met, cbe.share], [35, 35_000_000, 1_000_000, 34_000_000, false, 1], "Marcel's example: $34M still needed");
const fs = one.programs.find(p => p.program === "First Source");
assert.deepEqual([fs.target, fs.required, fs.shortfall, fs.met, fs.unknown], [null, null, null, null, 1], "A program without a % required has no target, and the company's share isn't recorded");

// A joint venture counts its percent of the contract; cancelled awards drop off; a company found by name when its id differs.
const many = C.complianceReport({
  project: project(), budgetTotal: 80_000_000, directory, state: C.EMPTY_COMPLIANCE,
  awards: [award("a1", "dc", "District Drywall", 1_000_000), award("a2", "jv", "Capital JV", 2_500_000, "Concrete", "03 30 00"), award("a3", "old-id", "district drywall", 500_000, "Doors", "08 10 00"), award("a4", "none", "Northern Steel", 3_000_000, "Steel", "05 12 00"), award("a5", "dc", "District Drywall", 9_000_000, "Paint", "09 90 00", { by: "x", at: "y", reason: "z" })],
});
assert.deepEqual([many.base, many.baseSource], [80_000_000, "budget"], "The budget summary's total wins over the project value");
assert.deepEqual(many.rows.map(r => r.trade), ["Concrete", "Steel", "Doors", "Drywall"], "Rows in CSI order; the cancelled Paint award is gone");
assert.deepEqual(many.rows.find(r => r.trade === "Concrete").programs, [{ program: "CBE", percent: 40, counted: 1_000_000, source: "directory" }, { program: "First Source", percent: 100, counted: 2_500_000, source: "directory" }], "40% of $2.5M counts $1M; program names match whatever their case");
assert.equal(many.rows.find(r => r.trade === "Doors").companyId, "dc", "A company is found by name when its id doesn't match");
assert.deepEqual(many.rows.find(r => r.trade === "Steel").programs[0], { program: "CBE", percent: null, counted: null, source: null }, "No certification recorded: nothing counted");
const many35 = many.programs[0];
assert.deepEqual([many35.required, many35.counted, many35.shortfall, many35.share, many35.unknown], [28_000_000, 2_500_000, 25_500_000, 3.13, 1]);
assert.equal(C.complianceReport({ project: project({ value: 0 }), budgetTotal: 0, awards: [], directory, state: C.EMPTY_COMPLIANCE }).base, null, "No budget and no value: no base");
const met = C.complianceReport({ project: project({ certificationTargets: { CBE: 1 } }), budgetTotal: null, awards: [award("a1", "dc", "District Drywall", 1_000_000)], directory, state: C.EMPTY_COMPLIANCE });
assert.deepEqual([met.programs[0].met, met.programs[0].shortfall], [true, 0], "Met once counted reaches required");

// Wage scale compliance per awarded contract.
let state = C.setWageScaleCompliance(C.EMPTY_COMPLIANCE, ["a1", "a2"], "a1", "compliant", "Certified payrolls in", "Marcel", "2026-11-17T10:00:00Z");
state = C.setWageScaleCompliance(state, ["a1", "a2"], "a2", "not-compliant", undefined, "Marcel");
state = C.setWageScaleCompliance(state, ["a1", "a2"], "a1", null, undefined, "Marcel");
assert.deepEqual(state.records.find(r => r.awardId === "a1"), { awardId: "a1", wageScale: null, note: "Certified payrolls in", updatedAt: state.records.find(r => r.awardId === "a1").updatedAt, updatedBy: "Marcel" }, "Clearing the status keeps the note");
assert.throws(() => C.setWageScaleCompliance(state, ["a1"], "zz", "compliant", undefined, "Marcel"), /isn't awarded/);
assert.throws(() => C.setWageScaleCompliance(state, ["a1"], "a1", "maybe", undefined, "Marcel"), /Choose compliant/);
const wage = C.complianceReport({ project: project(), budgetTotal: null, directory, state, awards: [award("a1", "dc", "District Drywall", 1), award("a2", "jv", "Capital JV", 1, "Concrete", "03"), award("a3", "none", "Northern Steel", 1, "Steel", "05")] }).wageScale;
assert.deepEqual(wage, { required: true, type: "Davis Bacon Wages", compliant: 0, notCompliant: 1, unconfirmed: 2 });

// A company's certification percent lives on the directory company.
let dir = C.setCompanyCertification(directory, "none", "CBE", 100);
assert.deepEqual(dir.find(c => c.id === "none").certifications, [{ program: "CBE", percent: 100 }]);
dir = C.setCompanyCertification(dir, "jv", "CBE", 51);
assert.deepEqual(dir.find(c => c.id === "jv").certifications, [{ program: "First Source", percent: 100 }, { program: "CBE", percent: 51 }], "Setting a program again replaces it, whatever its case");
dir = C.setCompanyCertification(dir, "jv", "First Source", null);
assert.deepEqual(dir.find(c => c.id === "jv").certifications, [{ program: "CBE", percent: 51 }], "null clears it");
assert.equal(dir.find(c => c.id === "dc"), directory.find(c => c.id === "dc"), "Other companies are untouched");
assert.throws(() => C.setCompanyCertification(directory, "dc", "CBE", 120), /percent from 0 to 100/);
assert.throws(() => C.setCompanyCertification(directory, "nobody", "CBE", 10), /isn't in the subcontractor directory/);
assert.throws(() => C.setCompanyCertification(directory, "dc", " ", 10), /Name the certification/);

// What a company declared on its bid (the bid portal asks) counts until the directory has a confirmed percent.
const awarded = [{ ...award("b1", "none", "Northern Steel", 2_000_000, "Steel", "05"), submissionId: "s1", revisionNumber: 1 }, { ...award("b2", "dc", "District Drywall", 1_000_000), submissionId: "s2", revisionNumber: 2 }];
const subs = [
  { id: "s1", revisions: [{ number: 1, certifications: [{ program: "cbe", percent: 50 }] }, { number: 2, certifications: [{ program: "CBE", percent: 100 }] }] },
  { id: "s2", revisions: [{ number: 1 }, { number: 2, certifications: [{ program: "CBE", percent: 30 }] }] },
];
const declared = C.declaredByAward(awarded, subs);
assert.deepEqual(declared, { b1: [{ program: "cbe", percent: 50 }], b2: [{ program: "CBE", percent: 30 }] }, "The awarded revision's declaration, not a later one");
const withBids = C.complianceReport({ project: project(), budgetTotal: null, awards: awarded, directory, state: C.EMPTY_COMPLIANCE, declared });
assert.deepEqual(withBids.rows.find(r => r.trade === "Steel").programs[0], { program: "CBE", percent: 50, counted: 1_000_000, source: "bid" }, "Declared on the bid: counted, and marked as such");
assert.deepEqual(withBids.rows.find(r => r.trade === "Drywall").programs[0], { program: "CBE", percent: 100, counted: 1_000_000, source: "directory" }, "The directory's confirmed percent wins over the bid's");
assert.equal(withBids.programs[0].counted, 2_000_000);
assert.deepEqual(C.declaredByAward([{ ...awarded[0], submissionId: "gone" }], subs), {}, "No bid, nothing declared");

// Choosing between bidders: each one's share per program and the dollars it would count at its price.
assert.deepEqual(C.declaredOn(subs, "s1", 2), [{ program: "CBE", percent: 100 }], "The candidate's own revision");
assert.deepEqual(C.declaredOn(subs, "s1", 7), [{ program: "CBE", percent: 100 }], "Else its latest");
assert.deepEqual(C.declaredOn(subs, null, 1), []);
assert.deepEqual(C.bidderCertifications(["CBE", "First Source"], directory.find(c => c.id === "none"), [{ program: "CBE", percent: 100 }], 750_000),
  [{ program: "CBE", percent: 100, counted: 750_000, source: "bid" }, { program: "First Source", percent: null, counted: null, source: null }]);
assert.deepEqual(C.bidderCertifications(["CBE"], directory.find(c => c.id === "jv"), [{ program: "CBE", percent: 100 }], null), [{ program: "CBE", percent: 40, counted: null, source: "directory" }], "The directory's confirmed share wins; no price, no dollars");

// The directory's company form takes certifications as words.
assert.deepEqual(C.parseCertificationText("CBE 100, First Source; MBE 51%, cbe 20"), [{ program: "CBE", percent: 100 }, { program: "First Source", percent: 100 }, { program: "MBE", percent: 51 }], "A bare program is 100%; a repeat is ignored");
assert.deepEqual(C.parseCertificationText("  "), []);
assert.deepEqual(C.parseCertificationText("SBE: 12.5"), [{ program: "SBE", percent: 12.5 }]);
assert.throws(() => C.parseCertificationText("CBE 150"), /CBE: enter a percent from 0 to 100/);
assert.equal(C.certificationLabel([{ program: "CBE", percent: 100 }, { program: "SBE", percent: 12.5 }]), "CBE 100%, SBE 12.50%");
assert.deepEqual(C.parseCertificationText(C.certificationLabel([{ program: "CBE", percent: 100 }, { program: "SBE", percent: 12.5 }])), [{ program: "CBE", percent: 100 }, { program: "SBE", percent: 12.5 }], "The label reads back as it was");

// Export.
const rows = C.complianceRows(one);
assert.deepEqual(rows[0], ["Trade", "Code", "Subcontractor", "Contract value", "Wage scale", "CBE %", "CBE counted", "First Source %", "First Source counted", "Note"]);
assert.deepEqual(rows[1], ["Drywall", "09 20 00", "District Drywall", 1_000_000, "Not confirmed", 100, 1_000_000, "", "", ""]);
assert.deepEqual(rows.at(-2), ["CBE", 35, 35_000_000, 1_000_000, 1, 34_000_000]);

// ── Marcel, 4 Dec (item 6): the RFP's requirements, and every invited bidder against them ──
const req = (id, text, status = "open", page = 6) => ({ id, text, quote: text, page, docName: "RFP.pdf", status });
const lines = [
  req("r1", "CBE participation of 35% is required"),
  req("r2", "Pay Davis-Bacon prevailing wages on all work"),
  req("r3", "Sign a First Source Employment Agreement; 51% of new hires must be District residents"),
  req("r4", "Provide 20% MBE and 10% WBE participation"),
  req("r5", "Meet the SBE goal", "na"),
  req("r6", "Provide a 5% bid bond"),
];
const bare = { certifications: [], certificationTargets: {}, kickoff: { ...EMPTY_KICKOFF } };
const checks = C.complianceChecks(bare, lines);
assert.deepEqual(checks.map(c => [c.id, c.label, c.target, c.inProject, c.sources.map(s => s.id)]), [
  ["wage-scale", "Wage scale (Davis-Bacon)", null, false, ["r2"]],
  ["program:CBE", "CBE", 35, false, ["r1"]],
  ["program:MBE", "MBE", 20, false, ["r4"]],
  ["program:WBE", "WBE", 10, false, ["r4"]],
  ["program:First Source", "First Source", null, false, ["r3"]],
], "From the RFP's lines: the wage scale, each program with the share stated nearest it; First Source's 51% is hires, not work; a line marked not applicable counts for nothing");
const fromProject = C.complianceChecks(project(), lines);
assert.deepEqual(fromProject.map(c => [c.id, c.target, c.inProject]), [["wage-scale", null, true], ["program:CBE", 35, true], ["program:First Source", null, true], ["program:MBE", 20, false], ["program:WBE", 10, false]], "Project information's programs first, in its order, then the RFP's others");
assert.equal(fromProject[0].label, "Wage scale (Davis Bacon Wages)", "Project information names the wage scale");
assert.deepEqual(C.complianceChecks(project({ certifications: ["Certified Business Enterprise"], certificationTargets: { "Certified Business Enterprise": 30 } }), lines).filter(c => c.kind === "program").map(c => [c.label, c.target]), [["Certified Business Enterprise", 30], ["MBE", 20], ["WBE", 10], ["First Source", null]], "The same program by another name isn't listed twice; Project information's share wins");
assert.deepEqual(C.complianceChecks({ ...bare, kickoff: { ...EMPTY_KICKOFF, wageScale: false } }, lines).map(c => c.id).includes("wage-scale"), false, "Project information says there's no wage scale: none");
assert.deepEqual(C.complianceChecks(bare, []), [], "Nothing set and nothing read: nothing to check");

// The participation totals take the RFP's programs and wage scale; Project information wins.
const effective = C.withRfpRequirements(bare, checks);
assert.deepEqual([effective.certifications, effective.certificationTargets, effective.kickoff.wageScale, effective.kickoff.wageScaleType], [["CBE", "MBE", "WBE", "First Source"], { CBE: 35, MBE: 20, WBE: 10 }, true, "Davis-Bacon"]);
const set = project();
assert.equal(C.withRfpRequirements(set, C.complianceChecks(set, [])), set, "Nothing added: the same project");

// Invited bidders, by trade in CSI order.
const invitations = [
  { id: "i1", packageId: "dw", bidderId: "dc", status: "bidding" },
  { id: "i2", packageId: "dw", bidderId: "jv", status: "submitted" },
  { id: "i3", packageId: "conc", bidderId: "none", status: "invited" },
  { id: "i4", packageId: "conc", bidderId: "gone", status: "declined" },
  { id: "i5", packageId: "removed", bidderId: "dc", status: "invited" },
];
const packages = [{ id: "dw", name: "Drywall", code: "09 20 00" }, { id: "conc", name: "Concrete", code: "03 30 00" }, { id: "idle", name: "Roofing", code: "07 50 00" }];
const dir2 = [...directory.slice(0, 2), { id: "none", company: "Northern Steel", certifications: [{ program: "CBE", percent: 0 }] }];
const bids = [{ id: "s2", invitationId: "i2", revisions: [{ number: 1, certifications: [{ program: "MBE", percent: 100 }] }] }, { id: "s3", invitationId: "i3", revisions: [{ number: 1, certifications: [{ program: "MBE", percent: 100 }, { program: "WBE", percent: 0 }] }] }];
const two = [checks[0], checks[1], checks[2]];
let invited = C.invitedCompliance({ checks: two, invitations, packages, directory: dir2, submissions: bids, state: C.EMPTY_COMPLIANCE });
assert.deepEqual(invited.groups.map(g => [g.trade, g.rows.map(r => r.company)]), [["Concrete", ["Company not in the directory", "Northern Steel"]], ["Drywall", ["Capital JV", "District Drywall"]]], "By trade in CSI order, companies by name; a removed package and one with no invitations aren't listed");
const cell = (company, checkId) => invited.groups.flatMap(g => g.rows).find(r => r.company === company).checks.find(c => c.checkId === checkId);
assert.deepEqual([cell("District Drywall", "program:CBE").status, cell("District Drywall", "program:CBE").source, cell("District Drywall", "program:CBE").detail], ["compliant", "directory", "CBE 100% in the directory"], "The directory's share says it");
assert.deepEqual([cell("Capital JV", "program:CBE").status, cell("Capital JV", "program:CBE").percent], ["compliant", 40], "A joint venture's share above 0 counts");
assert.deepEqual([cell("Northern Steel", "program:CBE").status, cell("Northern Steel", "program:CBE").source], ["not-compliant", "directory"], "A recorded 0 is not compliant");
assert.deepEqual([cell("Capital JV", "program:MBE").status, cell("Capital JV", "program:MBE").source, cell("Capital JV", "program:MBE").detail], ["compliant", "bid", "MBE 100% declared on the bid"], "What its bid declared, when the directory doesn't say");
assert.deepEqual([cell("District Drywall", "program:MBE").status, cell("District Drywall", "program:MBE").detail], ["unknown", "Not recorded in the directory"], "Nothing known: Unknown, never assumed");
assert.deepEqual([cell("Company not in the directory", "program:CBE").status, cell("Company not in the directory", "program:CBE").detail], ["unknown", "Not in the directory"]);
assert.deepEqual(invited.groups.flatMap(g => g.rows).map(r => r.checks[0].status), ["unknown", "unknown", "unknown", "unknown"], "The wage scale only from a person");
assert.deepEqual([invited.bidders, invited.compliant, invited.notCompliant, invited.unknown], [4, 0, 1, 3], "Overall: one not compliant is not compliant; any unknown is unknown");

// By hand, when the data can't tell; a mark wins over the data and comes off again.
const bidderIds = invitations.map(i => i.bidderId), checkIds = two.map(c => c.id);
let marked = C.setBidderMark(C.EMPTY_COMPLIANCE, bidderIds, checkIds, "dc", "wage-scale", "compliant", "Marcel", "2026-12-04T10:00:00Z");
marked = C.setBidderMark(marked, bidderIds, checkIds, "dc", "program:MBE", "compliant", "Marcel");
marked = C.setBidderMark(marked, bidderIds, checkIds, "none", "program:CBE", "compliant", "Marcel");
assert.deepEqual(marked.marks.map(m => m.id), ["dc|wage-scale", "dc|program:MBE", "none|program:CBE"], "One mark per company and requirement, with an id for shared saving");
invited = C.invitedCompliance({ checks: two, invitations, packages, directory: dir2, submissions: bids, state: marked });
assert.deepEqual([cell("District Drywall", "wage-scale").status, cell("District Drywall", "wage-scale").source, cell("District Drywall", "wage-scale").detail], ["compliant", "hand", "Marked by Marcel"]);
assert.equal(invited.groups.find(g => g.trade === "Drywall").rows.find(r => r.company === "District Drywall").overall, "compliant", "Every requirement met");
assert.deepEqual([cell("Northern Steel", "program:CBE").status, cell("Northern Steel", "program:CBE").auto], ["compliant", "not-compliant"], "A person's mark wins; the data's answer is kept beside it");
marked = C.setBidderMark(marked, bidderIds, checkIds, "none", "program:CBE", null, "Marcel");
assert.equal(C.markFor(marked, "none", "program:CBE"), null, "null takes the mark off");
assert.throws(() => C.setBidderMark(marked, bidderIds, checkIds, "nobody", "wage-scale", "compliant", "Marcel"), /isn't invited/);
assert.throws(() => C.setBidderMark(marked, bidderIds, checkIds, "dc", "program:XYZ", "compliant", "Marcel"), /isn't on this project/);
assert.throws(() => C.setBidderMark(marked, bidderIds, checkIds, "dc", "wage-scale", "maybe", "Marcel"), /Choose compliant/);
assert.deepEqual(C.setWageScaleCompliance(marked, ["a1"], "a1", "compliant", undefined, "Marcel").marks, marked.marks, "Recording an award's wage scale keeps the bidders' marks");
assert.equal(C.markFor(C.EMPTY_COMPLIANCE, "dc", "wage-scale"), null, "Saved before 4 Dec: no marks");

// An awarded bidder's wage scale record shows until someone marks the bidder.
const awardState = C.setWageScaleCompliance(C.EMPTY_COMPLIANCE, ["aw"], "aw", "not-compliant", undefined, "Marcel");
const withAward = C.invitedCompliance({ checks: two, invitations, packages, directory: dir2, awards: [award("aw", "jv", "Capital JV", 1, "Drywall", "09"), { ...award("old", "dc", "District Drywall", 1), cancelled: { by: "x" } }].map(a => ({ ...a, packageId: "dw" })), state: awardState });
const jv = withAward.groups.find(g => g.trade === "Drywall").rows.find(r => r.company === "Capital JV").checks[0];
assert.deepEqual([jv.status, jv.source], ["not-compliant", "award"]);
assert.equal(withAward.groups.find(g => g.trade === "Drywall").rows.find(r => r.company === "District Drywall").checks[0].source, null, "A cancelled award says nothing");

// The export adds the invited bidders.
const exported = C.complianceRows(one, invited);
const at = exported.findIndex(r => r[0] === "Invited bidders");
assert.deepEqual(exported[at], ["Invited bidders", "Code", "Company", "Invitation", "Wage scale (Davis-Bacon)", "CBE", "MBE", "Overall"]);
assert.deepEqual(exported[at + 1].slice(0, 4), ["Concrete", "03 30 00", "Company not in the directory", "declined"]);
assert.equal(C.complianceRows(one).length, rows.length, "Without invited bidders the export is as before");

console.log(`Compliance checked: Marcel's 35% CBE example, joint ventures, cancelled awards, budget vs project value, wage scale, directory percents, export; the RFP's requirements and every invited bidder against them, marked by hand when the data can't tell.`);

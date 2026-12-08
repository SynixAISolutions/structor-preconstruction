import assert from "node:assert/strict";
import { demoProject, loadProjects, normalizeProject, parseProjectForm, sampleProjectRecords, squareFeetLabel, STANDARD_MILESTONES } from "../lib/projects.ts";
import { caretAfterDigits, dateLabel, displayDate, groupDigits } from "../lib/format.ts";
import { initialDrawings, initialSpecSections, initialSpecs } from "../lib/data/preconstruction.ts";
import { CSI_DIVISIONS, csiDivision } from "../lib/csi.ts";
import { register } from "node:module";
import { SAMPLE_PROJECT_ID, draftStorageKey, getActiveProjectId, projectScopedKey, startingDraft } from "../lib/project-scope.ts";

register("./ts-resolver.mjs", import.meta.url);
const { initialMilestones } = await import("../lib/data/commercial.ts");

const form = (fields) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const item of [].concat(v)) f.append(k, item);
  return f;
};
const valid = { name: "Jelleff Recreation Center", location: "Washington, DC", type: "Community & recreation", value: "$18,400,000", workType: "renovation", squareFeet: "42,500", taxStatus: "non-taxable", estimateStage: "concept", deliveryMethod: "cmar" };

// Samples satisfy the record invariants.
for (const p of sampleProjectRecords) {
  assert(p.squareFeet > 0 && squareFeetLabel(p.squareFeet).endsWith(" SF"), `${p.id}: sample must record its area`);
  assert(!("size" in p), `${p.id}: the legacy size string is gone; area lives in squareFeet`);
  assert.equal(p.workType, null, `${p.id}: sample work type is not known and must stay "not recorded"`);
}

// Jelleff carries its real facts (Marcel's DD Budget and precon write-up).
const jelleff = sampleProjectRecords.find(p => p.id === "jelleff");
assert.deepEqual([jelleff.squareFeet, jelleff.architect, jelleff.value, jelleff.due, jelleff.rfi, jelleff.start, jelleff.certifications, jelleff.taxStatus], [26500, "Architect of record", 33328991, "2026-02-02", "2026-01-20", "2026-06-01", ["First Source"], null]);
// A browser that saved the old placeholder Jelleff gets the real one; edited records and own projects are untouched.
const placeholder = { id: "jelleff", name: "Jelleff Recreation Center", location: "Washington, DC", type: "Community & recreation", status: "Preconstruction", value: 18400000, size: "42,500 SF", architect: "Project design team", description: "", due: "2026-10-02", rfi: "", start: "", finish: "" };
const stored = (list) => { globalThis.localStorage = { getItem: () => JSON.stringify(list), setItem() {} }; const out = loadProjects(); delete globalThis.localStorage; return out; };
const upgraded = stored([placeholder, { id: "mine", name: "Mine", architect: "Project design team" }]);
assert.deepEqual([upgraded[0].squareFeet, upgraded[0].architect, upgraded[1].name, upgraded[1].architect], [26500, "Architect of record", "Mine", "Project design team"]);
assert.deepEqual([stored([{ ...placeholder, architect: "Our architect" }])[0].squareFeet, stored([{ ...placeholder, architect: "Our architect" }])[0].architect], [42500, "Our architect"], "An edited Jelleff record is kept as saved");

// A record saved before the 20 Sep fields is upgraded, not rejected.
const legacy = normalizeProject({ id: "old", name: "Old job", location: "DC", type: "Education", status: "Bidding", value: 5, size: "42,500 SF", architect: "A", description: "", due: "2026-10-02", rfi: "", start: "", finish: "" });
assert.equal(legacy.squareFeet, 42500);
assert.deepEqual([legacy.workType, legacy.taxStatus, legacy.certifications, legacy.team, legacy.status], [null, null, [], [], "Bidding"]);
assert.equal(normalizeProject({ id: "x", name: "x", value: -3 }).value, 0, "Negative stored value is not trusted");

// Valid single-type project: whole area belongs to that work type; money parses with $ and commas.
const single = parseProjectForm(form({ ...valid, certifications: ["CBE", "First Source", "CBE", " "], teamName: ["Marcel Khoury", "", "Rawad"], teamRole: ["Project manager", "Ignored", "Estimator"] }));
assert.deepEqual(single.errors, {});
assert.equal(single.project.value, 18400000);
assert.deepEqual([single.project.squareFeet, single.project.renovationSquareFeet, single.project.additionSquareFeet], [42500, 42500, 0]);
assert.deepEqual(single.project.certifications, ["CBE", "First Source"], "Certifications are trimmed and de-duplicated");
assert.deepEqual(single.project.team, [{ name: "Marcel Khoury", role: "Project manager" }, { name: "Rawad", role: "Estimator" }], "Team rows keep name/role pairing and drop blank names");
assert.equal(squareFeetLabel(single.project.squareFeet), "42,500 SF");

// Delivery method (Marcel, 24 Oct): required on the form; decides whether an RFP is expected.
assert.equal(single.project.deliveryMethod, "cmar");
assert.equal(parseProjectForm(form({ ...valid, deliveryMethod: "" })).errors.deliveryMethod, "Choose hard bid, CM at-risk or design-build.");
assert.equal(parseProjectForm(form({ ...valid, deliveryMethod: "negotiated" })).errors.deliveryMethod, "Choose hard bid, CM at-risk or design-build.", "Only the three methods are accepted");
assert.deepEqual(sampleProjectRecords.map(p => p.deliveryMethod), ["cmar", "cmar", "hard-bid"], "Projects 1 and 2 are GMP jobs; Project 3 is a hard bid");
assert.equal(normalizeProject({ id: "jelleff", name: "Project 1" }).deliveryMethod, "cmar", "A sample saved before delivery methods existed gets the sample's");
assert.equal(normalizeProject({ id: "mine", name: "Mine" }).deliveryMethod, null, "Any other old record stays not recorded");
assert.equal(normalizeProject({ id: "jelleff", name: "Project 1", deliveryMethod: null }).deliveryMethod, null, "A method cleared on purpose stays cleared");
assert.equal(normalizeProject({ id: "x", name: "x", deliveryMethod: "design-build" }).deliveryMethod, "design-build");
assert(!("size" in legacy), "Migration drops the legacy size string");

// New construction: a ground-up building has area but no renovation/addition split.
const ground = parseProjectForm(form({ ...valid, workType: "new" })).project;
assert.deepEqual([ground.workType, ground.squareFeet, ground.renovationSquareFeet, ground.additionSquareFeet], ["new", 42500, 0, 0]);

// "Both": total is the sum of the two areas; the separate total field is ignored.
const both = parseProjectForm(form({ ...valid, workType: "both", squareFeet: "1", renovationSquareFeet: "30000", additionSquareFeet: "12,500" }));
assert.deepEqual([both.project.squareFeet, both.project.renovationSquareFeet, both.project.additionSquareFeet], [42500, 30000, 12500]);
assert.deepEqual(Object.keys(parseProjectForm(form({ ...valid, workType: "both" })).errors).sort(), ["additionSquareFeet", "renovationSquareFeet"]);

// Required fields, each with its own message, and no project returned.
const empty = parseProjectForm(form({}));
assert.equal(empty.project, undefined);
assert.deepEqual(Object.keys(empty.errors).sort(), ["deliveryMethod", "estimateStage", "location", "name", "squareFeet", "taxStatus", "type", "workType"]);
assert.equal(parseProjectForm(form({ ...valid, value: "" })).project.value, 0, "Blank value is allowed");
assert(parseProjectForm(form({ ...valid, value: "lots" })).errors.value);
assert(parseProjectForm(form({ ...valid, squareFeet: "0" })).errors.squareFeet);
assert(parseProjectForm(form({ ...valid, workType: "new build" })).errors.workType);

// Date rules.
assert(parseProjectForm(form({ ...valid, due: "2026-10-02", rfi: "2026-10-03" })).errors.rfi, "RFI deadline after bid deadline is rejected");
assert.deepEqual(parseProjectForm(form({ ...valid, due: "2026-10-02", rfi: "2026-10-02" })).errors, {});
assert(parseProjectForm(form({ ...valid, start: "2027-02-01", finish: "2027-01-01" })).errors.finish);
assert(parseProjectForm(form({ ...valid, due: "October" })).errors.due);

// Editing keeps identity, status and creation date.
const edited = parseProjectForm(form({ ...valid, name: "Renamed" }), single.project).project;
assert.deepEqual([edited.id, edited.status, edited.createdAt, edited.name], [single.project.id, single.project.status, single.project.createdAt, "Renamed"]);

// Blank or invalid dates never render "Invalid Date".
for (const bad of ["", "2026-13-45", "soon"]) {
  assert.equal(displayDate(bad), "Not set");
  assert.equal(dateLabel(bad), "Not set");
}
assert.equal(displayDate("2026-10-02"), "Oct 2, 2026");

// Project scope: each project keeps its own drafts; the sample keeps its original keys.
assert.equal(getActiveProjectId(), SAMPLE_PROJECT_ID, "Outside the browser the sample project is open");
assert.equal(draftStorageKey(SAMPLE_PROJECT_ID, "budget"), "structor-ui-budget", "Sample drafts keep their pre-scoping keys");
assert.equal(draftStorageKey("p2", "budget"), "structor-ui-p2:budget");
assert.equal(draftStorageKey("p2", "directory"), "structor-ui-directory", "The subcontractor directory is organization-wide");
assert.equal(draftStorageKey("p2", "portal-profile"), "structor-ui-portal-profile");
assert.equal(draftStorageKey("p2", "budget-history"), draftStorageKey("p3", "budget-history"), "Comparable budgets are shared while project cost plans remain isolated");
assert.equal(startingDraft(SAMPLE_PROJECT_ID, "schedule", initialMilestones), initialMilestones, "The sample project starts from the sample data");
assert.deepEqual(startingDraft("p2", "schedule", initialMilestones), [], "A new project must not start with Jelleff's schedule");
assert.deepEqual([startingDraft("p2", "contract-price", 498000), startingDraft("p2", "contract-bidder", "Capital Demolition"), startingDraft("p2", "contract-created", true)], [0, "", false]);
assert.deepEqual(startingDraft("p2", "nested", { price: "9", answers: [1], meta: { ok: true } }), { price: "", answers: [], meta: { ok: false } });
assert.equal(startingDraft("p2", "directory", initialMilestones), initialMilestones, "Organization-wide drafts are the same for every project");
assert.deepEqual([projectScopedKey("active", SAMPLE_PROJECT_ID), projectScopedKey("active", "p2")], ["active", "active:p2"], "Bid-leveling workspace is stored per project");

// Registers: drawing sheet numbers and spec section numbers are unique; every spec section
// is a real MasterFormat number; every submittal requirement points at a listed section.
const uniq = (values, message) => assert.equal(new Set(values).size, values.length, message);
uniq(initialDrawings.map(d => d.id), "Drawing sheet numbers must be unique");
uniq(initialSpecSections.map(s => s.id), "Specification section numbers must be unique");
for (const s of initialSpecSections) {
  assert(csiDivision(s.id), `${s.id}: not a MasterFormat section number`);
  assert(/^\d{4}-\d{2}-\d{2}$/.test(s.date) && /^\d{4}-\d{2}-\d{2}$/.test(s.received) && s.received >= s.date, `${s.id}: dates must be ISO and received on/after issue`);
}
const sections = new Set(initialSpecSections.map(s => s.id));
for (const item of initialSpecs) assert(sections.has(item.section), `Submittal requirement ${item.id} references ${item.section}, which is not in the list of specifications`);
assert.equal(csiDivision("09 65 19"), "09");
assert.equal(csiDivision("096519"), "09");
for (const bad of ["", "9 65 19", "15 10 00", "Division 09"]) assert.equal(csiDivision(bad), undefined, `${bad}: must not parse as a section`);
assert.equal(Object.keys(CSI_DIVISIONS).length, 35, "MasterFormat has 35 divisions in use");

// The kickoff (Marcel's write-up): extra dates and rules; old records and forms without the fields keep working.
assert.deepEqual(normalizeProject({ id: "jelleff", name: "Jelleff Recreation Center" }).kickoff, sampleProjectRecords[0].kickoff, "A Jelleff record saved before kickoffs gets Marcel's kickoff");
assert.equal(normalizeProject({ id: "jelleff", name: "J", kickoff: { minBidders: 2 } }).kickoff.minBidders, 2, "A saved kickoff is kept");
assert.deepEqual(normalizeProject({ id: "old", name: "Old" }).kickoff, { scopesDue: "", rfiResponses: "", drawingFlip: "", jobWalk: "", jobWalkNote: "", minBidders: 3, wageScale: null, wageScaleType: "" }, "Records from before kickoffs get the empty one");
assert.deepEqual(normalizeProject({ id: "k", name: "K", kickoff: { scopesDue: "Jan 26", minBidders: 40, wageScale: "yes", jobWalk: " On request " } }).kickoff, { scopesDue: "", rfiResponses: "", drawingFlip: "", jobWalk: "", jobWalkNote: "On request", minBidders: 3, wageScale: null, wageScaleType: "" }, "Bad stored values are not trusted; the job walk's old words become its note");
assert.deepEqual(sampleProjectRecords[0].kickoff.jobWalkNote, "N/A unless requested by your subcontractors", "Jelleff's job walk words are its note");
const jel = sampleProjectRecords[0];
const keptKickoff = parseProjectForm(form({ ...valid }), jel).project.kickoff;
assert.deepEqual(keptKickoff, jel.kickoff, "A form without kickoff inputs keeps the saved kickoff");
const withKickoff = parseProjectForm(form({ ...valid, due: "2026-02-02", scopesDue: "2026-01-26", rfiResponses: "2026-01-27", drawingFlip: "", minBidders: "4", wageScale: "no", wageScaleType: "Davis-Bacon", jobWalk: "2026-01-22", jobWalkNote: "Thursday 10am at the front gate" }), jel).project.kickoff;
assert.deepEqual([withKickoff.scopesDue, withKickoff.drawingFlip, withKickoff.minBidders, withKickoff.wageScale, withKickoff.wageScaleType, withKickoff.jobWalk, withKickoff.jobWalkNote], ["2026-01-26", "", 4, false, "", "2026-01-22", "Thursday 10am at the front gate"], "Inputs that are present set the kickoff, even to empty; a wage scale type needs a wage scale");
assert.equal(parseProjectForm(form({ ...valid, due: "2026-02-02", scopesDue: "2026-02-05" })).errors.scopesDue, "Scopes go to subcontractors before the bid due date.");
assert.equal(parseProjectForm(form({ ...valid, rfiResponses: "next week" })).errors.rfiResponses, "Use a valid date.");
assert.match(parseProjectForm(form({ ...valid, minBidders: "0" })).errors.minBidders, /from 1 to 10/);

// Marcel's feedback log, 7 Nov.
// 1. GMP and IFC are estimate stages (with construction documents before them).
for (const stage of ["cd", "gmp", "ifc"]) assert.equal(parseProjectForm(form({ ...valid, estimateStage: stage })).project?.estimateStage, stage, `${stage} is an estimate stage`);
assert.equal(normalizeProject({ id: "g", name: "G", estimateStage: "gmp" }).estimateStage, "gmp");
// 2. Money and areas typed with commas parse (the form puts them in as you type).
assert.equal(groupDigits("1250000"), "1,250,000");
assert.equal(groupDigits("$18,400,000.00x"), "1,840,000,000", "Only digits are kept: a whole number field");
assert.equal(groupDigits("0042500"), "42,500");
assert.equal(groupDigits(""), "");
assert.equal(groupDigits("0"), "0");
assert.equal(caretAfterDigits("1,250,000", 4), 5, "The caret stays after the fourth digit, past the comma");
assert.equal(caretAfterDigits("1,250", 0), 0);
assert.equal(parseProjectForm(form({ ...valid, value: "33,328,991", squareFeet: "26,500" })).project.squareFeet, 26500);
// 3. RFI responses can't come before the pre-bid RFI deadline.
assert.match(parseProjectForm(form({ ...valid, rfi: "2026-01-20", rfiResponses: "2026-01-19" })).errors.rfiResponses, /can't come before the pre-bid RFI deadline/);
assert.equal(parseProjectForm(form({ ...valid, rfi: "2026-01-20", rfiResponses: "2026-01-20" })).errors.rfiResponses, undefined, "On the deadline itself is fine");
// 5. The job walk is a date, on or before the bid deadline.
assert.equal(parseProjectForm(form({ ...valid, jobWalk: "Thursday" })).errors.jobWalk, "Use a valid date.");
assert.match(parseProjectForm(form({ ...valid, due: "2026-02-02", jobWalk: "2026-02-03" })).errors.jobWalk, /on or before the bid deadline/);
assert.equal(normalizeProject({ id: "w", name: "W", kickoff: { jobWalk: "2026-01-22" } }).kickoff.jobWalk, "2026-01-22", "A saved job walk date stays a date");
// 6. A wage scale says which one.
assert.equal(parseProjectForm(form({ ...valid, wageScale: "yes", wageScaleType: " Davis Bacon Wages " })).project.kickoff.wageScaleType, "Davis Bacon Wages");
assert.equal(normalizeProject({ id: "w", name: "W", kickoff: { wageScale: false, wageScaleType: "Davis-Bacon" } }).kickoff.wageScaleType, "", "No wage scale, no type");
// 7. Certifications carry the share each requires.
const certified = parseProjectForm(form({ ...valid, certifications: ["CBE", "First Source", "CBE"], certificationPercent: ["35", "", "50"] }));
assert.deepEqual([certified.project.certifications, certified.project.certificationTargets], [["CBE", "First Source"], { CBE: 35 }], "A blank percent sets no target; the first row for a program wins");
assert.match(parseProjectForm(form({ ...valid, certifications: ["CBE"], certificationPercent: ["135"] })).errors.certificationPercent, /CBE requires as a percent from 0 to 100/);
assert.deepEqual(parseProjectForm(form({ ...valid, certifications: ["CBE"], certificationPercent: ["35%"] })).project.certificationTargets, { CBE: 35 }, "A typed % sign is fine");
const keptTargets = parseProjectForm(form({ ...valid, certifications: ["CBE"] }), { ...jel, certifications: ["CBE"], certificationTargets: { CBE: 35 } }).project.certificationTargets;
assert.deepEqual(keptTargets, { CBE: 35 }, "A form without percent inputs keeps the saved targets");
assert.deepEqual(normalizeProject({ id: "c", name: "C", certifications: ["CBE"], certificationTargets: { CBE: 35, MBE: 10, SBE: "x" } }).certificationTargets, { CBE: 35 }, "Targets are kept only for the project's own programs, as numbers");
// 4. Project milestones: the standard list to start, demolition start moved in, never before construction start.
const fresh = parseProjectForm(form({ ...valid })).project;
assert.equal(fresh.milestones.length, STANDARD_MILESTONES.length, "A new project starts with Marcel's milestone list");
assert(fresh.milestones.every(m => m.start === ""), "Its dates are left for later");
assert.equal(STANDARD_MILESTONES[0], "Interior gut or selective demolition");
assert.deepEqual(normalizeProject({ id: "d", name: "D", kickoff: { demolitionStart: "2027-03-15" } }).milestones[0], { name: "Interior gut or selective demolition", start: "2027-03-15" }, "An old demolition start becomes the demolition milestone");
const planned = parseProjectForm(form({ ...valid, start: "2027-03-01", milestoneName: ["Earthwork", "  ", "Steel erection"], milestoneStart: ["2027-03-10", "2027-04-01", ""] })).project;
assert.deepEqual(planned.milestones, [{ name: "Earthwork", start: "2027-03-10" }, { name: "Steel erection", start: "" }], "Unnamed rows are dropped; dates are optional");
assert.match(parseProjectForm(form({ ...valid, start: "2027-03-01", milestoneName: ["Earthwork", "Site demolition"], milestoneStart: ["2027-02-20", "2027-02-25"] })).errors.milestones, /^Earthwork, Site demolition can't start before the construction start, Mar 1, 2027\.$/);
assert.equal(parseProjectForm(form({ ...valid, milestoneName: ["Earthwork"], milestoneStart: ["2027-02-20"] })).errors.milestones, undefined, "Without a construction start there's nothing to be early for");
assert.deepEqual(parseProjectForm(form({ ...valid }), { ...jel, milestones: [{ name: "Raze", start: "2026-05-01" }] }).project.milestones, [{ name: "Raze", start: "2026-05-01" }], "A form without milestone inputs keeps the saved ones");
// Work days beside each start (Marcel, 7 Dec), counted Monday to Saturday; never past the expected completion.
{
  const { milestoneEnd } = await import("../lib/projects.ts");
  const timed = parseProjectForm(form({ ...valid, start: "2027-01-04", finish: "2027-12-31", milestoneName: ["Earthwork", "Steel erection"], milestoneStart: ["2027-01-04", ""], milestoneDays: ["45", ""] }));
  assert.equal(timed.errors.milestones, undefined);
  assert.deepEqual(timed.project.milestones, [{ name: "Earthwork", start: "2027-01-04", days: 45 }, { name: "Steel erection", start: "" }]);
  assert.equal(milestoneEnd(timed.project.milestones[0]), "2027-02-24", "45 work days, Sundays off");
  assert.equal(milestoneEnd({ name: "x", start: "", days: 5 }), "", "No start: no end yet");
  assert.match(parseProjectForm(form({ ...valid, start: "2027-01-04", finish: "2027-12-31", milestoneName: ["Earthwork"], milestoneStart: ["2027-01-04"], milestoneDays: ["4.5"] })).errors.milestones, /Give Earthwork a whole number of work days, from 1 to 2000/);
  assert.match(parseProjectForm(form({ ...valid, start: "2027-01-04", finish: "2027-02-01", milestoneName: ["Earthwork"], milestoneStart: ["2027-01-04"], milestoneDays: ["45"] })).errors.milestones, /^Earthwork would end Feb 24, 2027, after the expected completion, Feb 1, 2027/);
  assert.deepEqual(normalizeProject({ id: "d", name: "D", milestones: [{ name: "A", start: "2027-01-04", days: 10 }, { name: "B", start: "", days: -2 }, { name: "C", start: "", days: 2.5 }] }).milestones, [{ name: "A", start: "2027-01-04", days: 10 }, { name: "B", start: "" }, { name: "C", start: "" }], "Saved days kept when they are whole and positive");
}
// 9. An empty RFP file input keeps the RFP already recorded.
const emptyFile = new File([], "");
assert.equal(parseProjectForm(form({ ...valid, rfp: emptyFile }), { ...jel, rfpFileName: "RFP.pdf" }).project.rfpFileName, "RFP.pdf");

console.log(`Records checked: ${sampleProjectRecords.length} sample projects, form validation, area split, legacy upgrade, blank dates, project scope; ${initialDrawings.length} drawings, ${initialSpecSections.length} spec sections.`);

assert.equal(legacy.estimateStage, null, "Old records keep their unknown estimate stage; status is not the stage");
assert.equal(single.project.estimateStage, "concept");
assert(parseProjectForm(form({ ...valid, estimateStage: "Bidding" })).errors.estimateStage);

// "Create a demo project": random details the form accepts, for any random draw.
const seeded = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const demos = Array.from({ length: 200 }, (_, i) => demoProject(seeded(((i + 1) * 48271 * 9973) % 2147483647 || 1), new Date("2026-10-28T12:00:00Z")));
assert.ok(demos.every(d => d.name.startsWith("Demo · ") && d.location && d.type && d.workType && d.taxStatus && d.estimateStage && d.deliveryMethod), "Every demo project fills in what the form requires");
assert.ok(demos.every(d => d.squareFeet >= 12_000 && d.squareFeet <= 90_000 && d.value > 0), "Demo areas and values are realistic");
assert.ok(demos.every(d => d.workType !== "both" || d.renovationSquareFeet + d.additionSquareFeet === d.squareFeet), "A renovation-and-addition demo splits its area");
assert.ok(demos.every(d => d.rfi < d.due && d.due > "2026-10-28" && d.start > d.due && d.finish > d.start), "Demo dates are in order and in the future");
assert.equal(new Set(demos.map(d => d.id)).size, demos.length, "Each demo project has its own id");
assert.ok(new Set(demos.map(d => d.name)).size > 20 && new Set(demos.map(d => d.workType)).size === 4, "Demo projects vary");
assert.deepEqual(demos[0].team, [{ name: "Marcel Khoury", role: "Estimator" }]);

// Deleting a project (19 Nov): "delete" typed to confirm; the record stays as a marker no screen shows.
{
  const P = await import("../lib/projects.ts");
  assert.deepEqual(["delete", " Delete ", "DELETE", "delet", "delete it", ""].map(P.deleteConfirmed), [true, true, true, false, false, false]);
  const kept = sampleProjectRecords[1], gone = P.deletedProject(sampleProjectRecords[2], "Danial", "2026-11-19T12:00:00.000Z");
  assert.deepEqual(gone.deleted, { at: "2026-11-19T12:00:00.000Z", by: "Danial" });
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(gone))).deleted, gone.deleted, "The marker survives storage");
  assert.equal(normalizeProject(kept).deleted, undefined);
  assert.deepEqual(P.liveProjects([kept, gone]).map(p => p.id), [kept.id], "No screen shows a deleted project");
  assert.deepEqual(P.withMarkers([kept], [kept, gone]).map(p => [p.id, !!p.deleted]), [[kept.id, false], [gone.id, true]], "Saving the screens' list keeps the marker");
  assert.deepEqual(P.withMarkers([kept], "junk").map(p => p.id), [kept.id]);
  assert.equal(P.KEPT_PROJECT_ID, SAMPLE_PROJECT_ID, "The built-in sample can't be deleted");
}
console.log("Project deletion checked: the typed word, the marker kept through storage and saves, deleted projects hidden, the sample kept.");

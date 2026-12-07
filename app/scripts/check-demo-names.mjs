import assert from "node:assert/strict";
import { renameDemoNames, renameDemoNamesDeep, renameForProject, renameSavedDemoNames } from "../lib/demo-names.ts";
import { sampleProjectRecords } from "../lib/projects.ts";

// Marcel (24 Oct): no real project names in a demo. The samples are generic...
assert.deepEqual(sampleProjectRecords.map(p => p.name), ["Project 1", "Project 2", "Project 3"]);
const shown = JSON.stringify(sampleProjectRecords);
for (const real of ["Jelleff", "Whittier", "DLR Group", "General Services", "3265 S St"]) assert(!shown.includes(real), `The sample projects never show "${real}"`);

// ...and what a browser saved before the rename is rewritten.
assert.equal(renameDemoNames("Jelleff Recreation Center"), "Project 1");
assert.equal(renameDemoNames("Invitation to bid — Jelleff.pdf"), "Invitation to bid — Project 1.pdf");
assert.equal(renameDemoNames("JELLEFF RECREATION CENTER 55-22112-00"), "PROJECT 1 55-22112-00");
assert.equal(renameDemoNames("Modernization of the Jelleff Recreation Center for the DC Department of General Services: a new building"), "Modernization of a recreation center for a public owner: a new building");
assert.equal(renameDemoNames("Whittier Campus, Riverside Commons"), "Project 2, Project 3");
assert.equal(renameDemoNames("JRC_GMP-Permit_Drawings_251209.pdf · JRC_GMP-Permit_Project-Manual_251209.pdf"), "Project 1 GMP drawings.pdf · Project 1 GMP project manual.pdf");
assert.equal(renameDemoNames('{"by":"Safi"},{"by":"Vijay"},{"name":"Amit Patani"}'), '{"by":"Sadie"},{"by":"Victor"},{"name":"Chris Taylor"}', "Marcel's colleagues are never named");
assert.equal(renameDemoNames("Safiya Vijayan"), "Safiya Vijayan", "Only the whole names are replaced");
for (const person of ["Amit Patani", "Safi", "Vijay"]) assert(!shown.includes(person), `The sample projects never name ${person}`);
assert.equal(renameDemoNames('{"id":"jelleff","key":"structor-ui-jelleff"}'), '{"id":"jelleff","key":"structor-ui-jelleff"}', "Project ids and storage keys stay as they are");

// A project someone creates keeps its names (Arslan, 6 Dec: "Whittier ES - GMP TEST MK" became "Project 2 ES - GMP TEST
// MK", and the team member Safi became Sadie). Only the three sample projects are made generic.
const created = { id: "p-mk-test", name: "Whittier ES - GMP TEST MK", team: [{ name: "Safi", role: "Estimator" }] };
const store = new Map([
  ["structor-ui-projects", JSON.stringify([{ id: "jelleff", name: "Jelleff Recreation Center", location: "3265 S St NW, Washington, DC 20007", architect: "DLR Group" }, created])],
  ["structor-ui-documents", JSON.stringify([{ name: "Jelleff GMP drawings.pdf" }])],
  ["structor-ui-schedule", JSON.stringify([{ name: "Bids due" }])],
  ["structor-ui-whittier:documents", JSON.stringify([{ name: "Whittier Campus drawings.pdf" }])],
  ["structor-ui-p-mk-test:rfp", JSON.stringify([{ text: "Design and construct the Whittier ES modernization", by: "Safi" }])],
  ["structor-ui-directory", JSON.stringify([{ contact: "Vijay" }])],
  ["other-app", "Jelleff"],
]);
const storage = { get length() { return store.size; }, key: i => [...store.keys()][i] ?? null, getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } };
assert.equal(renameSavedDemoNames(storage), 3, "Only the sample projects' saved values that hold an old name are rewritten");
assert.deepEqual(JSON.parse(store.get("structor-ui-projects")), [{ id: "jelleff", name: "Project 1", location: "Washington, DC", architect: "Architect of record" }, created], "A created project's record keeps its name and people");
assert.equal(store.get("structor-ui-documents"), JSON.stringify([{ name: "Project 1 GMP drawings.pdf" }]));
assert.equal(store.get("structor-ui-whittier:documents"), JSON.stringify([{ name: "Project 2 drawings.pdf" }]));
assert.equal(store.get("structor-ui-p-mk-test:rfp"), JSON.stringify([{ text: "Design and construct the Whittier ES modernization", by: "Safi" }]), "A created project's drafts are left as they are");
assert.equal(store.get("structor-ui-directory"), JSON.stringify([{ contact: "Vijay" }]), "The company's own directory is left as it is");
assert.equal(store.get("other-app"), "Jelleff", "Another app's storage is left alone");
assert.equal(renameSavedDemoNames(storage), 0, "Nothing left to rename");

// Server responses: a sample project's files renamed, a created project's as they are.
assert.deepEqual(renameForProject("whittier", { text: "Whittier Campus" }), { text: "Project 2" });
assert.deepEqual(renameForProject("p-mk-test", { text: "Whittier ES, Safi" }), { text: "Whittier ES, Safi" });
assert.deepEqual(renameForProject(null, { text: "Whittier" }), { text: "Whittier" });

const when = new Date(0);
const deep = renameDemoNamesDeep({ project: { name: "Jelleff Recreation Center", budget: 520000 }, bidders: [{ name: "Capital Demolition" }], when });
assert.deepEqual(deep, { project: { name: "Project 1", budget: 520000 }, bidders: [{ name: "Capital Demolition" }], when });
assert.equal(deep.when, when, "Non-plain values are kept as they are");

console.log("Demo names checked: generic sample projects, saved browser data and server responses renamed, ids and keys untouched.");

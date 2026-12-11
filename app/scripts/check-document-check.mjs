// Structor Check finding document issues by itself (lib/document-check): missing sheets, the sheet index, repeated
// numbers and missing specification sections, from page text; raised once as issues awaiting review (lib/rfi).
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const C = await import("../lib/document-check.ts");
const R = await import("../lib/rfi.ts");

// Sheet numbers in the set's own style only.
const prefixes = ["AD", "FP", "A", "S", "M", "E", "G"];
assert.deepEqual(C.citedSheets("SEE 5/A-501. SIM 3/A501A. REF S-201, A1.01 and FP-101. NOT A1, M2, AS-101, 1/2A-101 or A-101.5", prefixes),
  ["A-501", "A-501A", "S-201", "A-1.01", "FP-101"], "Callouts and notes; never A1, M2, a prefix the set doesn't use, or a dimension");
assert.deepEqual(C.citedSections("SEE SPEC SECTION 09 21 16. PER SECTION 092116.13 AND SPECIFICATION 08-71-00; DATE 12 11 26; SECTION 55 00 00; SECTION 00 00 00"),
  ["09 21 16", "09 21 16", "08 71 00"], "After Section/Spec only; MasterFormat divisions 00-49");

const set = { id: "d1", name: "Whittier ES drawings", kind: "drawings", sections: [], sheets: [
  { page: 1, sheet: "G-001", title: "Cover sheet and index" },
  { page: 2, sheet: "A-101", title: "First floor plan" },
  { page: 3, sheet: "A-102", title: "Second floor plan" },
  { page: 4, sheet: "A-501", title: "Details" },
  { page: 5, sheet: "A-501", title: "Details" },
  { page: 6, sheet: "S-201", title: "Framing plan" },
  ...Array.from({ length: 10 }, (_, i) => ({ page: 7 + i, sheet: `M-${101 + i}`, title: "Mechanical" })),
] };
const manual = { id: "m1", name: "Project manual", kind: "specs", sheets: [], sections: [
  { section: "09 21 16", title: "Gypsum board assemblies", first: 1, last: 4 },
  { section: "08 11 13", title: "Hollow metal doors", first: 5, last: 8 },
] };
const index = "SHEET INDEX G-001 COVER A-101 A-102 A-501 A-601 " + Array.from({ length: 10 }, (_, i) => `M-${101 + i}`).join(" ");
const pages = [
  { docId: "d1", page: 1, text: index },
  { docId: "d1", page: 2, text: "A-101 FIRST FLOOR PLAN. SEE 5/A-701 FOR SOFFIT. PARTITIONS PER SPEC SECTION 09 21 16. SEALANT PER SECTION 07 92 00." },
  { docId: "d1", page: 3, text: "A-102. SEE 5/A-701. 2/A-501." },
  { docId: "d1", page: 6, text: "S-201. STEEL PER SPECIFICATION 05 12 00." },
  { docId: "m1", page: 2, text: "SECTION 09 21 16 GYPSUM BOARD ASSEMBLIES. RELATED: SECTION 07 92 00 JOINT SEALANTS; SECTION 09 21 16.13." },
  { docId: "m1", page: 6, text: "SECTION 08 11 13. HARDWARE: SECTION 08 71 00." },
];
const found = C.findDocumentIssues([set, manual], pages);
assert.deepEqual(found.map(f => [f.key, f.category, f.severity]), [
  ["repeated:d1:A501", "Sheet numbering", "low"],
  ["missing-sheets:Architectural:A601,A701", "Missing sheet", "medium"],
  ["not-in-index:d1:S201", "Sheet index", "low"],
  ["missing-sections:05:051200", "Missing section", "medium"],
  ["missing-sections:07:079200", "Missing section", "medium"],
  ["missing-sections:08:087100", "Missing section", "low"],
], "One issue per discipline for sheets and per division for sections");
const by = key => found.find(f => f.key === key);
assert.equal(by("missing-sheets:Architectural:A601,A701").title, "2 architectural sheets are cited but aren't in the drawings");
assert.match(by("missing-sheets:Architectural:A601,A701").detail, /^A-601: listed in the drawing index on G-001; A-701: referred to on A-101, A-102\./);
assert.equal(by("missing-sections:07:079200").source, "Cited in A-101, Section 09 21 16");
assert.equal(by("missing-sections:07:079200").trade, "07 · Thermal and Moisture Protection");
assert.equal(by("repeated:d1:A501").source, "Whittier ES drawings, pages 4, 5");
assert.equal(by("not-in-index:d1:S201").title, "1 sheet isn't in the drawing index");
assert.deepEqual(C.findDocumentIssues([set], pages).filter(f => f.category === "Missing section"), [], "No manual uploaded: sections aren't checked");
// Pages still without a number could be the cited sheets: say so, and judge missing sheets once they're named.
const unnamed = { ...set, sheets: set.sheets.map(s => s.page >= 12 ? { ...s, sheet: "" } : s) };
const early = C.findDocumentIssues([unnamed], pages);
assert.deepEqual(early.map(f => f.key), ["repeated:d1:A501", "unnamed:d1:5"]);
assert.equal(early[1].title, "5 pages of Whittier ES drawings have no sheet number");

// Raised as issues awaiting the contractor's review, once: scanning again adds nothing, even after a dismissal.
let state = R.EMPTY_STRUCTOR_CHECK;
let result = R.addFindings(state, found, "Sadie", "2026-12-11T09:00:00Z");
assert.equal(result.added, 6);
state = result.state;
assert.ok(state.issues.every(i => i.origin === "check" && i.status === "pending-review" && i.raisedBy === "Structor's document check" && i.scanKey));
assert.deepEqual(state.issues.map(i => i.number), ["SC-001", "SC-002", "SC-003", "SC-004", "SC-005", "SC-006"]);
state = R.closeIssue(state, state.issues[1].id, "dismissed", "Sheet to be issued in addendum 2.", "Sadie");
result = R.addFindings(state, found, "Sadie");
assert.equal(result.added, 0, "Raised, answered or dismissed: never again");
result = R.addFindings(state, [...found, { key: "missing-sheets:Electrical:E101", title: "Sheet E-101 is cited but isn't in the drawings", detail: "", category: "Missing sheet", severity: "low", source: "Cited on A-101", trade: "Electrical" }], "Sadie");
assert.equal(result.added, 1);

console.log("Document check checked: sheet numbers in the set's style and sections after Section/Spec, missing sheets (from callouts and the index), sheets missing from the index, repeated numbers, sections missing from the manual; raised once each for the contractor's review.");

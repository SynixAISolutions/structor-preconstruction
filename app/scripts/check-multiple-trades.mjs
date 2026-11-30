import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const M = await import("../lib/multiple-trades.ts");
const X = await import("../lib/extraction.ts");
const { sampleProcurement } = await import("../lib/data/procurement.ts");

// A note the AI gives to two trades waits once for a person (Danial, 27 Nov: "matched multiple trades ... we as humans
// can choose"); the person's choice sticks for the next read of the sheet.
const sheet = { docId: "d1", page: 12, sheet: "A2.1", title: "FLOOR PLAN", discipline: "Architectural" };
const blocking = "PROVIDE FIRE RETARDANT WOOD BLOCKING FOR WALL MOUNTED ITEMS";
const answer = [
  { id: "drywall", lines: ["NEW 5/8\" TYPE X GYPSUM BOARD", blocking] },
  { id: "carpentry", lines: [`${blocking}.`] },
];

const first = M.splitMultiple(sheet, answer);
assert.deepEqual(first.packages, [{ id: "drywall", lines: ["NEW 5/8\" TYPE X GYPSUM BOARD"] }], "a shared line leaves every trade's list");
assert.equal(first.multiple.length, 1, "and waits once");
assert.deepEqual(first.multiple[0].ids, ["drywall", "carpentry"]);
assert.equal(first.multiple[0].line, blocking);

// The person chooses Carpentry: the line joins Carpentry on its sheet, and the choice is kept.
const saved = { refs: { drywall: [{ ...sheet, lines: ["NEW 5/8\" TYPE X GYPSUM BOARD"] }] }, multiple: first.multiple, chosen: {} };
const key = M.matchKey(first.multiple[0]);
const after = M.chooseTrades(saved, key, ["carpentry"]);
assert.equal(after.multiple.length, 0);
assert.deepEqual(after.refs.carpentry, [{ ...sheet, lines: [blocking] }]);
assert.deepEqual(after.refs.drywall, saved.refs.drywall, "the trade not chosen is untouched");
assert.deepEqual(after.chosen[key], ["carpentry"]);
assert.equal(M.chooseTrades(after, key, ["drywall"]), after, "a note already placed can't be placed twice");

// Both trades, then a later read of the same sheet: the choices are followed, nothing waits again.
const both = M.chooseTrades(saved, key, ["drywall", "carpentry"]);
assert.deepEqual(both.refs.drywall[0].lines, ["NEW 5/8\" TYPE X GYPSUM BOARD", blocking]);
const again = M.splitMultiple(sheet, answer, after.chosen);
assert.equal(again.multiple.length, 0);
assert.deepEqual(again.packages, [{ id: "drywall", lines: ["NEW 5/8\" TYPE X GYPSUM BOARD"] }, { id: "carpentry", lines: [blocking] }]);
const nobody = M.splitMultiple(sheet, answer, { [key]: [] });
assert.equal(nobody.multiple.length, 0, "a note a person said is nobody's work stays out");
assert.ok(!nobody.packages.some(p => p.lines.includes(blocking)));

// Titles read like bid-form lines; the choice becomes a proper run for the bid forms.
assert.equal(M.noteTitle("D.6 REMOVE ALL EXTERIOR WALL MOUNTED SPOT LIGHTS."), "Remove all exterior wall mounted spot lights.");
assert.equal(M.noteTitle("12 PROVIDE FRT PLYWOOD BACKING AT ALL TV LOCATIONS"), "Provide FRT plywood backing at all TV locations");
assert.equal(M.noteTitle("09 29 00.A1 NEW GWB PARTITION"), "New GWB partition");
assert.equal(M.noteTitle("Patch and repair existing walls"), "Patch and repair existing walls");
assert.equal(M.noteTitle("SUMP PIT"), "Sump pit", "a short word with a vowel is a word (30 Nov: it read Sump PIT)");
assert.equal(M.noteTitle("5/8\" TYPE X GWB ON MTL STUDS"), "5/8\" type X GWB on MTL studs");
const procurement = sampleProcurement;
const [a, b] = procurement.packages;
const match = { ...sheet, line: blocking, ids: [a.id, b.id] };
const drawings = () => ({ name: "Drawings.pdf", pages: 40 });
const run = M.choiceRun([match], [a.id], drawings, "2026-11-27T12:00:00.000Z");
const recorded = X.recordRun(X.EMPTY_EXTRACTION, procurement, run);
const added = X.addRunToBidForms({ extraction: recorded, procurement }, recorded.runs.at(-1).id);
assert.equal(added.added, 1, "the chosen trade gets the line in its bid form");
const line = added.procurement.scopes.at(-1);
assert.equal(line.packageId, a.id);
assert.equal(line.title, "Provide fire retardant wood blocking for wall mounted items");
assert.equal(M.choiceRun([match], [], drawings), null, "nobody's work adds nothing");

// The same note on several sheets is one choice (2626, 30 Nov: 171 waiting notes were 119 different ones): one bid-form
// line citing each sheet, and every copy leaves the waiting list.
const onB = { ...match, page: 13, sheet: "A2.2" }, other = { ...match, line: "SEAL ALL PENETRATIONS" };
assert.deepEqual(M.sameNotes([match, other, onB]).map(g => g.map(m => m.sheet)), [["A2.1", "A2.2"], ["A2.1"]]);
const bothRun = M.choiceRun([match, onB], [a.id], drawings, "2026-11-27T12:00:00.000Z");
const recordedBoth = X.recordRun(X.EMPTY_EXTRACTION, procurement, bothRun);
const addedBoth = X.addRunToBidForms({ extraction: recordedBoth, procurement }, recordedBoth.runs.at(-1).id);
assert.equal(addedBoth.added, 1, "one line in the trade");
assert.equal(addedBoth.duplicates, 1, "the other sheet's copy joins it as a source");
const placedBoth = M.chooseAll({ refs: {}, multiple: [match, onB, other], chosen: {} }, [match, onB], [a.id]);
assert.deepEqual(placedBoth.multiple, [other], "both copies leave the waiting list");
assert.deepEqual(placedBoth.refs[a.id].map(r => r.sheet), ["A2.1", "A2.2"]);
assert.equal(M.choiceRun([match], [a.id], () => undefined), null, "a note whose file is gone adds nothing");

console.log("multiple trades: shared notes wait once, choices stick and reach the bid form");

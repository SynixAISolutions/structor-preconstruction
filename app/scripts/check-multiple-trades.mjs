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
// The same note on another sheet, keynote number or not, goes where the person put it (2626: SUMP PIT waited on five more sheets).
{
  const other = { ...sheet, page: 30, sheet: "A5.1" };
  const elsewhere = M.splitMultiple(other, [{ id: "drywall", lines: [`12 ${blocking}`] }, { id: "carpentry", lines: [`12 ${blocking}`] }], after.chosen);
  assert.equal(elsewhere.multiple.length, 0);
  assert.deepEqual(elsewhere.packages, [{ id: "carpentry", lines: [`12 ${blocking}`] }]);
  const wider = M.splitMultiple(other, [{ id: "drywall", lines: [blocking] }, { id: "painting", lines: [blocking] }], after.chosen);
  assert.equal(wider.multiple.length, 1, "a choice that isn't among this copy's candidates doesn't decide it");
}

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

// ── Structor AI places the notes it is sure of (30 Nov: 479 notes waited on 2626) ──
{
  const { EXTRA_JOBS } = await import("../lib/ai-jobs-more.ts");
  const fail = message => { throw new Error(message); };
  const at = (page, sheetNo, line, ids) => ({ docId: "d1", page, sheet: sheetNo, title: "FLOOR PLAN", discipline: "Architectural", line, ids });
  const waiting = [
    at(12, "A2.1", blocking, ["drywall", "carpentry"]),
    at(13, "A2.2", blocking, ["drywall", "carpentry"]),
    at(12, "A2.1", "SEE PLUMBING DRAWINGS FOR FIXTURES", ["plumbing", "carpentry"]),
    at(14, "A2.3", "GYPSUM BOARD AND PAINT FINISH", ["drywall", "painting"]),
  ];
  const batches = M.settleBatches(waiting);
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0].notes.map(n => [n.n, n.line, n.sheets.length]), [["N1", blocking, 2], ["N2", "SEE PLUMBING DRAWINGS FOR FIXTURES", 1], ["N3", "GYPSUM BOARD AND PAINT FINISH", 1]], "each distinct note once, with the sheets it is on");
  assert.equal(batches[0].notes[0].sheets[0], "A2.1 FLOOR PLAN (Architectural)");
  const many = Array.from({ length: 95 }, (_, i) => at(i + 1, `A${i}`, `NOTE NUMBER ${i} PROVIDE WORK`, ["drywall", "carpentry"]));
  assert.deepEqual(M.settleBatches(many).map(b => b.notes.length), [40, 40, 15], "forty notes a request");

  const packages = [{ id: "drywall", name: "Drywall", code: "09 21 16" }, { id: "carpentry", name: "Rough carpentry", code: "06 10 00" }, { id: "plumbing", name: "Plumbing", code: "22" }, { id: "painting", name: "Painting", code: "09 91 00" }];
  const job = EXTRA_JOBS["settle-notes"];
  assert.equal(job.effort, "medium", "thought goes into the unclear notes");
  const input = job.parse({ packages, notes: batches[0].notes, split: "Drywall carries: blocking in partitions.", lessons: "- Blocking for grab bars is Drywall's.", examples: ["\"FRT PLYWOOD BACKING\" → Rough carpentry"] });
  assert.equal(input.notes.length, 3);
  const [system, cached, user] = job.messages(input);
  // It places every note it can (asked for only the ones it was sure of, it placed 133 of 662 on 2626, 30 Nov).
  assert.match(system.content, /Place every note you can\. Set "unclear" to true only when experienced estimators could reasonably place it differently/);
  assert.match(system.content, /Removing or demolishing existing work is the demolition package's/);
  assert.match(system.content, /"LOUVER OPENING\. SEE MECH" is mechanical's/, "a note pointing to a trade's drawings is that trade's work");
  assert.match(system.content, /Name no package only when the note states no work at all/);
  assert.match(cached.content, /- id drywall: Drywall \(09 21 16\)/);
  assert.match(cached.content, /trade split, from its own bid forms:\nDrywall carries/);
  assert.match(cached.content, /Lessons from your earlier readings/);
  assert.match(cached.content, /placed such notes before \(newest first\):\n- "FRT PLYWOOD BACKING" → Rough carpentry/);
  assert.match(user.content, /N1\. PROVIDE FIRE RETARDANT WOOD BLOCKING FOR WALL MOUNTED ITEMS\nCandidates: drywall \(Drywall\), carpentry \(Rough carpentry\)\nOn: A2\.1 FLOOR PLAN/);
  assert.throws(() => job.parse({ packages, notes: [] }), /Send 1 to 40 notes/);
  assert.throws(() => job.parse({ packages, notes: many.slice(0, 41).map((m, i) => ({ n: `N${i + 1}`, line: m.line, ids: m.ids, sheets: [] })) }), /Send 1 to 40 notes/);
  assert.throws(() => job.parse({ packages, notes: [{ n: "N1", line: "X", ids: ["drywall", "elevators"] }] }), /two or more of the packages/, "a candidate that isn't a package doesn't count");

  const answer = job.screen({ notes: [
    { n: "N1", packages: ["drywall"] },
    { n: "N2", packages: [] },
    { n: "N3", packages: ["drywall", "painting"], unclear: true },
    { n: "N1", packages: ["carpentry"] },
    { n: "N9", packages: ["drywall"] },
  ] }, input);
  assert.deepEqual(answer.placed, [{ n: "N1", trades: ["drywall"] }, { n: "N2", trades: [] }], "every note it places, each once; an unclear one waits; unknown notes are ignored");
  assert.deepEqual(job.screen({ notes: [{ n: "N1", packages: ["painting"] }] }, input).placed, [], "a trade that isn't one of the note's candidates leaves it waiting");
  assert.deepEqual(job.screen({ notes: [{ n: "N1" }, { n: "N2", packages: ["plumbing"], sure: false }] }, input).placed, [], "an answer with no packages isn't read as nobody's work; one it isn't sure of waits");

  const settled = M.settledFrom(batches[0], answer);
  assert.deepEqual(settled.map(s => [s.sheet, s.trades.join()]), [["A2.1", "drywall"], ["A2.2", "drywall"], ["A2.1", ""]], "every copy of a placed note, on each of its sheets");

  // A person sends the AI's placement back: off the trade's lines, waiting again with where the AI had put it.
  const read = { refs: { drywall: [{ ...sheet, lines: ["NEW 5/8\" TYPE X GYPSUM BOARD", blocking] }, { ...sheet, page: 13, sheet: "A2.2", lines: [blocking] }] }, multiple: [waiting[3]], settled, chosen: {} };
  const group = M.sameNotes(read.settled)[0];
  assert.equal(group.length, 2, "the AI's placements group by note and trades");
  const back = M.unsettle(read, group);
  assert.deepEqual(back.refs.drywall, [{ ...sheet, lines: ["NEW 5/8\" TYPE X GYPSUM BOARD"] }], "the note leaves the lines it was placed in; a sheet left with none goes");
  assert.equal(back.settled.length, 1);
  assert.deepEqual(back.multiple.map(m => [m.sheet, m.ai?.join()]), [["A2.3", undefined], ["A2.1", "drywall"], ["A2.2", "drywall"]]);
  // The person's choice then records the AI's mistake, which the examples and the lessons learn from.
  const chosen = M.chooseAll(back, back.multiple.slice(1), ["carpentry"]);
  assert.deepEqual(chosen.choices.map(c => [c.chosen.join(), c.ai?.join()]), [["carpentry", "drywall"], ["carpentry", "drywall"]]);
  const names = new Map(packages.map(p => [p.id, p.name]));
  assert.deepEqual(M.choiceExamples(chosen.choices, names), [`"${blocking}" → Rough carpentry (not Drywall)`], "newest first, each note once, with the AI's mistake");
  assert.deepEqual(M.choiceExamples([{ line: "SEE A501", ids: ["drywall", "carpentry"], chosen: [], at: "x" }, { line: "BLOCKING", ids: ["drywall", "carpentry"], chosen: ["drywall"], at: "y", ai: ["drywall"] }], names), ["\"BLOCKING\" → Drywall", "\"SEE A501\" → nobody's work"], "a choice that agrees with the AI names no mistake");
  // The same note with and without its keynote number is one choice (2626: "23 FIRE EXTINGUISHER CABINET").
  assert.equal(M.sameNotes([at(3, "A1", "23 FIRE EXTINGUISHER CABINET", ["drywall", "specialties"]), at(4, "A2", "FIRE EXTINGUISHER CABINET", ["specialties", "drywall"]), at(4, "A2", "FIRE EXTINGUISHER CABINET", ["specialties", "painting"])]).map(g => g.length).join(), "2,1");

  // Asked after the read: the notes it placed that still wait go to their trades' lines and are listed as its placements;
  // one a person placed meanwhile stays as they placed it. Its lines reach the bid forms as one run.
  {
    const saved = { refs: { drywall: [{ ...sheet, lines: ["NEW 5/8\" TYPE X GYPSUM BOARD"] }] }, multiple: waiting.slice(0, 2), chosen: {} };
    const placed = [{ ...waiting[0], trades: ["drywall"] }, { ...waiting[1], trades: ["drywall"] }, { ...waiting[3], trades: ["drywall", "painting"] }];
    const next = M.placeSettled(saved, placed);
    assert.deepEqual(next.multiple, []);
    assert.deepEqual(next.settled.map(s => s.sheet), ["A2.1", "A2.2"], "a note no longer waiting isn't placed");
    assert.deepEqual(next.refs.drywall.map(r => [r.sheet, r.lines.length]), [["A2.1", 2], ["A2.2", 1]]);
    assert.equal(M.placeSettled(next, placed), next, "placing again changes nothing");
    const run = M.settledRun(placed, id => id === "d1" ? { name: "Drawings.pdf", pages: 40 } : undefined, "2026-11-30T12:00:00.000Z");
    assert.deepEqual(run.packageIds, ["drywall", "painting"]);
    assert.equal(run.engine.model, "Read of every sheet, trade chosen by Structor AI");
    assert.equal(new Set(run.drafts.map(d => d.key)).size, 4, "a line for each note in each trade, keys unique");
    assert.equal(run.drafts[0].title, "Provide fire retardant wood blocking for wall mounted items");
    assert.equal(M.settledRun([{ ...waiting[2], trades: [] }], () => ({ name: "x", pages: 1 })), null, "nobody's work adds no line");
  }
  const L = await import("../lib/lessons.ts");
  const signals = L.tradeSignals({ pkg: { id: "drywall", name: "Drywall", code: "09 21 16" }, drafts: [], dropped: [], notes: [], reviewed: [], since: "", trades: names, choices: chosen.choices.slice(0, 1) });
  assert.deepEqual(signals.chosen, [`"${blocking}" is not Drywall's (it is Rough carpentry's); you had placed it in Drywall`], "the lessons review sees the AI's own mistake");
}

// Moving a note to another trade from Drawing Flip (Marcel, 9 Dec: "I would like to move it to drywall. I can't move it from
// here"): every copy of the note moves, wherever it is printed or waits, and the move is kept for the next read.
{
  const at = (page, sheet) => ({ docId: "d1", page, sheet, title: "REFLECTED CEILING PLAN", discipline: "Architectural" });
  const wood = "WOOD SLAT CEILING SYSTEM";
  const read = {
    packages: ["carpentry", "drywall"],
    refs: {
      carpentry: [{ ...at(160, "AC110B"), lines: [wood, "SOLID WOOD BLOCKING"] }, { ...at(162, "AC111B"), lines: [`03 ${wood}`] }],
      drywall: [{ ...at(162, "AC111B"), lines: ["GYPSUM BOARD CEILING"] }],
    },
    multiple: [{ ...at(164, "AC112B"), line: wood, ids: ["drywall", "carpentry"] }],
    settled: [],
    // An older choice for the same words, on another sheet.
    chosen: { "d1:90:WOODSLATCEILINGSYSTEM": ["carpentry"] },
    choices: [],
  };
  assert.deepEqual(M.noteCopies(read, [wood], "drywall").map(c => [c.sheet, c.line, c.ids]), [["AC110B", wood, ["carpentry"]], ["AC111B", `03 ${wood}`, ["carpentry"]], ["AC112B", wood, ["drywall", "carpentry"]]], "every copy: keynote number or not, placed or waiting");
  const moved = M.moveNotes(read, [wood], "drywall", "2026-12-09T20:00:00.000Z");
  assert.deepEqual(moved.refs.carpentry, [{ ...at(160, "AC110B"), lines: ["SOLID WOOD BLOCKING"] }], "it leaves Carpentry's lines; a sheet left with none goes");
  assert.deepEqual(moved.refs.drywall.map(r => [r.sheet, r.lines]), [["AC110B", [wood]], ["AC111B", ["GYPSUM BOARD CEILING", `03 ${wood}`]], ["AC112B", [wood]]], "and joins Drywall's on each sheet, in page order");
  assert.deepEqual(moved.multiple, [], "the copy waiting in Matched multiple trades is placed");
  assert.deepEqual(Object.values(moved.chosen), [["drywall"], ["drywall"], ["drywall"], ["drywall"]], "every choice for the words now says Drywall");
  assert.deepEqual(moved.choices.map(c => [c.line, c.ids, c.chosen]), [[wood, ["carpentry", "drywall"], ["drywall"]]], "one decision for the lessons");
  assert.equal(M.moveNotes(read, ["NOT ON ANY SHEET"], "drywall"), read, "a note not in the read changes nothing");
  assert.deepEqual(M.moveNotes(read, [wood], "acoustical").packages, ["carpentry", "drywall", "acoustical"], "a trade the read hadn't read joins it");
  // The next read gives the note to Carpentry again, on its sheet and on a new one: it goes to Drywall; other notes stay.
  assert.deepEqual(M.splitMultiple(at(160, "AC110B"), [{ id: "carpentry", lines: [wood, "SOLID WOOD BLOCKING"] }], moved.chosen), { packages: [{ id: "carpentry", lines: ["SOLID WOOD BLOCKING"] }, { id: "drywall", lines: [wood] }], multiple: [] });
  assert.deepEqual(M.splitMultiple(at(170, "AC114B"), [{ id: "carpentry", lines: [`05 ${wood}`] }], moved.chosen).packages, [{ id: "drywall", lines: [`05 ${wood}`] }], "the same words on a sheet not read before");
  assert.deepEqual(M.splitMultiple(at(170, "AC114B"), [{ id: "drywall", lines: [wood] }], moved.chosen).packages, [{ id: "drywall", lines: [wood] }], "already where it was put");
  assert.deepEqual(M.splitMultiple(at(160, "AC110B"), [{ id: "carpentry", lines: ["SOLID WOOD BLOCKING"] }], moved.chosen).packages, [{ id: "carpentry", lines: ["SOLID WOOD BLOCKING"] }]);
}

console.log("multiple trades: shared notes wait once, choices stick and reach the bid form; Structor AI places the notes whose trade is clear (after the read, or when asked), a person can send them back, and their corrections teach it");

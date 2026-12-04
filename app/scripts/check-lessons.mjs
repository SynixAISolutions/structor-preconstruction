import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const L = await import("../lib/lessons.ts");
const M = await import("../lib/memory.ts");
const S = await import("../lib/memory-store.ts");
const { AI_ACTOR } = await import("../lib/extraction.ts");

// The AI's lessons from its own runs (lib/lessons; Danial, 30 Nov: "after every run ... leave notes on its errors and on how
// to avoid it ... if its already there doesnt add it instead makes sure it is followed").

// ── Evidence, never the AI grading itself ──
const cite = (quote, extra = {}) => [{ document: "Drawings.pdf", page: 12, sheet: "A1001", quote, ...extra }];
const drafts = [
  { kind: "scope", key: "a", packageId: "drywall", title: "Install 5/8 in. type X board at rated walls", detail: "", source: "09 21 16", citations: cite("5/8\" TYPE X GYPSUM BOARD AT RATED PARTITIONS") },
  { kind: "scope", key: "b", packageId: "drywall", title: "Provide shaft liner at stair", detail: "", source: "A1001", citations: cite("SHAFT LINER", { verification: "not-printed" }) },
  { kind: "scope", key: "c", packageId: "drywall", title: "Include slip-type head joints", detail: "", source: "09 22 16 · your bid forms", citations: cite("DEFLECTION TRACK AT HEAD OF WALL") },
];
const notes = ["5/8\" TYPE X GYPSUM BOARD AT RATED PARTITIONS", "2-HR RATED DUCT ENCLOSURE TO BE CONSTRUCTED PER UL", "SEE A1000"];
const since = "2026-11-30T10:00:00.000Z";
const reviewed = [
  { kind: "scope", id: "r1", packageId: "drywall", title: "Paint exposed GWB", history: [{ kind: "rejected", at: "2026-11-30T11:00:00.000Z", by: "Marcel Khoury", reason: "wrong-trade", note: "Painting carries it" }] },
  { kind: "scope", id: "r2", packageId: "carpentry", title: "Wood blocking for grab bars", history: [{ kind: "edited", at: "2026-11-30T11:05:00.000Z", by: "Marcel Khoury", fields: ["packageId"], fromPackage: "drywall" }] },
  { kind: "scope", id: "r3", packageId: "drywall", title: "Old rejection", history: [{ kind: "rejected", at: "2026-11-29T11:00:00.000Z", by: "Marcel Khoury", reason: "not-needed", note: "" }] },
  { kind: "scope", id: "r4", packageId: "drywall", title: "Joined by the AI", history: [{ kind: "rejected", at: "2026-11-30T11:00:00.000Z", by: AI_ACTOR, reason: "duplicate", note: "" }] },
];
const trades = new Map([["drywall", "Drywall"], ["carpentry", "Carpentry"], ["painting", "Painting"]]);
const choices = [{ line: "GC TO INSTALL BLOCKING FOR FUTURE GRAB BARS", ids: ["drywall", "carpentry"], chosen: ["drywall"], at: "2026-11-30T11:10:00.000Z" }];
const signals = L.tradeSignals({ pkg: { id: "drywall", name: "Drywall" }, drafts, dropped: [{ what: "Lines from A1001", reason: "Its quote wasn't found on the cited page" }, { what: "Green-building sections", reason: "read" }], notes, reviewed, since, trades, choices });
assert.deepEqual(signals.heldBack, ["Provide shaft liner at stair"], "a line whose quote isn't printed");
assert.deepEqual(signals.checkAdded, ["Include slip-type head joints"], "a usual line the memory check had to add");
assert.deepEqual(signals.unusedNotes, ["2-HR RATED DUCT ENCLOSURE TO BE CONSTRUCTED PER UL"], "a note no line used; a cross-reference too short to count is left");
assert.deepEqual(signals.dropped, ["Lines from A1001: Its quote wasn't found on the cited page"], "what the checks dropped, not the run's own notes");
assert.deepEqual(signals.rejected, ["\"Paint exposed GWB\": wrong-trade (Painting carries it)"], "people's rejections since the last review only, never the AI's own joins");
assert.deepEqual(signals.moved, ["\"Wood blocking for grab bars\" moved to Carpentry"]);
assert.deepEqual(signals.chosen, ["\"GC TO INSTALL BLOCKING FOR FUTURE GRAB BARS\" is Drywall's"]);
assert.equal(L.hasSignals(signals), true);
assert.equal(L.hasSignals(L.NO_SIGNALS), false, "a clean run asks nothing (no cost)");

// ── The review request and its answer ──
const fail = message => { throw new Error(message); };
assert.throws(() => L.parseLessonsJob({ trade: "Drywall", signals: {} }, fail), /what went wrong/);
const job = L.parseLessonsJob({ trade: "Drywall", signals, existing: [{ id: "L1", text: "When a note names rated duct enclosures, write it as Drywall's line.", seen: 2 }, { id: "bad", text: "x" }] }, fail);
assert.deepEqual(job.existing.map(l => l.id), ["L1"], "only short lesson ids");
const prompt = L.lessonsMessages(job).map(m => m.content).join("\n");
assert.ok(prompt.includes("Trade: Drywall") && prompt.includes("L1: When a note names rated duct enclosures") && prompt.includes("(learned 2 times)"));
assert.ok(prompt.includes("Notes on the drawings given to this trade that no line of the run used:\n- 2-HR RATED DUCT"));
const answer = L.screenLessons({
  lessons: [
    { text: "When a note names a rated duct enclosure, write it as a Drywall line.", allTrades: false }, // says what L1 says
    { text: "Never quote a sheet's words unless they are printed on that sheet exactly.", allTrades: true },
    { text: "Never quote a sheet's words unless printed on that sheet exactly.", allTrades: true }, // the one above again
    { text: "Too short" },
    { text: "Put blocking for grab bars and shower seats in Drywall, as estimators chose.", allTrades: false },
    { text: "A fourth new lesson that would go over the limit of three a review.", allTrades: false },
    { text: "A fifth new lesson that would also go over the limit of three a review.", allTrades: false },
  ],
  repeated: ["L1", "L9"],
}, job);
assert.deepEqual(answer.repeated, ["L1"], "a lesson already learned is counted again, never added twice; unknown ids are dropped");
assert.deepEqual(answer.lessons.map(l => l.text.slice(0, 20)), ["Never quote a sheet'", "Put blocking for gra", "A fourth new lesson "], "at most three new ones, no two alike");
assert.equal(answer.lessons[0].allTrades, true);
assert.equal(L.sameLesson("Always cite the sheet the note is on.", "Cite the sheet the note is printed on, always."), true);
assert.equal(L.sameLesson("Always cite the sheet the note is on.", "Put insulation at rooftop units in Drywall."), false);

// ── Kept in the memory, read first ──
const lesson = M.cleanMemoryInput({ kind: "lesson", origin: "review", text: "When a mechanical sheet notes framing at rooftop units, write it as Drywall's line.", trades: ["09 21 16", "drywall"], events: ["lesson:drywall:1:0"] });
assert.equal(lesson.status, "approved", "a lesson is read at once; an estimator can retire it");
assert.equal(M.cleanMemoryInput({ kind: "rule", origin: "correction", text: "Put x in Drywall", events: ["e"] }).status, "proposed", "a correction still waits for approval");
const entry = (over) => ({ id: over.id, kind: "rule", status: "approved", origin: "estimator", projectId: null, trades: ["drywall"], section: null, text: "", detail: "", seen: 1, events: [], source: {}, history: [], version: 1, createdAt: "", createdBy: "", updatedAt: "", updatedBy: "", ...over });
const entries = [
  entry({ id: "r", text: "Put acoustic ceiling panels in Drywall" }),
  entry({ id: "l1", kind: "lesson", origin: "review", text: "Write every rated duct enclosure note as a Drywall line.", seen: 1, source: { trade: "Drywall" } }),
  entry({ id: "l2", kind: "lesson", origin: "review", text: "Never cite a sheet whose words you didn't copy exactly.", trades: [], seen: 3 }),
];
const pack = M.contextPack(entries, { projectId: "p1", code: "09 21 16", name: "Drywall" });
const order = ["Lessons from your earlier readings", "Never cite a sheet", "(learned 3 times)", "Write every rated duct", "Rules for Drywall"].map(t => pack.indexOf(t));
assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])), `lessons first, most repeated first:\n${pack}`);
assert.equal(M.sortingLessons(entries, "p1"), "- Never cite a sheet whose words you didn't copy exactly. (learned 3 times)\n- Drywall: Write every rated duct enclosure note as a Drywall line.", "the read of every sheet gets every lesson, with its trade");
assert.ok(S.MEMORY_SCHEMA.some(s => s.includes("'lesson'") && s.includes("'review'") && s.includes("DROP CONSTRAINT")), "a table made before lessons takes them too");

console.log("lessons: learned from evidence, kept once, counted when broken again, read first");

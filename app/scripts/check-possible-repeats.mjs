// Possible repeats flagged by the automatic run (lib/possible-repeats; Danial, 27 Nov: lines that are exactly the same work
// join one line by themselves, "the ones that are still similar but don't READ EXACTLY SAME leave them for humans to
// check"): which lines read alike, the free pass by words, what the AI is asked after it and which of its answers hold up,
// the groups that wait in each trade, nothing similar merged on its own, a group a person dismissed or merged never flagged
// again, a later run adding only new groups, and the run's summary. Made-up lines in the words of real keynotes; the AI's
// answers are recorded, never asked.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const X = await import("../lib/possible-repeats.ts");
const R = await import("../lib/repeated-lines.ts");
const P = await import("../lib/procurement.ts");
const E = await import("../lib/extraction.ts");
const A = await import("../lib/auto-scope-plan.ts");
const { EXTRA_JOBS } = await import("../lib/ai-jobs-more.ts");

const freeze = v => { if (v && typeof v === "object" && !Object.isFrozen(v)) { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
const line = (title, source = "") => ({ id: title, title, source });

// ── Lines that read alike, for a person to check ──
for (const [a, b] of [
  ["Demolish existing walls and windows.", "Demolish existing walls and windows at the north elevation."],
  ["Demolish existing walls and windows.", "Demolish existing walls and windows keyed as keynote 08."],
  ["Install ceiling access panels in gypsum ceilings.", "Furnish and install ceiling access panels in gypsum ceilings."],
  ["Provide toe and knee clearance at the removable base cabinet.", "Provide toe and knee clearance at the Type A removable base cabinets."],
  ["Remove existing roofing and insulation down to the deck.", "Remove existing roofing and insulation down to the deck at the penthouse."],
]) assert.ok(X.readsAlike(line(a), line(b)) && X.readsAlike(line(b), line(a)), `Alike: "${a}" and "${b}"`);
// ── Lines that never do ──
for (const [a, b] of [
  ["Verify existing foundations, then saw cut and demolish back as necessary.", "Verify existing perimeter columns, then saw cut and demolish back as necessary."],
  ["Provide 45-minute fire-rated hollow metal doors and frames.", "Provide 90-minute fire-rated hollow metal doors and frames."],
  ["Demolish existing walls and windows at the north elevation.", "Demolish existing walls and windows at the south elevation."],
  ["Provide kitchen cabinetry per Elevation A.", "Provide kitchen cabinetry per Elevation B."],
  ["Furnish and install gypsum board partitions.", "Furnish and install gypsum board partitions except at the shafts."],
  ["Provide interior gypsum board partitions at the units.", "Provide interior gypsum board partitions at the corridor."],
  ["Install flush wood doors.", "Install clad wood doors."],
  ["Furnish hollow metal frames.", "Install hollow metal frames."],
  ["Demolish walls.", "Demolish walls, windows, doors, frames, ceilings and soffits throughout the building."],
  ["Demolish light fixtures to the extent shown.", "Install light fixtures to the extent shown."],
  ["Remove doors, frames and louvers.", "Furnish and install doors, frames and louvers."],
  ["Patch existing walls.", "Patch and repair existing walls, ceilings and soffits to remain."],
]) assert.ok(!X.readsAlike(line(a), line(b)) && !X.readsAlike(line(b), line(a)), `Apart: "${a}" and "${b}"`);
assert.ok(!X.readsAlike(line("Shop drawings, samples and product data.", "09 65 00"), line("Shop drawings, samples and product data for the work.", "09 68 16")), "One section's submittals aren't another's");
assert.ok(X.readsAlike(line("Shop drawings, samples and product data.", "09 65 00"), line("Shop drawings, samples and product data for the work.", "09 65 00 · §1.4")), "The same section's are");

// ── A first run: what reads exactly the same joins by itself, what reads alike waits ──
const at = "2026-11-28T10:00:00.000Z";
let proc = [["demolition", "Demolition", "02 41 19", "02"], ["drywall", "Drywall", "09 29 00", "09"]]
  .reduce((s, [id, name, code, division]) => P.addPackage(s, { id, name, code, division }), { packages: [], scopes: [], invitations: [], outreach: [], notifications: [] });
const T = {
  walls: "Demolish existing walls and windows.", north: "Demolish existing walls and windows at the north elevation.", k08: "Demolish existing walls and windows keyed as keynote 08.",
  roof: "Remove existing roofing and insulation down to the deck.", strip: "Strip the roof membrane and insulation to the structural deck.", saw: "Saw cut the existing slab for new plumbing trenches.",
  install: "Install ceiling access panels in gypsum ceilings.", furnish: "Furnish and install ceiling access panels in gypsum ceilings.",
  l4: "Provide Level 4 finish at gypsum board exposed to view.", l5: "Provide Level 5 finish at gypsum board in the lobby.",
};
const draft = (key, packageId, title, source, page) => ({ key, kind: "scope", packageId, title, detail: "", source, citations: [{ document: "set.pdf", page, quote: "x" }] });
const scan = (drafts) => ({ packageIds: ["demolition", "drywall"], engine: { mode: "live", model: "claude-haiku-5-5" }, documents: [{ name: "set.pdf", pages: 40 }], startedAt: at, finishedAt: at, drafts });
let ext = E.recordRun(E.EMPTY_EXTRACTION, proc, scan([
  draft("w1", "demolition", T.walls, "AD0100", 1), draft("w2", "demolition", T.walls, "AD0200", 2), draft("w3", "demolition", T.north, "AD0201", 3), draft("w4", "demolition", T.k08, "AD0202", 4),
  draft("r1", "demolition", T.roof, "AD0300", 5), draft("r2", "demolition", T.strip, "AD0301", 6), draft("s1", "demolition", T.saw, "AD0400", 7),
  draft("p1", "drywall", T.install, "A0601", 8), draft("p2", "drywall", T.furnish, "A0602", 9), draft("f4", "drywall", T.l4, "09 29 00", 10), draft("f5", "drywall", T.l5, "09 29 00", 11),
]));
const firstRun = ext.runs.at(-1).id;
const out = E.addRunToBidForms({ extraction: ext, procurement: proc }, firstRun, at);
assert.deepEqual([out.added, out.duplicates], [10, 1], "The line that reads exactly the same joined the first by itself; the rest are on the bid forms");
proc = freeze(out.procurement); ext = out.extraction;
const id = title => proc.scopes.find(s => s.title === title).id;
assert.equal(proc.scopes.find(s => s.title === T.walls).detail, "Also on AD0200.", "The joined line keeps its sheet");
const added = X.addedLines(ext, firstRun);
assert.deepEqual([...added].sort(), [T.walls, T.north, T.k08, T.roof, T.strip, T.saw, T.install, T.furnish, T.l4, T.l5].map(id).sort(), "The run's new lines, not the one it joined to a line already there");

// The free pass: the general line kept, the alike ones to merge into it, the least narrowed first.
const demolition = proc.scopes.filter(s => s.packageId === "demolition");
assert.deepEqual(X.nearRepeats(demolition, added), [{ keep: id(T.walls), same: [id(T.k08), id(T.north)] }]);
// The AI gets only the new lines the words left, with the lines that share a word with them.
assert.deepEqual(X.aiBatches(demolition, new Set([id(T.roof), id(T.strip), id(T.saw)])).map(b => b.map(l => l.title).sort()), [[T.roof, T.saw, T.strip]]);
assert.deepEqual(X.aiBatches(demolition, new Set()), [], "Nothing left, nothing asked");

// The AI, as the server runs it: the job's own input and screen, with a recorded answer by line number.
const job = EXTRA_JOBS["repeated-lines"], asked = [];
const recorded = (trade, answer) => async batches => {
  const groups = [];
  for (const lines of batches) {
    const input = job.parse({ trade, code: "", lines });
    asked.push(input.lines.map(l => l.title));
    groups.push(...job.screen(answer(title => `L${input.lines.findIndex(l => l.title === title) + 1}`), input).groups);
  }
  return { groups, cost: 0.25 * batches.length };
};
const never = () => { throw new Error("The AI isn't asked here."); };
const before = JSON.stringify(proc);
let n = 0;
const meta = { at, run: firstRun, newId: () => `g${++n}` };

// Each trade that got new lines is checked, as lib/possible-repeats-client does after the run adds them.
const demo = await X.findPossibleRepeats(proc.scopes, "demolition", added, recorded("Demolition", L => ({ groups: [{ keep: L(T.roof), same: [L(T.strip)] }] })));
assert.deepEqual([demo.requests, demo.cost], [1, 0.25], "One request, its cost counted");
assert.deepEqual(demo.found, [{ how: "words", groups: [{ keep: id(T.walls), same: [id(T.k08), id(T.north)] }] }, { how: "ai", groups: [{ keep: id(T.roof), same: [id(T.strip)] }] }]);
let saved = X.flagRepeats(X.NO_POSSIBLE_REPEATS, proc.scopes, "demolition", demo.found, added, meta);
assert.equal(saved.flagged, 2);
saved = saved.state;
const dry = await X.findPossibleRepeats(proc.scopes, "drywall", added, recorded("Drywall", L => ({ groups: [{ keep: L(T.l4), same: [L(T.l5)] }] })));
assert.deepEqual(dry.found[0].groups, [{ keep: id(T.furnish), same: [id(T.install)] }], "Furnish and install is kept over install only");
assert.deepEqual(dry.found[1].groups, [], "Level 4 and Level 5 stay apart even when the AI groups them");
assert.deepEqual(asked.at(-1).sort(), [T.furnish, T.install, T.l4, T.l5].sort(), "The finishes went with the lines sharing their words");
saved = X.flagRepeats(saved, proc.scopes, "drywall", dry.found, added, meta).state;
assert.deepEqual(saved.groups.map(g => [g.id, g.packageId, g.how, g.status, g.run]), [["g1", "demolition", "words", "waiting", firstRun], ["g2", "demolition", "ai", "waiting", firstRun], ["g3", "drywall", "words", "waiting", firstRun]]);

// Nothing similar merges on its own: the bid forms are as the run left them, every flagged line still on them.
assert.equal(JSON.stringify(proc), before, "Flagging never touches the bid form");
assert.equal(proc.scopes.length, 10);
assert.ok(saved.groups.every(g => [g.keep, ...g.same].every(s => proc.scopes.some(x => x.id === s && x.status === "draft"))));

// They wait in their trades' detailed scope.
assert.deepEqual(X.waitingRepeats(saved, proc.scopes, "demolition").map(g => [g.how, g.keep.title, g.same.map(s => s.title)]), [["words", T.walls, [T.k08, T.north]], ["ai", T.roof, [T.strip]]]);
assert.deepEqual(X.waitingRepeats(saved, proc.scopes, "drywall").map(g => [g.keep.title, g.same.map(s => s.title)]), [[T.furnish, [T.install]]]);
const approved = P.approveScope(proc, id(T.install), "Sadie", at);
assert.deepEqual(X.waitingRepeats(saved, approved.scopes, "drywall"), [], "A line approved since drops out, and a group left without a repeat with it");

// ── The run's own steps (lib/possible-repeats-client): every trade it added lines to, checked and saved ──
{
  const store = { procurement: proc, extraction: ext, repeats: X.NO_POSSIBLE_REPEATS };
  const io = { extraction: () => store.extraction, scopes: () => store.procurement.scopes, saved: () => store.repeats, save: state => { store.repeats = state; } };
  let total;
  for (const [pkg, answer] of [["demolition", L => ({ groups: [{ keep: L(T.roof), same: [L(T.strip)] }] })], ["drywall", () => ({ groups: [] })]]) total = X.addRunRepeats(total, await X.flagTrade(io, pkg, firstRun, recorded(pkg, answer), at));
  assert.deepEqual(total, { waiting: 3, cost: 0.5 }, "Three groups wait in two trades; both requests count in the run's cost");
  assert.deepEqual(store.repeats.groups.map(g => [g.packageId, g.how, g.status, g.found, g.run]), [["demolition", "words", "waiting", at, firstRun], ["demolition", "ai", "waiting", at, firstRun], ["drywall", "words", "waiting", at, firstRun]]);
  assert.equal(store.procurement, proc, "The bid forms are only read");
  // While the AI reads, someone approves a line and another person's decision is saved: the groups go on the latest of both.
  const racing = { procurement: proc, extraction: ext, repeats: X.NO_POSSIBLE_REPEATS };
  const elsewhere = { id: "elsewhere", packageId: "drywall", keep: id(T.furnish), same: [id(T.install)], how: "words", found: at, status: "dismissed", by: "Victor", at };
  const roofs = recorded("Demolition", L => ({ groups: [{ keep: L(T.roof), same: [L(T.strip)] }] }));
  const meanwhile = await X.flagTrade({ ...io, scopes: () => racing.procurement.scopes, saved: () => racing.repeats, save: state => { racing.repeats = state; } }, "demolition", firstRun, batches => {
    racing.procurement = P.approveScope(racing.procurement, id(T.north), "Sadie", at); racing.repeats = { groups: [elsewhere] };
    return roofs(batches);
  }, at);
  assert.deepEqual(meanwhile, { waiting: 2, cost: 0.25 });
  assert.deepEqual(racing.repeats.groups.map(g => [g.id === "elsewhere" ? g.by : g.how, g.same.length]), [["Victor", 1], ["words", 1], ["ai", 1]], "Victor's decision stays; the line approved meanwhile isn't offered to merge away");
  // A check stopped midway saves nothing, and one that can't save still counts its cost; neither fails the trade's reading.
  let wrote = false;
  assert.deepEqual(await X.flagTrade({ ...io, save: () => { wrote = true; } }, "demolition", firstRun, async () => { throw new Error("Stopped."); }, at), { waiting: 0, cost: 0 });
  assert.equal(wrote, false);
  assert.deepEqual(await X.flagTrade({ ...io, saved: () => X.NO_POSSIBLE_REPEATS, save: () => { throw new Error("Storage is full."); } }, "demolition", firstRun, roofs, at), { waiting: 0, cost: 0.25 });
}

// The AI isn't asked when the words grouped every new line, nor for a trade the run added nothing to.
const covered = await X.findPossibleRepeats(proc.scopes, "demolition", new Set([id(T.north), id(T.k08)]), never);
assert.deepEqual([covered.requests, covered.found[0].groups], [0, [{ keep: id(T.walls), same: [id(T.k08), id(T.north)] }]]);
assert.deepEqual(await X.findPossibleRepeats(proc.scopes, "demolition", new Set(), never), { found: [], cost: 0, requests: 0 });
// A revision's few new lines don't send the whole bid form: words in most of the trade's lines don't tell.
{
  const many = ["walls and windows", "doors and frames", "ceiling grid and tile", "floor finishes", "casework", "toilet partitions", "soffit framing", "storefront", "canopy soffit"].map((w, i) => ({ ...proc.scopes[0], id: `m${i}`, title: `Demolish existing ${w}.`, detail: "" }));
  assert.deepEqual(X.aiBatches(many, new Set(["m8"])).map(b => b.map(l => l.id).sort()), [["m6", "m8"]], "The canopy soffit goes with the soffit framing only");
}

// ── A person decides: the words' group merged with keynote 08 left apart, the AI's dismissed ──
const merged = R.mergeLines({ extraction: ext, procurement: proc, flip: { pages: [], regions: [] } }, id(T.walls), [id(T.north)], "Sadie", at);
saved = X.settleRepeat(saved, "g1", "merged", "Sadie", [id(T.north)], at);
saved = X.settleRepeat(saved, "g2", "dismissed", "Sadie", [], at);
assert.deepEqual(saved.groups.slice(0, 2).map(g => [g.status, g.by, g.merged ?? null]), [["merged", "Sadie", [id(T.north)]], ["dismissed", "Sadie", null]]);
assert.equal(X.settleRepeat(saved, "g2", "merged", "Victor"), saved, "A group already decided stays as it is");
assert.throws(() => X.settleRepeat(saved, "g3", "dismissed", " "), /Say who decided/);
const afterMerge = freeze(merged.procurement);
assert.deepEqual(X.waitingRepeats(saved, afterMerge.scopes, "demolition"), [], "Nothing waits in Demolition once both are decided");
// The same groups found again aren't flagged again: the merged line is gone, keynote 08 was left apart, the roof lines dismissed.
const again = X.flagRepeats(saved, afterMerge.scopes, "demolition", demo.found, added, meta);
assert.equal(again.flagged, 0);
assert.equal(again.state, saved, "Nothing to save");

// ── A later run (a revision) adds only new groups ──
// The saw cutting was approved since: a new line like it waits to merge into it.
const approvedSaw = P.approveScope(afterMerge, id(T.saw), "Sadie", at);
const T2 = { k08: T.k08, penthouse: "Remove existing roofing and insulation down to the deck at the penthouse.", membrane: "Remove the existing roof membrane and insulation to the deck.", basement: "Saw cut the existing slab for new plumbing trenches in the basement." };
let ext2 = E.recordRun(merged.extraction, approvedSaw, scan([draft("n1", "demolition", T2.k08, "AD0500", 12), draft("n2", "demolition", T2.penthouse, "AD0501", 13), draft("n3", "demolition", T2.membrane, "AD0502", 14), draft("n4", "demolition", T2.basement, "AD0503", 15)]));
const secondRun = ext2.runs.at(-1).id;
const out2 = E.addRunToBidForms({ extraction: ext2, procurement: approvedSaw }, secondRun, at);
assert.deepEqual([out2.added, out2.duplicates], [3, 1], "Keynote 08 again, word for word, joins its line by itself");
const proc2 = freeze(out2.procurement), id2 = title => proc2.scopes.find(s => s.title === title).id;
const added2 = X.addedLines(out2.extraction, secondRun);
assert.deepEqual([...added2].sort(), [id2(T2.penthouse), id2(T2.membrane), id2(T2.basement)].sort());
// The AI groups the dismissed roof lines again, with the new membrane line; an old pair with no new line comes too.
const later = await X.findPossibleRepeats(proc2.scopes, "demolition", added2, recorded("Demolition", L => ({ groups: [{ keep: L(T.roof), same: [L(T.strip), L(T2.membrane)] }] })));
assert.deepEqual(later.found[0].groups, [{ keep: id2(T.saw), same: [id2(T2.basement)] }, { keep: id2(T.roof), same: [id2(T2.penthouse)] }], "The approved line is kept; the general roof line over the one at the penthouse");
assert.deepEqual(asked.at(-1).sort(), [T.roof, T.strip, T2.membrane, T2.penthouse].sort(), "Only the lines sharing the membrane line's words went to the AI, none approved");
const oldPairs = { how: "ai", groups: [{ keep: id2(T.walls), same: [id2(T.k08)] }, { keep: id2(T.strip), same: [id2(T.k08)] }] };
const flagged2 = X.flagRepeats(saved, proc2.scopes, "demolition", [...later.found, oldPairs], added2, { ...meta, run: secondRun });
assert.equal(flagged2.flagged, 2, "Two new groups; old lines grouped with no new line aren't flagged by a later run");
const [g4, g5] = ["g4", "g5"].map(g => flagged2.state.groups.find(x => x.id === g));
assert.deepEqual([g4.keep, g4.same], [id2(T.saw), [id2(T2.basement)]]);
assert.deepEqual([g5.keep, g5.same, g5.how, g5.run], [id2(T.roof), [id2(T2.penthouse), id2(T2.membrane)], "words", secondRun], "The AI's membrane line joins the group waiting with its kept line; the dismissed pair isn't flagged again");
assert.equal(flagged2.state.groups.length, 5, "The walls and keynote 08, decided before and holding no new line, aren't flagged again");
assert.deepEqual(X.waitingRepeats(flagged2.state, proc2.scopes, "demolition").map(g => [g.keep.title, g.same.map(s => s.title)]), [[T.saw, [T2.basement]], [T.roof, [T2.penthouse, T2.membrane]]]);
assert.deepEqual(X.flagRepeats(flagged2.state, proc2.scopes, "demolition", later.found, added2, meta).flagged, 0, "Run again, nothing new");
const intoApproved = R.mergeLines({ extraction: out2.extraction, procurement: proc2, flip: { pages: [], regions: [] } }, id2(T.saw), [id2(T2.basement)], "Sadie", at);
assert.deepEqual([intoApproved.procurement.scopes.some(s => s.title === T2.basement), intoApproved.procurement.scopes.find(s => s.title === T.saw).status], [false, "approved"], "Merged, the new line leaves and the approved one stays approved");
// Groups whose lines are gone are let go: a decided one with fewer than two lines left, a waiting one without its kept line.
assert.deepEqual(X.flagRepeats(flagged2.state, proc2.scopes.filter(s => s.title !== T.k08), "demolition", [], added2, meta).state.groups.map(g => g.id), ["g2", "g3", "g4", "g5"]);
assert.deepEqual(X.flagRepeats(flagged2.state, proc2.scopes.filter(s => s.title !== T.roof), "demolition", [], added2, meta).state.groups.map(g => g.id), ["g1", "g3", "g4"]);

// ── The run's summary ──
const finished = { documents: ["set.pdf"], newTrades: [], trades: [{ status: "done", added: 10 }, { status: "done", added: 0 }], added: 10, duplicates: 1 };
assert.equal(A.runSummary({ ...finished, repeats: { waiting: 3, cost: 0.5 } }), "10 scope items added to 1 trade for approval · 1 already in the bid forms · 3 possible repeats wait for review");
assert.match(A.runSummary({ ...finished, repeats: { waiting: 1, cost: 0 } }), /· 1 possible repeat waits for review$/);
assert.doesNotMatch(A.runSummary({ ...finished, repeats: { waiting: 0, cost: 0.25 } }), /possible repeat/);
assert.doesNotMatch(A.runSummary(finished), /possible repeat/, "A run from before the check says nothing of it");
assert.deepEqual(X.addRunRepeats(undefined, { waiting: 2, cost: 0.25 }), { waiting: 2, cost: 0.25 });
assert.deepEqual(X.addRunRepeats({ waiting: 2, cost: 0.25 }, { waiting: 1, cost: 0.5 }), { waiting: 3, cost: 0.75 }, "Every trade's groups and cost count in the run's");

console.log("Possible repeats checked: lines that read alike and those that never do, the free pass by words and the line kept, the AI asked only about new lines the words left (with the lines sharing their words) and its answers screened, every trade the run added lines to checked and saved on the latest copies, the groups waiting in each trade's detailed scope, nothing merged on its own, dismissed and merged groups never flagged again, a later run adding only new groups (an approved line kept), and the run's summary and cost.");

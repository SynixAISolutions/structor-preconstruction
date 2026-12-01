// The scope judge's rules (lib/scope-judge), on made-up lines: the real bid sheets stay out of the repository.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const S = await import("../lib/scope-score.ts");
const J = await import("../lib/scope-judge.ts");
const { EXTRA_JOBS } = await import("../lib/ai-jobs-more.ts");

const fail = message => { throw new Error(message); };
const key = S.readTradeTab("GWB", [
  ["Trade:", "09 - DRYWALL"], [],
  ["", "Section 3 - Scope of Work"],
  ["A", "Specifications"], ["", "09 21 16 - Gypsum Board Assemblies", "Y"],
  ["B", "Inclusions"], ["1", "Insulation:", "Y"], ["2", "At exterior stud walls", "Y"], ["3", "Tape, spackle and sand all finished assemblies", "Y"],
  ["4", "Metal reveals in drywall", "Y"],
  ...Array.from({ length: 30 }, (_, i) => [String(10 + i), `Furnish and install partition type ${i + 1}`, "Y"]),
  ["C", "Exclusions"], ["1", "Wood blocking and plywood", "N"], ["2", "Installation of doors, frames and hardware", "N"],
]);
assert.equal(key.inclusions.length, 33, "33 of the contractor's lines");
assert.equal(key.inclusions[0].group, "Insulation", "A short line keeps its group");

const ai = [
  { id: "x1", title: "Provide a Level 4 finish at gypsum board exposed to view.", detail: "Joints, fasteners and trim.", source: "09 21 16 · §3.6.B" },
  { id: "x2", title: "Furnish and install batt insulation in exterior metal stud walls.", detail: "", source: "07 21 00" },
  { id: "x3", title: "Furnish and install wood blocking at wall-mounted items.", detail: "", source: "A1000" },
];

// ── The requests ──
const jobs = J.judgeRequests(key, ai);
assert.deepEqual(jobs.map(j => j.keys.length), [25, 8], "The contractor's lines in requests of 25");
assert.deepEqual(jobs.map(j => j.excluded), [true, false], "Only the first request lists the lines on excluded work");
assert.deepEqual(jobs[0].lines.map(l => l.a), ["A1", "A2", "A3"], "Every request carries every AI line, numbered in order");
assert.equal(jobs[0].lines[0].text, "Provide a Level 4 finish at gypsum board exposed to view. (Joints, fasteners and trim.) [09 21 16 · §3.6.B]", "An AI line as the judge reads it: title, detail, source");
assert.deepEqual(jobs[1].keys.map(k => k.k).slice(0, 2), ["K26", "K27"], "Ids follow the form's order across requests");
assert.deepEqual(jobs[0].exclusions, [{ x: "X1", text: "Wood blocking and plywood" }, { x: "X2", text: "Installation of doors, frames and hardware" }]);
assert.throws(() => J.judgeRequests(key, Array.from({ length: J.JUDGE_LIMITS.lines + 1 }, (_, i) => ({ title: `Line ${i}`, detail: "", source: "" }))), /at most 800 lines/, "Too many AI lines for one request is said, not cut");
assert.deepEqual(J.judgeRequests(key, []).map(j => j.excluded), [false, false], "No AI lines: nothing to list as excluded");

// ── The request as the server checks it ──
const sent = J.parseJudgeJob(JSON.parse(JSON.stringify(jobs[0])), fail);
assert.deepEqual(sent, jobs[0], "A request survives the trip to the server unchanged");
assert.throws(() => J.parseJudgeJob({ ...jobs[0], keys: [] }, fail), /Send 1 to 25/);
assert.throws(() => J.parseJudgeJob({ ...jobs[0], keys: [{ k: "K1", text: "a" }, { k: "K1", text: "b" }] }, fail), /unique/);
assert.throws(() => J.parseJudgeJob({ ...jobs[0], lines: [{ a: "B1", text: "x" }] }, fail), /unique, as A1/);
assert.throws(() => J.parseJudgeJob({ ...jobs[0], trade: "" }, fail), /Name the trade/);

const messages = J.judgeMessages(jobs[0]);
assert.deepEqual(messages.map(m => m.role), ["system", "system", "user"], "Instructions, then the trade's lines (cached with them), then the lines to decide");
assert.match(messages[1].content, /^Trade: 09 - DRYWALL\.\nThe AI's bid-form lines \(3\):\nA1\. Provide a Level 4 finish/);
assert.match(messages[1].content, /X2\. Installation of doors, frames and hardware/);
assert.match(messages[2].content, /K1\. \[Insulation\] At exterior stud walls/, "A short line goes with its group");
assert.match(messages[2].content, /Also list the AI lines on work the exclusions leave to others/);
assert.match(J.judgeMessages(jobs[1])[2].content, /Don't list excluded lines this time/);
assert.equal(J.judgeMessages(jobs[1])[0].content, messages[0].content, "The instructions are the same for every request");
assert.equal(J.judgeMessages(jobs[1])[1].content, messages[1].content, "So are the trade's lines: Claude caches them after the first request");

// ── The answer as the server screens it ──
const answer = J.screenJudge({
  keys: [
    { k: "K1", verdict: "Found", a: ["A2", "A9"], why: "Batts in exterior stud walls." },
    { k: "K2", verdict: "found", a: ["A1"], why: "Level 4 finish covers taping and sanding." },
    { k: "K2", verdict: "missed", a: [], why: "A second answer for the same line" },
    { k: "K3", verdict: "partial", a: [], why: "No line named" },
    { k: "K4", verdict: "missed", a: ["A1"], why: "No metal reveals." },
    { k: "K5", verdict: "maybe", a: ["A1"], why: "" },
    { k: "K99", verdict: "found", a: ["A1"], why: "Not sent" },
  ],
  excluded: [{ a: "A3", x: "X1", why: "Wood blocking is excluded." }, { a: "A3", x: "X2", why: "Twice" }, { a: "A7", x: "X1", why: "No such line" }],
}, jobs[0]);
assert.deepEqual(answer.keys, [
  { k: "K1", verdict: "found", a: ["A2"], why: "Batts in exterior stud walls." },
  { k: "K2", verdict: "found", a: ["A1"], why: "Level 4 finish covers taping and sanding." },
  { k: "K4", verdict: "missed", a: [], why: "No metal reveals." },
], "Verdicts for lines sent, once each; a found line names AI lines that exist; a missed line names none");
assert.deepEqual(answer.excluded, [{ a: "A3", x: "X1", why: "Wood blocking is excluded." }], "An excluded line once, for lines and exclusions that exist");
assert.deepEqual(answer.undecided.slice(0, 3), ["K3", "K5", "K6"], "A partial verdict naming no line, an unknown verdict and lines left out are asked again");
assert.deepEqual(J.screenJudge({ keys: [], excluded: [{ a: "A3", x: "X1" }] }, jobs[1]).excluded, [], "Excluded lines only when they were asked for");
assert.deepEqual(J.askAgain(jobs[0], ["K3", "K5"]).keys.map(k => k.k), ["K3", "K5"]);
assert.equal(J.askAgain(jobs[0], ["K3"]).excluded, false, "Asked again without the exclusions question");
assert.equal(J.askAgain(jobs[0], []), null);

// ── The trade's score ──
const second = J.screenJudge({ keys: [{ k: "K3", verdict: "missed", a: [] }, { k: "K26", verdict: "partial", a: ["A1"], why: "Partly." }] }, { ...jobs[1], keys: [...jobs[1].keys, { k: "K3", text: "x", group: "" }] });
const trade = J.judgedTrade(key, ai, [answer, second]);
assert.deepEqual([trade.found, trade.partial, trade.missed, trade.undecided], [2, 1, 2, 28], "Found, partial, missed and undecided over the form's lines");
assert.deepEqual(trade.keys[0].lines.map(l => l.id), ["x2"], "A verdict keeps the AI lines it rests on");
assert.deepEqual(trade.excluded.map(e => [e.line.id, e.exclusion.text]), [["x3", "Wood blocking and plywood"]]);
const report = J.judgeReport([trade], "Judged · test", { GWB: 1 });
assert.match(report, /\| 09 - DRYWALL \(GWB\) \| 2 of 33 \(6%\) \| 3 of 33 \(9%\) \| 2 \(\+28 undecided\) \| 1 \| 3 \| 1 \|/, "Strict, loose, missed, excluded, AI lines and the word matcher's count");
assert.match(report, /### Found \(2\)\n- 2\. \[Insulation\] At exterior stud walls\n {2}- Batts in exterior stud walls\.\n {2}- AI: Furnish and install batt insulation in exterior metal stud walls\. \[07 21 00\]/);

// ── The job on the server ──
const job = EXTRA_JOBS["scope-judge"];
assert(job && job.effort === "medium", "The judge is a job of the AI route, thinking at medium effort");
assert.deepEqual(job.screen({ keys: [{ k: "K1", verdict: "missed", a: [] }] }, job.parse(JSON.parse(JSON.stringify(jobs[0])))).keys, [{ k: "K1", verdict: "missed", a: [], why: "" }]);

console.log("Scope judge checked: requests of 25 lines with every AI line, the server's check of a request, screened verdicts and excluded lines, lines asked again, strict and loose counts, the report and the job");

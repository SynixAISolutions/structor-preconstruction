import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const T = await import("../lib/sheet-titles.ts");
const { EXTRA_JOBS } = await import("../lib/ai-jobs-more.ts");

// Sheet numbers and titles from the title block (Danial, 7 Dec: Whittier's 431 sheets had no title and 207 no number;
// "they are always on top of where it says the sheet number ... always have AI extract those").

// ── What counts as a title ──
assert.equal(T.usableSheetTitle(" FIRST  FLOOR PLAN "), "FIRST FLOOR PLAN");
assert.equal(T.usableSheetTitle("SHEET TITLE: BUILDING SECTIONS"), "BUILDING SECTIONS", "A label's prefix goes");
for (const label of ["Revision", "REVISIONS", "Sheet title", "DRAWING TITLE", "Description", "Date", "Scale", "No.", "Project No.", "12-09-2025", "", null])
  assert.equal(T.usableSheetTitle(label), "", `${label} is not a title`);
assert.equal(T.usableSheetTitle("REVISED SITE PLAN"), "REVISED SITE PLAN", "A title may start with a label's word");

// The AI job keeps the number's shape and never a label as the title.
const job = EXTRA_JOBS["title-block"];
assert.deepEqual(job.screen({ sheet: "a-111b", title: "Revision", date: "12/09/2025" }), { sheet: "A-111B", title: "", date: "12-09-2025" });
assert.deepEqual(job.screen({ sheet: "A-201.1", title: "ENLARGED PLANS", date: null }), { sheet: "A-201.1", title: "ENLARGED PLANS", date: "" });
assert.equal(job.screen({ sheet: "WHITTIER ES", title: "x" }).sheet, "", "Not a sheet number");
// Numbers with letters after the dash: Whittier's lower and roof level sheets (7 Dec).
for (const number of ["A-101", "A1.1", "A-201.1", "AC113B", "FPD-110A", "L0202", "GL111", "G-000", "AD-U101", "ad-0u1", "AD-OU101", "SR-301"])
  assert.equal(job.screen({ sheet: number, title: "PLAN" }).sheet, number.toUpperCase(), `${number} is a sheet number`);
for (const text of ["LEVEL 01", "SCALE", "KEY PLAN", "A-", "1/8\"", "2026-06-17", "ABCDE-1"])
  assert.equal(job.screen({ sheet: text, title: "PLAN" }).sheet, "", `${text} is not a sheet number`);
assert.match(job.messages({ image: "data:image/jpeg;base64,/9j/x" })[0].content[0].text, /right above the sheet number or right beside it/, "The AI is told where the title is");

// ── Two looks at one sheet ──
assert.equal(T.needsSecondLook({ sheet: "A-101", title: "FIRST FLOOR PLAN", date: "" }), false);
assert.equal(T.needsSecondLook({ sheet: "", title: "FIRST FLOOR PLAN", date: "" }), true, "No number: look at the corner");
assert.equal(T.needsSecondLook({ sheet: "A-101", title: "REVISIONS", date: "" }), true, "A label for a title: look at the corner");
assert.deepEqual(T.combineTitleReads({ sheet: "A-101", title: "Revision", date: "" }, { sheet: "A-999", title: "FIRST FLOOR PLAN", date: "12-09-2025" }), { sheet: "A-101", title: "FIRST FLOOR PLAN", date: "12-09-2025" });

// ── On a sheet right after upload: the AI's reading replaces the text layer's guess ──
const sheet = { page: 4, sheet: "A1", title: "", date: "" };
T.takeTitleBlock(sheet, { sheet: "A-101", title: "FIRST FLOOR PLAN", date: "12-09-2025" });
assert.deepEqual(sheet, { page: 4, sheet: "A-101", title: "FIRST FLOOR PLAN", date: "12-09-2025" });
const titledOnly = { page: 5, sheet: "S-001", title: "", date: "" };
T.takeTitleBlock(titledOnly, { sheet: "", title: "GENERAL NOTES", date: "" });
assert.deepEqual(titledOnly, { page: 5, sheet: "S-001", title: "GENERAL NOTES", date: "" }, "A title is kept even when the AI couldn't read the number");
const compact = { page: 6, sheet: "L2", title: "FLOOR PLAN L2", date: "" };
T.takeTitleBlock(compact, { sheet: "A-102", title: "SECOND FLOOR", date: "01-02-2026" });
assert.deepEqual(compact, { page: 6, sheet: "L2", title: "FLOOR PLAN L2", date: "01-02-2026" }, "A compact floor-plan title stays");

// ── Which sets are read again ──
const set = (sheets, extra = {}) => ({ kind: "drawings", sheets, ...extra });
const blank = [{ page: 1, sheet: "G-000", title: "", date: "" }, { page: 2, sheet: "", title: "", date: "" }, { page: 3, sheet: "A-101", title: "FIRST FLOOR PLAN", date: "" }];
assert.deepEqual(T.sheetsNeedingTitles(set(blank)).map(s => s.page), [1, 2]);
assert.equal(T.needsTitleReading(set(blank)), true);
assert.equal(T.needsTitleReading(set(blank, { titlesVersion: T.SHEET_TITLES_VERSION })), false, "Read once per reader");
assert.equal(T.needsTitleReading(set([blank[2]])), false, "Every sheet has its number and title");
assert.equal(T.needsTitleReading({ kind: "manual", sheets: blank }), false, "Only drawing sets");

// Only blanks are filled: what someone typed while the set was read stays.
const typed = [{ page: 1, sheet: "G-000", title: "COVER (typed)", date: "" }, { page: 2, sheet: "", title: "", date: "" }];
assert.deepEqual(T.fillTitles(typed, new Map([[1, { sheet: "G-001", title: "COVER SHEET", date: "06-17-2026" }], [2, { sheet: "A-102", title: "Revision", date: "" }]])), [
  { page: 1, sheet: "G-000", title: "COVER (typed)", date: "06-17-2026" },
  { page: 2, sheet: "A-102", title: "", date: "" },
]);

// ── A stored set read again on the server (lib/project-files-client readMissingSheetTitles) ──
globalThis.localStorage = { getItem: () => null };
const C = await import("../lib/project-files-client.ts");
const doc = {
  id: "vol1", projectId: "p-whit", name: "260617 Whit GMP Set_Vol 1.pdf", category: "Drawings", kind: "drawings", series: "vol1", revision: 1,
  size: 10, pageCount: 4, uploadedAt: "2026-12-05T00:00:00Z", sourcePath: "project-files/p-whit/vol1/source.pdf", sourceUrl: "", textChunk: 100, textChunks: 1, sections: [],
  sheets: [
    { page: 1, sheet: "G-000", title: "", date: "" },
    { page: 2, sheet: "", title: "", date: "" },
    { page: 3, sheet: "", title: "", date: "" },
    { page: 4, sheet: "A-101", title: "FIRST FLOOR PLAN", date: "" },
  ],
};
// What the AI reads off each picture: page 1's strip has it all; page 2's number and title are only in the corner;
// page 3's corner fails, so its strip's number is kept.
const reads = {
  "strip-1": { sheet: "G-000", title: "COVER SHEET", date: "06-17-2026" },
  "strip-2": { sheet: "", title: "Revision", date: "" }, "corner-2": { sheet: "A-111B", title: "AREA PLAN - LEVEL 01 - AREA B", date: "" },
  "strip-3": { sheet: "A-112", title: "", date: "" },
};
const asked = [], saves = [], realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  const answer = (value, status = 200) => ({ ok: status < 400, status, json: async () => value });
  if (url === "/api/project-files/page") {
    assert.equal(body.op, "render");
    const where = body.box[0] === T.TITLE_STRIP.box[0] ? "strip" : "corner";
    asked.push(`${where}-${body.page}`);
    return answer({ image: `data:image/jpeg;base64,/9j/${where}-${body.page}` });
  }
  if (url === "/api/ai") {
    assert.equal(body.job, "title-block");
    const key = body.input.image.split("/9j/")[1];
    return reads[key] ? answer({ model: "claude-haiku-5-5", ...reads[key] }) : answer({ error: "The AI request failed." }, 502);
  }
  if (url === "/api/project-files") {
    assert.equal(body.op, "update");
    saves.push(body.document);
    return answer({ projectId: doc.projectId, updatedAt: "", documents: [{ ...doc, sheets: body.document.sheets, ...(body.document.titlesVersion ? { titlesVersion: body.document.titlesVersion } : {}) }] });
  }
  throw new Error(`Unexpected request ${url}`);
};
const progress = [];
const found = await C.readMissingSheetTitles(doc, (done, total) => progress.push(`${done}/${total}`));
assert.deepEqual(asked.sort(), ["corner-2", "corner-3", "strip-1", "strip-2", "strip-3"], "Only sheets missing something are read; the corner only when the strip missed");
assert.equal(found, 3);
assert.deepEqual(progress.at(-1), "3/3");
assert.deepEqual(saves.at(-1), {
  sheets: [
    { page: 1, sheet: "G-000", title: "COVER SHEET", date: "06-17-2026" },
    { page: 2, sheet: "A-111B", title: "AREA PLAN - LEVEL 01 - AREA B", date: "" },
    { page: 3, sheet: "A-112", title: "", date: "" },
    { page: 4, sheet: "A-101", title: "FIRST FLOOR PLAN", date: "" },
  ],
  titlesVersion: T.SHEET_TITLES_VERSION,
}, "Saved with the set marked read");
assert.equal(C.storedDocuments("p-whit")[0].sheets.filter(s => s.sheet).length, 4, "Every sheet now has a number, so Project files counts it");
// When the AI keeps failing, what it read is saved but the set isn't marked read, so a later load tries again.
for (const key of Object.keys(reads)) delete reads[key];
saves.length = 0;
assert.equal(await C.readMissingSheetTitles({ ...doc, id: "vol2" }, () => {}), 0);
assert.equal(saves.length, 1);
assert.equal("titlesVersion" in saves[0], false, "Not marked read: tried again on the next load");
// A sheet too slow for the server (7 Dec, live: four of Whittier's first ten took over 75 s) no longer stops the run:
// it is drawn in the tab instead (here that fails, as there is no PDF), and the sheets after it are still read.
Object.assign(reads, { "strip-2": { sheet: "A-102", title: "SECOND FLOOR PLAN", date: "" }, "strip-3": { sheet: "A-103", title: "THIRD FLOOR PLAN", date: "" } });
const plainFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => url === "/api/project-files/page" && JSON.parse(init.body).page === 1
  ? { ok: false, status: 422, json: async () => ({ error: "This page takes too long to draw on the server.", drawHere: true }) }
  : plainFetch(url, init);
saves.length = 0;
assert.equal(await C.readMissingSheetTitles({ ...doc, id: "vol3" }, () => {}), 2, "The sheets after the slow one are read");
assert.deepEqual(saves.at(-1).sheets.map(s => s.title), ["", "SECOND FLOOR PLAN", "THIRD FLOOR PLAN", "FIRST FLOOR PLAN"]);
globalThis.fetch = realFetch;
delete globalThis.localStorage;

console.log("sheet titles: a label is never a title, a second look at the corner, stored sets read again once, typed names kept");

// The owner's budget form (lib/budget-form, lib/xlsx-fill): a client's Excel form, made here by hand as Excel makes
// one, is read, matched to the budget and filled; its styles, formulas and other sheets come back untouched.
import assert from "node:assert/strict";
import { register } from "node:module";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import * as XLSX from "xlsx";

register("./ts-resolver.mjs", import.meta.url);
const F = await import("../lib/budget-form.ts");
const X = await import("../lib/xlsx-fill.ts");

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const t = (ref, text, s) => `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ""}><is><t>${text}</t></is></c>`;
const cover = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${NS}><sheetData><row r="1">${t("A1", "Prepared for the owner")}</row></sheetData></worksheet>`;
const form = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${NS}><dimension ref="A1:C10"/><sheetData>`
  + `<row r="1" spans="1:3">${t("A1", "OWNER BUDGET FORM")}</row>`
  + `<row r="3" spans="1:3">${t("A3", "Code")}${t("B3", "Description")}${t("C3", "Amount")}</row>`
  + `<row r="4" spans="1:3">${t("A4", "01")}${t("B4", "General Conditions")}<c r="C4" s="1"/></row>`
  + `<row r="5" spans="1:3">${t("A5", "03")}${t("B5", "Concrete")}<c r="C5" s="1"><v>0</v></c></row>`
  + `<row r="6" spans="1:2">${t("A6", "09")}${t("B6", "Finishes")}</row>`
  + `<row r="7" spans="2:2"><c r="A7"><v>7</v></c>${t("B7", "Drywall partitions")}</row>`
  + `<row r="8" spans="2:3">${t("B8", "Insurance &amp; Bonds")}<c r="C8" s="1"/></row>`
  + `<row r="9" spans="2:3">${t("B9", "Contractor's Fee")}<c r="C9" s="1"/></row>`
  + `<row r="10" spans="2:3">${t("B10", "Subtotal")}<c r="C10" s="1"><f>SUM(C4:C9)</f><v>0</v></c></row>`
  + `</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`;
const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`;
const original = zipSync({
  "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`),
  "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
  "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${NS} xmlns:r="${REL}"><sheets><sheet name="Cover" sheetId="1" r:id="rId1"/><sheet name="Budget &amp; Costs" sheetId="2" r:id="rId2"/></sheets><calcPr calcId="191029"/></workbook>`),
  "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="/xl/worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${REL}/styles" Target="styles.xml"/></Relationships>`),
  "xl/worksheets/sheet1.xml": strToU8(cover),
  "xl/worksheets/sheet2.xml": strToU8(form),
  "xl/styles.xml": strToU8(styles),
});

// Reading the form as the screen does (SheetJS), then finding its lines.
const toSheet = (book, name) => F.formSheetFrom(name, book.Sheets[name], XLSX.utils.decode_cell);
const book = XLSX.read(original);
assert.deepEqual(book.SheetNames, ["Cover", "Budget & Costs"]);
const layout = F.guessLayout(toSheet(book, "Budget & Costs"));
assert.deepEqual([layout.labelCol, layout.amountCol, layout.headerRow], [2, 3, 3], "Descriptions in B, the Amount heading in C3");
assert.deepEqual(layout.lines.map(l => [l.row, l.label, l.amountRef, l.formula, l.total]), [
  [4, "01 · General Conditions", "C4", false, false], [5, "03 · Concrete", "C5", false, false], [6, "09 · Finishes", "C6", false, false],
  [7, "Drywall partitions", "C7", false, false], [8, "Insurance & Bonds", "C8", false, false], [9, "Contractor's Fee", "C9", false, false],
  [10, "Subtotal", "C10", true, true],
], "A code column reads with its description; an item number (A7) isn't a division");
assert.deepEqual(["03", "Div. 3", "Division 09 – Finishes", "03 30 00 Cast-in-place", "033000", "09-Finishes", "Concrete 03", "2026 escalation", "75 Other"].map(F.formDivision), ["03", "03", "09", "03", "03", "09", null, null, null]);

// Matching it to the budget: named costs and trades first, then what's left of each division.
const line = (id, description, classification, csiCode, budget, extra = {}) => ({ id, description, classification, csiCode, budget, forecast: null, byOwner: false, ...extra });
const budget = { lines: [
  line("gc", "General conditions", "indirect", null, 250000),
  line("conc", "Concrete", "direct", "03 30 00", 1742000),
  line("dw", "Drywall", "direct", "09 21 16", 900000),
  line("paint", "Painting", "direct", "09 91 00", 150000, { forecast: 165000 }),
  line("ins", "General liability insurance", "indirect", null, 120000),
  line("bond", "Performance and payment bond", "indirect", null, 80000),
  line("fee", "Contractor fee", "indirect", null, 300000),
  line("cont", "Design contingency", "indirect", null, 100000),
  line("ff", "Furniture", "direct", "12 50 00", 50000, { byOwner: true }),
  line("zero", "Signage", "direct", "10 14 00", 0),
] };
const figures = F.budgetFigures(budget);
assert.deepEqual(figures.map(f => f.id), ["gc", "conc", "dw", "paint", "ins", "bond", "fee", "cont"], "Not the owner's own lines, not empty ones");
assert.equal(F.budgetFigures(budget, "forecast").find(f => f.id === "paint").amount, 165000);
const filled = F.fillForm(layout.lines, figures);
assert.deepEqual(filled.fills.map(f => [f.row, f.figureIds, f.amount, f.how]), [
  [4, ["gc"], 250000, "cost"], [5, ["conc"], 1742000, "division"], [6, ["paint"], 150000, "division"], [7, ["dw"], 900000, "words"],
  [8, ["ins", "bond"], 200000, "cost"], [9, ["fee"], 300000, "cost"], [10, [], null, null],
], "Drywall goes to its own line, so Finishes takes what's left of 09; the subtotal is the form's");
assert.deepEqual(filled.unplaced.map(f => f.id), ["cont"], "The contingency has no line on this form: listed, not lost");
const gypsum = F.fillForm([{ row: 7, label: "Drywall partitions", amountRef: "C7", current: null, formula: false, total: false }], [{ id: "gwb", label: "Gypsum wallboard systems", division: "09", indirect: false, amount: 640000 }]);
assert.deepEqual(gypsum.fills[0].figureIds, ["gwb"], "A form's drywall is the budget's gypsum wallboard");

// Writing it: only those cells change, styles kept, the formula kept, the cover sheet untouched.
const fills = filled.fills.filter(f => f.amount !== null).map(f => ({ ref: layout.lines.find(l => l.row === f.row).amountRef, value: f.amount }));
const out = X.fillWorkbook(original, "Budget & Costs", [...fills, { ref: "C10", value: 1 }]);
assert.deepEqual(out.written, ["C4", "C5", "C6", "C7", "C8", "C9"]);
assert.deepEqual(out.skipped, [{ ref: "C10", reason: "it holds a formula" }]);
const parts = unzipSync(out.bytes), before = unzipSync(original);
const sheet2 = strFromU8(parts["xl/worksheets/sheet2.xml"]);
assert.ok(sheet2.includes('<c r="C4" s="1"><v>250000</v></c>') && sheet2.includes('<c r="C5" s="1"><v>1742000</v></c>'), "Existing cells keep their currency style");
assert.ok(sheet2.includes('<c r="C6"><v>150000</v></c></row>'), "A missing cell is added");
assert.ok(/<c r="B7"[^]*?<\/c><c r="C7"><v>900000<\/v><\/c><\/row>/.test(sheet2), "In column order, at the end of its row");
assert.ok(sheet2.includes("<f>SUM(C4:C9)</f>"), "The form's own total stays a formula");
assert.ok(sheet2.includes('<pageMargins left="0.7"'), "Print setup carried over");
assert.equal(strFromU8(parts["xl/worksheets/sheet1.xml"]), cover, "Other sheets byte for byte");
assert.equal(strFromU8(parts["xl/styles.xml"]), strFromU8(before["xl/styles.xml"]), "Styles untouched");
assert.match(strFromU8(parts["xl/workbook.xml"]), /<calcPr calcId="191029" fullCalcOnLoad="1"\/>/, "Excel adds the total up on opening");
const back = XLSX.read(out.bytes, { cellNF: true });
const ws = back.Sheets["Budget & Costs"];
assert.deepEqual(["C4", "C5", "C6", "C7", "C8", "C9"].map(r => ws[r].v), [250000, 1742000, 150000, 900000, 200000, 300000], "Excel-readable");
assert.equal(ws.C10.f, "SUM(C4:C9)");
assert.equal(ws.C4.z, "\"$\"#,##0.00", "The form's currency format");

// The cell writer's edge cases: a row that isn't there yet, an empty sheet, cents.
const rows = `<worksheet ${NS}><sheetData><row r="10"><c r="A10"><v>1</v></c></row><row r="14"><c r="A14"><v>2</v></c></row></sheetData></worksheet>`;
assert.match(X.setCells(rows, [{ ref: "E12", value: 1234.5 }]).xml, /<row r="10">.*<\/row><row r="12"><c r="E12"><v>1234\.5<\/v><\/c><\/row><row r="14">/);
assert.match(X.setCells(`<worksheet ${NS}><sheetData/></worksheet>`, [{ ref: "B2", value: 10.257 }]).xml, /<sheetData><row r="2"><c r="B2"><v>10\.26<\/v><\/c><\/row><\/sheetData>/);
assert.match(X.setCells(`<worksheet ${NS}><sheetData><row r="3"><c r="D3" t="s" s="4"><v>7</v></c></row></sheetData></worksheet>`, [{ ref: "D3", value: 5 }]).xml, /<c r="D3" s="4"><v>5<\/v><\/c>/, "A text cell becomes a number, keeping its style");
assert.match(X.recalcOnOpen(`<workbook><sheets/></workbook>`.replace("<sheets/>", "<sheets></sheets>")), /<\/sheets><calcPr fullCalcOnLoad="1"\/>/);
assert.throws(() => X.fillWorkbook(strToU8("not a zip"), "Sheet1", []), /can't be opened as an Excel workbook/);
assert.throws(() => X.fillWorkbook(original, "Nope", []), /no sheet named Nope/);
assert.deepEqual([X.columnLetters(1), X.columnLetters(26), X.columnLetters(28), X.columnNumber("AB")], ["A", "Z", "AB", 28]);

console.log("Owner's budget form checked: the form's lines and amount column found, a code column read with its description, named costs and trades matched before divisions, each budget line used once and the rest listed; written into the form with its styles, formulas, print setup and other sheets untouched, recalculated on opening.");

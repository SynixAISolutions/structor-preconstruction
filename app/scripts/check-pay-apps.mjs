// Pay applications (lib/pay-apps): the schedule of values, change orders, and the AIA G703 and G702 arithmetic, worked
// through two months by hand.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const P = await import("../lib/pay-apps.ts");
const R = await import("../lib/roles.ts");

const award = { id: "award-1", packageId: "drywall", amount: 100000, trade: "Drywall", company: "Capitol Drywall" };
let s = P.startContract(P.EMPTY_PAY_APPS, award);
let c = P.contractOf(s, "award-1");
assert.equal(c.sov.length, 1);
assert.deepEqual([c.sov[0].scheduled, c.retainagePercent, c.apps.length], [100000, 10, 0], "One line for the subcontract amount, 10% retainage");
assert.equal(P.startContract(s, award), s, "Starting again changes nothing");
assert.throws(() => P.startContract(P.EMPTY_PAY_APPS, { ...award, amount: 0 }), /no subcontract amount/);

// The schedule of values adds up to the contract sum.
assert.throws(() => P.setSov(s, "award-1", [{ item: "1", description: "Mobilization", scheduled: 10000 }]), /adds up to \$10,000\.00; the contract sum is \$100,000\.00/);
s = P.setSov(s, "award-1", [
  { id: c.sov[0].id, item: "1", description: "Mobilization", scheduled: 10000 },
  { item: "2", description: "Metal stud framing", scheduled: 60000 },
  { item: "3", description: "Gypsum board and finishing", scheduled: 30000 },
]);
c = P.contractOf(s, "award-1");
const [mob, framing, board] = c.sov;
assert.equal(mob.id, c.sov[0].id, "A kept line keeps its id");
assert.equal(P.sovProblem(c), null);

// Application 1: mobilization done, framing a quarter done with $5,000 of studs stored.
assert.throws(() => P.addPayApp(s, "award-1", "Jan 31", "Sadie"), /period's end date/);
s = P.addPayApp(s, "award-1", "2027-01-31", "Sadie", "2027-02-01T09:00:00Z");
let app1 = P.contractOf(s, "award-1").apps[0];
assert.deepEqual([app1.number, app1.certified], [1, null]);
s = P.setProgress(s, "award-1", app1.id, { lineId: mob.id, thisPeriod: 10000 });
s = P.setProgress(s, "award-1", app1.id, { lineId: framing.id, thisPeriod: 15000, stored: 5000 });
assert.throws(() => P.setProgress(s, "award-1", app1.id, { lineId: board.id, thisPeriod: 30000.01 }), /Line 3 would pass its scheduled value, \$30,000\.00/);
assert.throws(() => P.addPayApp(s, "award-1", "2027-02-28", "Sadie"), /Certify application 1 first/);
c = P.contractOf(s, "award-1");
let sheet = P.g703(c, app1.id);
assert.deepEqual(sheet.rows.map(r => [r.item, r.fromPrevious, r.thisPeriod, r.stored, r.completedStored, r.percent, r.balance, r.retainage]), [
  ["1", 0, 10000, 0, 10000, 100, 0, 1000],
  ["2", 0, 15000, 5000, 20000, 33.33, 40000, 2000],
  ["3", 0, 0, 0, 0, 0, 30000, 0],
], "G703 columns D to I");
assert.deepEqual([sheet.total.scheduled, sheet.total.thisPeriod, sheet.total.stored, sheet.total.completedStored, sheet.total.percent, sheet.total.balance, sheet.total.retainage], [100000, 25000, 5000, 30000, 30, 70000, 3000]);
assert.deepEqual(P.g702(c, app1.id), { originalSum: 100000, changeOrders: 0, sumToDate: 100000, completedStored: 30000, retainage: 3000, earnedLessRetainage: 27000, previousCertificates: 0, currentDue: 27000, balanceToFinish: 73000 }, "G702 lines 1 to 9");
s = P.certify(s, "award-1", app1.id, "Sadie", "2027-02-03T10:00:00Z");
assert.throws(() => P.setProgress(s, "award-1", app1.id, { lineId: board.id, thisPeriod: 1 }), /certified and can't change/);
assert.throws(() => P.setRetainage(s, "award-1", 5), /certified/);
assert.throws(() => P.setContractSum(s, "award-1", 120000), /change orders/);

// A change order, then application 2: the studs installed, board started, half the change order done.
s = P.addChangeOrder(s, "award-1", { description: "Added soffits at the lobby", amount: 5000 });
c = P.contractOf(s, "award-1");
const co = c.sov.at(-1);
assert.deepEqual([co.item, co.scheduled, co.changeOrder], ["CO-1", 5000, true]);
assert.equal(P.g703(c, app1.id).total.scheduled, 100000, "The certified application keeps its figures");
assert.equal(P.g702(c, app1.id).changeOrders, 0);
assert.throws(() => P.addPayApp(s, "award-1", "2027-01-15", "Sadie"), /after application 1's/);
s = P.addPayApp(s, "award-1", "2027-02-28", "Sadie", "2027-03-01T09:00:00Z");
const app2 = P.contractOf(s, "award-1").apps[1];
assert.equal(app2.lines.find(p => p.lineId === framing.id).stored, 5000, "Stored materials carry over");
s = P.setProgress(s, "award-1", app2.id, { lineId: framing.id, thisPeriod: 25000, stored: 0 });
s = P.setProgress(s, "award-1", app2.id, { lineId: board.id, thisPeriod: 6000 });
s = P.setProgress(s, "award-1", app2.id, { lineId: co.id, thisPeriod: 2500 });
c = P.contractOf(s, "award-1");
sheet = P.g703(c, app2.id);
assert.deepEqual(sheet.rows.map(r => [r.item, r.fromPrevious, r.thisPeriod, r.stored, r.completedStored, r.percent, r.balance, r.retainage]), [
  ["1", 10000, 0, 0, 10000, 100, 0, 1000],
  ["2", 15000, 25000, 0, 40000, 66.67, 20000, 4000],
  ["3", 0, 6000, 0, 6000, 20, 24000, 600],
  ["CO-1", 0, 2500, 0, 2500, 50, 2500, 250],
]);
assert.deepEqual([sheet.total.scheduled, sheet.total.fromPrevious, sheet.total.thisPeriod, sheet.total.completedStored, sheet.total.percent, sheet.total.balance, sheet.total.retainage], [105000, 25000, 33500, 58500, 55.71, 46500, 5850]);
assert.deepEqual(P.g702(c, app2.id), { originalSum: 100000, changeOrders: 5000, sumToDate: 105000, completedStored: 58500, retainage: 5850, earnedLessRetainage: 52650, previousCertificates: 27000, currentDue: 25650, balanceToFinish: 52350 });

// Lines billed can't be removed or cut below what's billed; the latest open application can be removed.
assert.throws(() => P.setSov(s, "award-1", c.sov.filter(l => l.id !== framing.id).map(l => l.id === board.id ? { ...l, scheduled: 90000 } : l)), /Line 2 is billed/);
assert.throws(() => P.setSov(s, "award-1", c.sov.map(l => l.id === board.id ? { ...l, scheduled: 5000 } : l.id === mob.id ? { ...l, scheduled: 35000 } : l)), /Line 3 has \$6,000\.00 billed/);
assert.throws(() => P.removePayApp(s, "award-1", app1.id), /certified/);
const removed = P.removePayApp(s, "award-1", app2.id);
assert.equal(P.contractOf(removed, "award-1").apps.length, 1);
assert.throws(() => P.reopenPayApp(s, "award-1", app1.id), /Only the latest/);

// Certified, the Excel tabs carry both forms.
s = P.certify(s, "award-1", app2.id, "Sadie", "2027-03-04T10:00:00Z");
c = P.contractOf(s, "award-1");
const tabs = P.payAppSheets(c, app2.id, "Whittier ES");
assert.deepEqual(tabs.map(t => t.name), ["G702 Application", "G703 Continuation"]);
assert.deepEqual(tabs[0].rows.find(r => String(r[0]).startsWith("8.")), ["8. Current payment due (6 - 7)", 25650]);
assert.deepEqual(tabs[1].rows.at(-1), ["", "Grand total", 105000, 25000, 33500, 0, 58500, 55.71, 46500, 5850]);
assert.equal(P.payAppFileName("Whittier ES", c, c.apps[1]), "Whittier ES Drywall pay application 2.xlsx");

// The award's amount changed before anything was certified: one line follows it.
let fresh = P.startContract(P.EMPTY_PAY_APPS, award);
fresh = P.setContractSum(fresh, "award-1", 96500);
assert.deepEqual([P.contractOf(fresh, "award-1").contractSum, P.contractOf(fresh, "award-1").sov[0].scheduled], [96500, 96500]);

// Only a project manager or a division leader changes them.
assert.equal(R.canSave("estimator", "pay-apps"), false);
assert.equal(R.canSave("manager", "pay-apps"), true);

console.log("Pay applications checked: the schedule of values adds up to the contract sum, change orders are lines of their own, G703 columns D to I and G702 lines 1 to 9 match a two-month example worked by hand, certified applications are frozen, billed lines stay, and only managers and leaders change them.");

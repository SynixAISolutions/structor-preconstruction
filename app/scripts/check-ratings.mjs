// Subcontractor ratings (lib/ratings): the company's own criteria, ratings per job, and the weighted scorecard.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const R = await import("../lib/ratings.ts");
const Roles = await import("../lib/roles.ts");
const Scope = await import("../lib/project-scope.ts");

const criteria = R.DEFAULT_CRITERIA;
assert.deepEqual(criteria.map(c => c.name), ["Change-order performance", "Bid responsiveness", "Professionalism", "On-site performance"], "The four from the old placeholder page");
const job = { companyId: "capitol", company: "Capitol Drywall", projectId: "whittier", projectName: "Whittier ES", trade: "Drywall" };

// Rating: at least one score, each 1 to 5; rating the same job again replaces your own rating.
assert.throws(() => R.rate(R.EMPTY_RATINGS, criteria, { ...job, scores: {} }, "Sadie"), /at least one/);
assert.throws(() => R.rate(R.EMPTY_RATINGS, criteria, { ...job, scores: { "on-site": 6 } }, "Sadie"), /On-site performance from 1 to 5/);
assert.throws(() => R.rate(R.EMPTY_RATINGS, criteria, { ...job, trade: " ", scores: { "on-site": 4 } }, "Sadie"), /which trade/);
let s = R.rate(R.EMPTY_RATINGS, criteria, { ...job, scores: { "change-orders": 3, "bid-responsiveness": 5, professionalism: 4, "on-site": null }, note: "  Slow on   CO pricing. " }, "Sadie", "2027-01-10T10:00:00Z", "r1");
assert.deepEqual(s.ratings[0].scores, { "change-orders": 3, "bid-responsiveness": 5, professionalism: 4 }, "Unscored criteria are left out");
assert.equal(s.ratings[0].note, "Slow on CO pricing.");
s = R.rate(s, criteria, { ...job, trade: "drywall", scores: { "change-orders": 2, "bid-responsiveness": 5, professionalism: 4, "on-site": 4 } }, "Sadie", "2027-01-12T10:00:00Z", "r9");
assert.deepEqual([s.ratings.length, s.ratings[0].id, s.ratings[0].scores["change-orders"]], [1, "r1", 2], "Sadie's second rating of the same job replaces her first");
s = R.rate(s, criteria, { ...job, scores: { "change-orders": 4, "on-site": 5 } }, "Marco", "2027-01-15T10:00:00Z", "r2");
s = R.rate(s, criteria, { ...job, projectId: "jelleff", projectName: "Jelleff", trade: "Drywall", scores: { "change-orders": 3, "bid-responsiveness": 4, professionalism: 5, "on-site": 4 } }, "Sadie", "2027-03-01T10:00:00Z", "r3");
s = R.rate(s, criteria, { companyId: "keystone", company: "Keystone Masonry", projectId: "whittier", projectName: "Whittier ES", trade: "Masonry", scores: { "on-site": 5, professionalism: 5 } }, "Sadie", "2027-02-01T10:00:00Z", "r4");

// The scorecard: each criterion averaged over the ratings that scored it, weighted into one score.
let card = R.scorecard(s.ratings, criteria, "capitol");
assert.deepEqual(card.criteria.map(c => [c.criterion.id, c.average, c.count]), [["change-orders", 3, 3], ["bid-responsiveness", 4.5, 2], ["professionalism", 4.5, 2], ["on-site", 4.3, 3]]);
assert.equal(card.overall, 4.1, "(3 + 4.5 + 4.5 + 4.3) / 4");
assert.deepEqual([card.ratings.map(r => r.id), card.projects, card.trades, card.lastAt], [["r3", "r2", "r1"], ["Jelleff", "Whittier ES"], ["Drywall"], "2027-03-01T10:00:00Z"]);
assert.equal(R.ratingSummary(card), "4.1 of 5 from 3 ratings");
assert.equal(R.ratingSummary(R.scorecard(s.ratings, criteria, "nobody")), "Not rated yet");
const weighted = criteria.map(c => c.id === "change-orders" ? { ...c, weight: 3 } : c);
assert.equal(R.scorecard(s.ratings, weighted, "capitol").overall, 3.7, "(3 x 3 + 4.5 + 4.5 + 4.3) / 6");
assert.deepEqual(R.scorecards(s.ratings, criteria).map(c => [c.company, c.overall]), [["Keystone Masonry", 5], ["Capitol Drywall", 4.1]], "Best first");

// The criteria are the company's: renamed, reweighted, added; one taken out after use is retired, not lost.
assert.throws(() => R.saveCriteria(criteria, [], s), /at least one/);
assert.throws(() => R.saveCriteria(criteria, [{ name: "Safety", description: "", weight: 1 }, { name: "safety", description: "", weight: 2 }], s), /listed twice/);
assert.throws(() => R.saveCriteria(criteria, [{ name: "Safety", description: "", weight: 4 }], s), /weight is 1, 2 or 3/);
const next = R.saveCriteria(criteria, [
  { id: "change-orders", name: "Change orders", description: "Fair and on time.", weight: 2 },
  { id: "on-site", name: "On-site performance", description: "", weight: 1 },
  { name: "Safety record", description: "Incidents, toolbox talks, site safety.", weight: 1 },
], { ratings: s.ratings.filter(r => r.id !== "r4") });
assert.deepEqual(next.map(c => [c.id, c.name, c.weight, Boolean(c.retired)]), [
  ["change-orders", "Change orders", 2, false], ["on-site", "On-site performance", 1, false], ["safety-record", "Safety record", 1, false],
  ["bid-responsiveness", "Bid responsiveness", 1, true], ["professionalism", "Professionalism", 1, true],
], "Kept ids, a new id from the name, used criteria retired");
assert.deepEqual(R.activeCriteria(next).map(c => c.id), ["change-orders", "on-site", "safety-record"]);
card = R.scorecard(s.ratings, next, "capitol");
assert.equal(card.overall, 3.4, "Retired criteria no longer count: (3 x 2 + 4.3) / 3");
assert.equal(card.criteria.find(c => c.criterion.id === "professionalism").average, 4.5, "Their old scores stay readable");
assert.throws(() => R.rate(s, next, { ...job, scores: { professionalism: 5 } }, "Ana"), /at least one/, "A retired criterion can't be scored");
const back = R.saveCriteria(next, [...R.activeCriteria(next), { name: "Professionalism", description: "Back again.", weight: 1 }], s);
assert.equal(back.find(c => c.name === "Professionalism").id, "professionalism", "Brought back by name, it is the same criterion");
assert.equal(back.filter(c => c.id === "professionalism").length, 1);
assert.equal(R.removeRating(s, "r2").ratings.length, s.ratings.length - 1);

// Shared by every project; the criteria are a manager's or leader's to change, the ratings anyone's who changes the work.
assert.ok(Scope.GLOBAL_DRAFT_KEYS.has("rating-criteria") && Scope.GLOBAL_DRAFT_KEYS.has("subcontractor-ratings"));
assert.deepEqual(["leader", "manager", "estimator", "viewer"].map(role => Roles.canSave(role, "rating-criteria")), [true, true, false, false]);
assert.deepEqual(["leader", "manager", "estimator", "viewer"].map(role => Roles.canSave(role, "subcontractor-ratings")), [true, true, true, false]);
assert.match(Roles.refusal("estimator", "rating-criteria"), /rating criteria/);

console.log("Subcontractor ratings checked: scores 1 to 5 per criterion, one rating per person per job, scorecards weighted and best first, criteria renamed, reweighted, added and retired (old scores kept), shared by every project, criteria changed by managers and leaders.");

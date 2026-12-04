import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

register("./ts-resolver.mjs", import.meta.url);

// Marcel's 4 Dec review, item 2: Award subcontract from the scope review, the agreement to the sub's portal, comments back
// and forth with the ball in court logged for both sides, then Execute subcontract and the trade Awarded in buyout.
// The portal part runs the real route on the local store in a temporary folder (never the live database).
const folder = mkdtempSync(join(tmpdir(), "subcontract-review-")), started = process.cwd();
process.chdir(folder);
for (const key of ["DATABASE_URL", "POSTGRES_URL", "BLOB_READ_WRITE_TOKEN"]) delete process.env[key];
process.env.PORTAL_LINK_SECRET = "test-secret";

const A = await import("../lib/award.ts");
const R = await import("../lib/subcontract-review.ts");
const Y = await import("../lib/buyout.ts");
const { setContractFiles, EMPTY_CONTRACT_FILES } = await import("../lib/contract-files.ts");
const { inviteBidder } = await import("../lib/procurement.ts");
const { deriveTodo } = await import("../lib/todo.ts");
const { sampleProcurement } = await import("../lib/data/procurement.ts");
const { sampleSubmissions, sampleAwards } = await import("../lib/data/sample-award.ts");
const { initialBidders } = await import("../lib/data/commercial.ts");
const { sampleBudget } = await import("../lib/data/budget.ts");
const { sampleFiles } = await import("../lib/data/preconstruction.ts");
const { sampleProjectRecords } = await import("../lib/projects.ts");
const T = await import("../lib/portal-store.ts");
const { sharedStore } = await import("../lib/shared-store.ts");
const { GET: portalGet, POST: portalPost } = await import("../app/api/portal/bid/route.ts");
const { POST: linkPost } = await import("../app/api/bid-portal/link/route.ts");

const at = (h) => `2026-12-04T${String(h).padStart(2, "0")}:00:00.000Z`;
const fails = (fn, field, pattern) => assert.throws(fn, e => e instanceof A.AwardRuleError && pattern.test(e.errors[field] ?? ""), `expected ${field} error ${pattern}`);
const ctx = { projectId: "jelleff", projectName: "Jelleff Recreation Center", procurement: sampleProcurement, submissions: sampleSubmissions, candidates: [], budget: sampleBudget, directory: initialBidders };
const POTOMAC = "demo-inv-r2", DISTRICT = "demo-inv-r1";
const awardOf = (state, packageId) => A.activeAward(state, packageId);

// ── Who can be awarded: the subs from the trade's scope review first ──
let buyout = Y.scheduleScopeReview(Y.EMPTY_BUYOUT, sampleProcurement, "thermal", { date: "2026-11-30", attendees: "Alex Gray, Potomac Roof Systems\nMarcel Khoury" }, "Marcel", at(9));
buyout = Y.markScopeReviewHeld(buyout, sampleProcurement, "thermal", "Marcel", at(10));
buyout = Y.recordBafo(buyout, sampleProcurement, "thermal", { bidderId: "demo-r2", company: "Potomac Roof Systems (sample)", amount: 501000 }, "Marcel", at(11));
const choices = R.awardChoices({ packageId: "thermal", procurement: sampleProcurement, submissions: sampleSubmissions, directory: initialBidders, buyout });
assert.deepEqual(choices.map(c => [c.invitationId, c.company, c.reviewed, c.amount]),
  [[POTOMAC, "Potomac Roof Systems (sample)", true, 501000], [DISTRICT, "District Roofing (sample)", false, 532000]], "Scope-reviewed first, at their best and final; the other bidder after, at its bid");
assert.match(choices[0].why, /^At the scope review on 2026-11-30 · best and final \$501,000 · bid \$508,750 \(V1\)$/);
assert.equal(choices[0].offer.amount, 501000);
assert.deepEqual(R.awardChoices({ packageId: "drywall", procurement: sampleProcurement, submissions: sampleSubmissions, directory: initialBidders, buyout }).map(c => c.company),
  ["Rock Creek Interiors", "Capitol Wall Systems"], "A declined company is not offered; without a review, cheapest bid first");

// ── Award subcontract: the rules ──
const empty = { awards: [], notifications: [] };
const input = { invitationId: POTOMAC, amount: 501000, contractorName: "MCN Build" };
fails(() => R.awardSubcontract(empty, ctx, { ...input, invitationId: "nobody" }, "Marcel", at(12)), "choice", /scope review/);
fails(() => R.awardSubcontract(empty, ctx, { ...input, invitationId: "inv-4" }, "Marcel", at(12)), "choice", /declined/);
fails(() => R.awardSubcontract(empty, ctx, { ...input, invitationId: "inv-3" }, "Marcel", at(12)), "choice", /Publish the .* bid form first/);
fails(() => R.awardSubcontract(sampleAwards, ctx, { ...input, invitationId: "demo-inv-c2" }, "Marcel", at(12)), "award", /Concrete is already awarded/);
for (const amount of [0, -5, 10.005, Number.NaN, "501000"]) fails(() => R.awardSubcontract(empty, ctx, { ...input, amount }, "Marcel", at(12)), "amount", /dollars and cents/);
fails(() => R.awardSubcontract(empty, ctx, { ...input, contractorName: " " }, "Marcel", at(12)), "contractorName", /legal name/);
fails(() => R.awardSubcontract(empty, ctx, { ...input, budgetLineId: "nope" }, "Marcel", at(12)), "budgetLineId", /no longer exists/);

// ── Award: Exhibit A Rev 1 from their bid, the agreement to their portal, ball in their court ──
let s = R.awardSubcontract(sampleAwards, ctx, { ...input, bestAndFinal: { amount: 501000, receivedAt: at(11), source: "typed" } }, "Marcel", at(12));
let award = awardOf(s, "thermal");
const id = award.id;
assert.deepEqual([award.invitationId, award.bidderId, award.amount, award.bestAndFinal.receivedAt, award.revisionNumber, award.submissionId !== "", award.snapshot.company.name, award.snapshot.company.contact],
  [POTOMAC, "demo-r2", 501000, at(11), 1, true, "Potomac Roof Systems (sample)", "Alex Gray"]);
assert.deepEqual([A.awardStage(award), award.exhibit.status, award.exhibit.revisions.length, award.subcontract.status, award.subcontract.exhibitRevision, award.subcontract.contractorName, award.review.round, award.review.contractor],
  ["agreement-subcontractor", "shared", 1, "draft", 1, "MCN Build", 1, "MCN Build"]);
assert.match(JSON.stringify(award.exhibit.revisions[0].content), /Partial per bid: Illustrative partial scope/, "Exhibit A carries their partial answer");
assert.deepEqual(R.ballInCourt(award), { party: "subcontractor", label: "Ball in court – Subcontractor", next: "Potomac Roof Systems (sample) is reviewing round 1." });
assert.deepEqual([award.review.log.length, award.review.log[0].ball, s.notifications.at(-1).kind, s.notifications.at(-1).recipientType, s.notifications.at(-1).recipient], [1, "subcontractor", "agreement-sent", "bidder", "demo-r2"]);
assert.match(award.review.log[0].text, /^Marcel awarded the subcontract to Potomac Roof Systems \(sample\) at \$501,000 and sent the agreement to their portal/);
fails(() => R.awardSubcontract(s, ctx, { ...input, invitationId: DISTRICT }, "Marcel", at(12)), "award", /Roofing is already awarded/);

// Without a portal bid the trade's whole bid form is the scope.
const withB6 = inviteBidder(structuredClone(sampleProcurement), "openings", "b6", "Marcel", at(8));
const bare = awardOf(R.awardSubcontract(empty, { ...ctx, procurement: withB6 }, { invitationId: withB6.invitations.at(-1).id, amount: 400000, contractorName: "MCN Build" }, "Marcel", at(12)), "openings");
assert.deepEqual([bare.submissionId, bare.revisionNumber, bare.snapshot.company.contact, bare.snapshot.scope.every(i => i.answer === null)], ["", 0, "Jordan Davis", true]);
const bareScope = withB6.packages.find(p => p.id === "openings").published.items.length;
assert.ok(bareScope > 0 && bare.snapshot.scope.length === bareScope && !/No scope items were included/.test(JSON.stringify(bare.exhibit.revisions[0].content)), "Every bid-form item is in Exhibit A");

// Buyout follows: contract out, their move.
const rows = (state, b = buyout) => Y.buyoutRows({ procurement: sampleProcurement, submissions: sampleSubmissions, candidates: [], directory: initialBidders, budget: sampleBudget, awards: state, buyout: b });
const roof = (state) => rows(state).find(r => r.packageId === "thermal");
assert.deepEqual((({ status, ballInCourt, bic, next, contractSent }) => [status, ballInCourt, bic, next, contractSent])(roof(s)), ["contract-out", "subcontractor", "Potomac Roof Systems (sample)", "Subcontractor reviewing the agreement", false]);

// While it's with the sub: our side waits. Exhibit A can't change under their comments; the other exhibits can (next round).
fails(() => A.reviseExhibit(s, id, award.exhibit.revisions[0].content, "x", "Marcel", at(13)), "exhibit", /with Potomac Roof Systems \(sample\) for review/);
fails(() => A.applyBestAndFinal(s, id, { amount: 499000, receivedAt: at(13), source: "typed" }, "Marcel", at(13)), "subcontract", /with the subcontractor/);
fails(() => R.sendAgreementBack(s, id, { author: "Marcel" }, at(13)), "subcontract", /Wait for it to come back/);
fails(() => R.executeAgreement(s, id, "Marcel", at(13)), "subcontract", /Both sides must agree first/);
for (const legacy of [() => A.shareExhibit(s, id, at(13)), () => A.addExhibitComment(s, id, { author: "x", party: "contractor", text: "x" }, at(13)), () => A.sendSubcontract(s, id, at(13)), () => A.signSubcontract(s, id, "subcontractor", { name: "x", title: "", email: "x@example.com" }, at(13))])
  fails(legacy, "award", /reviewed with the subcontractor under Subcontract agreement/);
fails(() => A.envelopeRequest(s, id, { subcontractor: { name: "a", email: "a@example.com" }, contractor: { name: "b", email: "b@example.com" } }), "subcontract", /Both sides must agree/);
const asset = (n, name) => ({ id: `0000000${n}-0000-4000-8000-000000000000`, name, type: "application/pdf", size: 1000 });
const partFiles = { ...EMPTY_CONTRACT_FILES, company: { name: "MCN Build" }, b: { title: "Exhibit B", sections: [{ heading: "Drawings", lines: ["A1.1 · Plan"] }] } };
const files = { ...partFiles, company: { name: "MCN Build", form: asset(1, "Agreement.pdf") }, files: Object.fromEntries(["C", "D", "E", "F", "G"].map((code, i) => [code, asset(i + 2, `Exhibit ${code}.pdf`)])) };
s = setContractFiles(s, id, files);

// ── The portal: their view only ──
let view = R.portalAgreement(s, POTOMAC, "demo-r2");
assert.deepEqual([view.status, view.stage, view.round, view.amount, view.contractor, view.exhibit.revision, view.ball.label, view.notices.length, view.otherExhibits.length],
  ["with-subcontractor", "review", 1, 501000, "MCN Build", 1, "Ball in court – Subcontractor", 1, 0], "The files added since go out with the next round");
assert.equal(R.portalAgreement(s, POTOMAC, "demo-r1"), null, "Another company's link sees nothing");
assert.equal(R.portalAgreement(s, DISTRICT), null, "The bidder who wasn't awarded sees nothing");
const legacy = R.portalAgreement(sampleAwards, "inv-2");
assert.deepEqual([legacy.status, legacy.stage, legacy.comments.length, /SIGNATURES/.test(legacy.executed.copy)], [null, "executed", 0, true], "An award made before shows its executed copy");
assert.ok(!("budgetLineId" in view) && !JSON.stringify(view).includes("provisionalTotal"), "No budget line or leveling values in their view");

// ── Their turn: comments back ──
const sub = (state) => awardOf(state, "thermal");
fails(() => R.returnAgreement(s, id, { author: "Alex Gray" }, at(14)), "comment", /Add a comment, or agree/);
fails(() => R.returnAgreement(s, id, { author: " ", comments: [{ text: "x" }] }, at(14)), "name", /Enter your name/);
fails(() => R.returnAgreement(s, id, { author: "Alex Gray", comments: [{ text: " " }] }, at(14)), "comment", /Write the comment/);
fails(() => R.returnAgreement(s, id, { author: "Alex Gray", comments: [{ text: "x".repeat(4001) }] }, at(14)), "comment", /under 4,000/);
s = R.returnAgreement(s, id, { author: "Alex Gray", comments: [{ about: "Exhibit A", text: "Remove the roof hatch: it's in the openings package." }, { about: "Agreement", text: "Retainage 5%, not 10%." }] }, at(14));
award = sub(s);
const [hatch, retainage] = award.review.comments;
assert.deepEqual([A.awardStage(award), award.exhibit.status, award.review.status, award.review.comments.map(c => [c.party, c.about, c.round, R.waitingOn(c)])],
  ["agreement-contractor", "changes-requested", "with-contractor", [["subcontractor", "Exhibit A", 1, "contractor"], ["subcontractor", "Agreement", 1, "contractor"]]]);
const told = s.notifications.at(-1);
assert.deepEqual([told.kind, told.recipientType, told.recipient], ["agreement-returned", "team", award.snapshot.packageOwner]);
assert.equal(told.text, "Roofing sub has reviewed, your turn. Potomac Roof Systems (sample) sent the subcontract agreement back: 2 new comments.", "Marcel: \"Concrete sub has reviewed, your turn.\"");
assert.deepEqual(R.unreadContractNotices(s).map(n => n.id)[0], told.id, "The bell shows it first");
assert.deepEqual(R.ballInCourt(award), { party: "contractor", label: "Ball in court – General contractor", next: "Answer Potomac Roof Systems (sample)'s 2 comments and send it back." });
assert.deepEqual([award.review.log.at(-1).party, award.review.log.at(-1).ball, award.review.log.at(-1).text], ["subcontractor", "contractor", "Alex Gray (Potomac Roof Systems (sample)) sent the agreement back: 2 new comments."]);
assert.deepEqual((({ ballInCourt, bic, next }) => [ballInCourt, bic, next])(roof(s)), ["contractor", "Our team", "Answer the subcontractor's comments"]);
fails(() => R.returnAgreement(s, id, { author: "Alex Gray", comments: [{ text: "One more" }] }, at(14)), "subcontract", /with the general contractor now/);
const tasks = deriveTodo({ project: sampleProjectRecords[0], documents: sampleFiles, procurement: sampleProcurement, submissions: sampleSubmissions, leveling: null, budget: sampleBudget, awards: s, buyout }).tasks;
assert.ok(tasks.some(t => t.id === "award:agreement-contractor:thermal" && t.status === "todo" && t.screen === "contracts"), "The to-do asks the team to answer");

// ── Our turn: each comment accepted, rejected or replied to, then back to them ──
fails(() => R.sendAgreementBack(s, id, { author: "Marcel", answers: [{ commentId: hatch.id, kind: "accept" }] }, at(15)), "comment", /every comment from Potomac .* 1 is still open/);
fails(() => R.sendAgreementBack(s, id, { author: "Marcel", answers: [{ commentId: hatch.id, kind: "withdraw" }] }, at(15)), "comment", /Only the side that wrote/);
fails(() => R.sendAgreementBack(s, id, { author: "Marcel", answers: [{ commentId: hatch.id, kind: "reply", text: " " }, { commentId: retainage.id, kind: "accept" }] }, at(15)), "comment", /Write the reply/);
fails(() => R.sendAgreementBack(s, id, { author: "Marcel", answers: [{ commentId: hatch.id, kind: "accept" }, { commentId: hatch.id, kind: "reject" }] }, at(15)), "comment", /once/);
fails(() => R.sendAgreementBack(s, id, { author: "Marcel", answers: [{ commentId: "gone", kind: "accept" }] }, at(15)), "comment", /no longer exists/);
fails(() => R.sendAgreementBack(s, id, { author: "Marcel", answers: [{ commentId: hatch.id, kind: "maybe" }] }, at(15)), "comment", /Accept, reject, reply to or withdraw/);
// Accepting the hatch means a new Exhibit A revision, made on our turn.
const rev2 = { ...award.exhibit.revisions[0].content, sections: [...award.exhibit.revisions[0].content.sections, { heading: "Roof hatch", lines: ["Roof hatch by the openings trade."] }] };
s = A.reviseExhibit(s, id, rev2, "Roof hatch moved to openings", "Marcel", at(15));
const unchanged = s;
s = R.sendAgreementBack(s, id, { author: "Marcel", answers: [{ commentId: hatch.id, kind: "accept", text: "Agreed, see Rev 2." }, { commentId: retainage.id, kind: "reply", text: "10% to substantial completion, then 5%?" }], comments: [{ about: "Exhibit E", text: "Confirm the roofing start date." }] }, at(16));
award = sub(s);
assert.deepEqual([award.review.status, award.review.round, award.exhibit.status, award.subcontract.exhibitRevision, award.subcontract.attachments?.b?.title, award.review.sentAt],
  ["with-subcontractor", 2, "shared", 2, "Exhibit B", at(16)], "Round 2 carries Exhibit A Rev 2 and the files");
assert.deepEqual(award.review.comments.map(c => [c.about, c.decision?.kind ?? null, R.waitingOn(c)]), [["Exhibit A", "accepted", null], ["Agreement", null, "subcontractor"], ["Exhibit E", null, "subcontractor"]]);
assert.equal(award.review.log.at(-1).text, "Marcel sent round 2 back to Potomac Roof Systems (sample) (1 new comment, 1 accepted and 1 reply), with Exhibit A Rev 2.");
assert.deepEqual([s.notifications.at(-1).kind, s.notifications.at(-1).recipientType, s.notifications.at(-1).text], ["agreement-sent", "bidder", "Round 2 of the Roofing subcontract agreement is ready for your review: 1 new comment, 1 accepted and 1 reply."]);
assert.ok(unchanged !== s && A.awardStage(sub(unchanged)) === "agreement-contractor", "Pure: the earlier state is untouched");
view = R.portalAgreement(s, POTOMAC);
assert.deepEqual([view.round, view.exhibit.revision, view.otherExhibits.find(e => e.code === "B").attached, view.otherExhibits.find(e => e.code === "C").attached], [2, 2, true, true]);

// ── Their turn again: agreement needs every comment settled ──
const settled = sub(s).review.comments;
fails(() => R.agreeAgreement(s, id, { author: "Alex Gray" }, at(17)), "comment", /2 comments are still open/);
fails(() => R.agreeAgreement(s, id, { author: "Alex Gray", answers: [{ commentId: settled[1].id, kind: "accept" }] }, at(17)), "comment", /accepts or rejects your comment/);
fails(() => R.returnAgreement(s, id, { author: "Alex Gray", answers: [{ commentId: settled[1].id, kind: "withdraw" }] }, at(17)), "comment", /Answer the general contractor's 1 comment first/);
s = R.agreeAgreement(s, id, { author: "Alex Gray", answers: [{ commentId: settled[1].id, kind: "withdraw", text: "Fine with 10% then 5%." }, { commentId: settled[2].id, kind: "accept", text: "Start 2027-03-01." }] }, at(17));
award = sub(s);
assert.deepEqual([A.awardStage(award), award.review.status, award.review.agreed, award.exhibit.status, award.exhibit.agreement.revisionNumber, award.exhibit.agreement.party],
  ["agreement-agreed", "agreed", { by: "Alex Gray", at: at(17), round: 2, exhibitRevision: 2 }, "agreed", 2, "subcontractor"]);
assert.equal(s.notifications.at(-1).text, "Roofing sub has agreed, your turn. Potomac Roof Systems (sample) agreed to the subcontract agreement: execute it to award the trade.");
assert.deepEqual(R.ballInCourt(award).next, "Potomac Roof Systems (sample) agreed. Execute the subcontract.");
assert.deepEqual((({ status, next }) => [status, next])(roof(s)), ["contract-out", "Execute the subcontract"]);

// Agreed is agreed: changing anything means reopening, and it goes back to them.
fails(() => A.reviseExhibit(s, id, rev2, "x", "Marcel", at(18)), "exhibit", /Reopen the agreement/);
fails(() => setContractFiles(s, id, files), "subcontract", /Reopen the agreement/);
fails(() => A.applyBestAndFinal(s, id, { amount: 499000, receivedAt: at(18), source: "typed" }, "Marcel", at(18)), "subcontract", /Reopen the agreement/);
fails(() => R.sendAgreementBack(s, id, { author: "Marcel" }, at(18)), "subcontract", /Execute the subcontract, or reopen/);
fails(() => R.reopenAgreement(s, id, " ", "Marcel", at(18)), "reason", /Say what needs to change/);
const reopened = R.reopenAgreement(s, id, "The owner moved the start date.", "Marcel", at(18));
assert.deepEqual([sub(reopened).review.status, sub(reopened).review.agreed, sub(reopened).exhibit.status, reopened.notifications.at(-1).kind], ["with-contractor", null, "draft", "agreement-reopened"]);
const again = R.agreeAgreement(R.sendAgreementBack(reopened, id, { author: "Marcel" }, at(19)), id, { author: "Alex Gray" }, at(20));
assert.deepEqual([sub(again).review.round, sub(again).review.status, sub(again).review.log.at(-2).text], [3, "agreed", "Marcel sent round 3 back to Potomac Roof Systems (sample), with Exhibit A Rev 2."]);

// ── Execute: the final copy to their portal, the trade Awarded ──
s = R.executeAgreement(s, id, "Marcel", at(21));
award = sub(s);
assert.deepEqual([A.awardStage(award), award.subcontract.status, award.subcontract.executedAt, R.ballInCourt(award).party, award.review.log.at(-1).ball], ["executed", "executed", at(21), null, null]);
assert.match(award.subcontract.executedCopy, /AGREEMENT\n {2}Agreed for Potomac Roof Systems \(sample\) by Alex Gray, .*round 2, Exhibit A revision 2\)\n {2}Executed for MCN Build by Marcel/);
assert.match(award.subcontract.executedCopy, /Roof hatch by the openings trade\./, "The agreed Exhibit A is in it");
assert.deepEqual(s.notifications.slice(-2).map(n => [n.kind, n.recipientType]), [["subcontract-executed", "team"], ["subcontract-executed", "bidder"]]);
const done = roof(s);
assert.deepEqual([done.status, Y.BUYOUT_STATUS_LABEL[done.status], done.executed, done.bic, done.award.amount], ["executed", "Awarded", true, "Closed", 501000], "Marcel: Execute marks the trade Awarded in Scope review & buyout");
view = R.portalAgreement(s, POTOMAC);
assert.deepEqual([view.stage, view.executed.at, view.notices[0].text], ["executed", at(21), "The Roofing subcontract is executed. The final copy is here in your portal."]);
fails(() => R.executeAgreement(s, id, "Marcel", at(22)), "subcontract", /went out for signature; the review is closed/);
fails(() => A.cancelAward(s, id, "x", "Marcel", at(22)), "award", /executed subcontract cannot be cancelled/);

// An incomplete contract package blocks execution, as it blocks sending for signature.
{
  let p = R.awardSubcontract(sampleAwards, ctx, input, "Marcel", at(12));
  const pid = awardOf(p, "thermal").id;
  p = setContractFiles(p, pid, partFiles);
  p = R.returnAgreement(p, pid, { author: "Alex Gray", comments: [{ text: "Where is Exhibit C?" }] }, at(13));
  p = R.sendAgreementBack(p, pid, { author: "Marcel", answers: [{ commentId: awardOf(p, "thermal").review.comments[0].id, kind: "reply", text: "Coming." }] }, at(14));
  p = R.agreeAgreement(p, pid, { author: "Alex Gray", answers: [{ commentId: awardOf(p, "thermal").review.comments[0].id, kind: "withdraw" }] }, at(15));
  fails(() => R.executeAgreement(p, pid, "Marcel", at(16)), "subcontract", /Complete the contract package first: Agreement form, Exhibit C/);
}

// ── DocuSign, when connected: an agreed subcontract goes out for signature, and DocuSign completes it ──
{
  let d = R.awardSubcontract(sampleAwards, ctx, { invitationId: "demo-inv-d2", amount: 398500, contractorName: "MCN Build" }, "Marcel", at(12));
  const did = awardOf(d, "openings").id;
  const signers = { subcontractor: { name: "Casey Bell", email: "casey@example.com" }, contractor: { name: "Marcel Khoury", email: "marcel@example.com" } };
  fails(() => R.sendAgreementForSignature(d, did, { envelopeId: "env-1", status: "sent" }, signers, "Marcel", at(13)), "subcontract", /Both sides must agree/);
  d = R.agreeAgreement(d, did, { author: "Casey Bell" }, at(13));
  assert.equal(A.envelopeRequest(d, did, signers).subcontractorName, "Metro Openings (sample)");
  d = R.sendAgreementForSignature(d, did, { envelopeId: "env-1", status: "sent" }, signers, "Marcel", at(14));
  assert.deepEqual([A.awardStage(awardOf(d, "openings")), R.ballInCourt(awardOf(d, "openings")).party, awardOf(d, "openings").review.log.at(-1).ball], ["signature-pending", "subcontractor", "subcontractor"]);
  assert.equal(R.portalAgreement(d, "demo-inv-d2").stage, "signing");
  fails(() => R.returnAgreement(d, did, { author: "Casey Bell", comments: [{ text: "x" }] }, at(15)), "subcontract", /went out for signature/);
  const signer = (routingOrder, name, email) => ({ routingOrder, name, email, status: "completed", signedAt: at(16), declinedReason: "" });
  d = R.followEnvelope(d, did, { id: "env-1", status: "completed", signers: [signer(1, "Casey Bell", "casey@example.com"), signer(2, "Marcel Khoury", "marcel@example.com")], completedAt: at(17), voidedReason: "" }, at(18));
  const signed = awardOf(d, "openings");
  assert.deepEqual([A.awardStage(signed), signed.subcontract.executedAt, signed.review.log.slice(-3).map(e => e.text)],
    ["executed", at(17), ["Casey Bell signed in DocuSign.", "Marcel Khoury countersigned in DocuSign.", "The subcontract is executed in DocuSign. The final copy is in Metro Openings (sample)'s portal."]]);
}

assert.equal(R.turnWords({ accept: 0, reject: 2, reply: 1, withdraw: 0, added: 0 }), "2 rejected and 1 reply");
assert.equal(R.turnWords({ accept: 0, reject: 0, reply: 0, withdraw: 0, added: 0 }), "");

// ── The portal route: their link opens their agreement; they comment and agree there, and nobody else can ──
const store = sharedStore(), PROJECT = "jelleff", origin = "https://structor.test";
const link = async (invitationId, company) => new URL((await (await linkPost(new Request(`${origin}/api/bid-portal/link`, { method: "POST", body: JSON.stringify({ projectId: PROJECT, invitationId, projectName: "Project 1", company, contact: "Alex Gray", email: "alex@example.com", by: "Marcel" }) }))).json()).path, origin).searchParams.get("t");
const potomac = await link(POTOMAC, "Potomac Roof Systems"), district = await link(DISTRICT, "District Roofing");
const url = token => `${origin}/api/portal/bid?t=${encodeURIComponent(token)}`;
const open = async token => (await (await portalGet(new Request(url(token)))).json()).view;
const act = async (token, body) => { const r = await portalPost(new Request(url(token), { method: "POST", body: JSON.stringify(body) })); return { status: r.status, body: await r.json() }; };
assert.equal((await open(potomac)).agreement, null, "Before the award there is nothing to review");
const fresh = R.awardSubcontract(T.startingAwards(PROJECT), ctx, input, "Marcel", at(12));
await store.save(PROJECT, "awards", T.packRow(fresh), 0, "test");
let portal = (await open(potomac)).agreement;
assert.deepEqual([portal.trade, portal.status, portal.ball.label, portal.round], ["Roofing", "with-subcontractor", "Ball in court – Subcontractor", 1]);
assert.equal((await open(district)).agreement, null, "The other bidder's link shows no agreement");
assert.equal((await act(district, { action: "agreement-return", author: "Sam Park", comments: [{ text: "x" }] })).status, 422, "Nor can it comment");
assert.deepEqual(await act(potomac, { action: "agreement-return", author: "Alex Gray", comments: [] }).then(r => [r.status, r.body.errors?.comment]), [422, "Add a comment, or agree to the agreement as it stands."]);
let sent = await act(potomac, { action: "agreement-return", author: "Alex Gray", comments: [{ about: "Agreement", text: "Retainage 5%." }] });
assert.equal(sent.status, 200);
assert.deepEqual([sent.body.view.agreement.status, sent.body.view.agreement.ball.label, sent.body.view.agreement.comments[0].text], ["with-contractor", "Ball in court – General contractor", "Retainage 5%."]);
const stored = (await T.readRow(store, PROJECT, "awards", null)).value;
assert.deepEqual([A.awardStage(awardOf(stored, "thermal")), stored.notifications.at(-1).text], ["agreement-contractor", "Roofing sub has reviewed, your turn. Potomac Roof Systems (sample) sent the subcontract agreement back: 1 new comment."], "It lands in the project's shared awards, where Contracts reads it");
assert.equal((await act(potomac, { action: "agreement-agree", author: "Alex Gray" })).status, 422, "Not their turn");
const answered = R.sendAgreementBack(stored, awardOf(stored, "thermal").id, { author: "Marcel", answers: [{ commentId: awardOf(stored, "thermal").review.comments[0].id, kind: "reject", text: "10% stands." }] }, at(15));
await store.save(PROJECT, "awards", T.packRow(answered), (await T.readRow(store, PROJECT, "awards", null)).version, "test");
sent = await act(potomac, { action: "agreement-agree", author: "Alex Gray" });
assert.deepEqual([sent.status, sent.body.view.agreement.status, sent.body.view.agreement.log.length], [200, "agreed", 4]);

process.chdir(started);
rmSync(folder, { recursive: true, force: true });
console.log("Subcontract review checked: award from the scope review, the agreement in the sub's portal, comments accepted, rejected and replied to round by round with the ball in court logged, agreement, reopening, execution (and DocuSign), and the trade Awarded in buyout.");
process.exit(0);

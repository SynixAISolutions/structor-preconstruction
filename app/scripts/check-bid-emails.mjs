// Emails to subcontractors (lib/bid-emails, lib/email-send, /api/email; roadmap "Email that sends itself"): invitations,
// reminders, the award notice and the thank-you to the others, written once, sent by Structor when the workspace has an
// email service (Resend) or written in the estimator's own email program; only by a role that may (lib/roles).
import assert from "node:assert/strict";
import { register } from "node:module";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

register("./ts-resolver.mjs", import.meta.url);
const E = await import("../lib/bid-emails.ts");
const S = await import("../lib/email-send.ts");

const facts = { projectName: "Whittier ES", trade: "Drywall", company: "Ace Walls", contact: "Dana Ruiz", to: "dana@acewalls.example", from: "Marcel Khoury", due: "2026-12-18", link: "https://structor.example/portal/bid?t=abc" };
assert.equal(E.dueLabel("2026-12-18"), "Friday, December 18, 2026");
assert.equal(E.dueLabel(""), "");
const invite = E.invitationEmail(facts);
assert.equal(invite.subject, "Invitation to bid: Drywall, Whittier ES");
assert.match(invite.text, /^Hi Dana Ruiz,/);
assert.match(invite.text, /Bids are due Friday, December 18, 2026\./);
assert.match(invite.text, /https:\/\/structor\.example\/portal\/bid\?t=abc/);
assert.match(invite.text, /Thank you,\nMarcel Khoury$/);
const remind = E.reminderEmail({ ...facts, contact: "" });
assert.equal(remind.subject, "Reminder: Drywall bid due Friday, December 18, 2026, Whittier ES");
assert.match(remind.text, /^Hi Ace Walls,/, "No contact name: the company");
assert.match(E.reminderEmail({ ...facts, due: undefined }).text, /is still open/);
assert.match(E.awardEmail(facts).text, /intend to award the Drywall subcontract to Ace Walls/);
const regret = E.regretEmail(facts);
assert.equal(regret.subject, "Drywall bid result, Whittier ES");
assert.match(regret.text, /awarded this subcontract to another firm/);
assert.doesNotMatch(regret.text, /portal\/bid/, "The others get no link");
assert.equal(E.agreementEmail(facts, "review").subject, "Subcontract for your review: Drywall, Whittier ES");
assert.match(E.agreementEmail(facts, "review").text, /comment on anything you would change, and send it back, or agree to it:\n\nhttps:/);
assert.equal(E.agreementEmail(facts, "executed").subject, "Executed subcontract: Drywall, Whittier ES");
assert.equal(E.mailto(invite), `mailto:dana%40acewalls.example?subject=${encodeURIComponent(invite.subject)}&body=${encodeURIComponent(invite.text)}`);
assert.deepEqual(E.stillToBid({ invitations: [
  { id: "1", packageId: "dw", status: "invited" }, { id: "2", packageId: "dw", status: "bidding" }, { id: "3", packageId: "dw", status: "submitted" },
  { id: "4", packageId: "dw", status: "declined" }, { id: "5", packageId: "pt", status: "invited" },
] }, "dw").map(i => i.id), ["1", "2"], "Reminders go to those still to bid");
assert.deepEqual(["a@b.co", " a@b.co ", "a@b", "a b@c.co", "", null].map(E.sendable), [true, true, false, false, false, false]);

// Sending: Resend, once RESEND_API_KEY and EMAIL_FROM are set; nothing without them.
assert.deepEqual(S.emailSetup({}), { configured: false, from: "" });
assert.deepEqual(S.emailSetup({ RESEND_API_KEY: "re_x", EMAIL_FROM: "Bids <bids@mcn.example>" }), { configured: true, from: "Bids <bids@mcn.example>" });
await assert.rejects(() => S.sendEmail({ to: "a@b.co", subject: "s", text: "t" }, {}), S.EmailNotSetUp);
let asked = null;
const fake = async (url, init) => { asked = { url, init }; return new Response(JSON.stringify({ id: "em_1" }), { status: 200 }); };
assert.equal(await S.sendEmail({ to: "dana@acewalls.example", subject: invite.subject, text: invite.text, replyTo: "marcel@mcn.example" }, { RESEND_API_KEY: "re_x", EMAIL_FROM: "Bids <bids@mcn.example>" }, fake), "em_1");
assert.equal(asked.url, "https://api.resend.com/emails");
assert.equal(asked.init.headers.authorization, "Bearer re_x");
assert.deepEqual(JSON.parse(asked.init.body), { from: "Bids <bids@mcn.example>", to: ["dana@acewalls.example"], subject: invite.subject, text: invite.text, reply_to: "marcel@mcn.example" });
await assert.rejects(() => S.sendEmail({ to: "a@b.co", subject: "s", text: "t" }, { RESEND_API_KEY: "re_x", EMAIL_FROM: "x@y.co" }, async () => new Response(JSON.stringify({ message: "domain not verified" }), { status: 403 })), /domain not verified/);

// The route: who may send what. In a fresh folder, so the local copy's .data/ is never touched.
process.chdir(mkdtempSync(join(tmpdir(), "structor-emails-")));
delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL;
delete process.env.DEMO_PASSWORD; delete process.env.VERCEL; delete process.env.RESEND_API_KEY; delete process.env.EMAIL_FROM;
const Route = await import("../app/api/email/route.ts");
const post = (body, session = "open") => Route.POST(new Request("http://structor.test/api/email", { method: "POST", headers: { "content-type": "application/json", "x-structor-session": session }, body: JSON.stringify(body) }));
assert.deepEqual(await (await Route.GET(new Request("http://structor.test/api/email", { headers: { "x-structor-session": "open" } }))).json(), { configured: false, from: "" });
const notSetUp = await post(invite);
assert.equal(notSetUp.status, 503, "Without an email service nothing is sent");
assert.match((await notSetUp.json()).error, /Write the email/);
assert.equal((await post({ ...invite, to: "nobody" })).status, 400);
assert.equal((await post({ ...invite, kind: "spam" })).status, 400);
assert.equal((await post({ ...invite, subject: "" })).status, 400);
process.env.RESEND_API_KEY = "re_x"; process.env.EMAIL_FROM = "Bids <bids@mcn.example>";
const realFetch = globalThis.fetch;
globalThis.fetch = fake;
try {
  const ok = await post(invite);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).id, "em_1");
  // A person's role (lib/roles): an estimator invites and reminds but doesn't send award notices; a viewer sends nothing.
  const { accountStore } = await import("../lib/account-store.ts");
  const estimator = await accountStore().create({ name: "Safi", email: "safi@mcn.example", role: "estimator", hash: "x" });
  const viewer = await accountStore().create({ name: "Rawad", email: "rawad@mcn.example", role: "viewer", hash: "x" });
  assert.equal((await post(E.reminderEmail(facts), `account:${estimator.id}`)).status, 200, "An estimator reminds bidders");
  assert.equal((await post(E.awardEmail(facts), `account:${estimator.id}`)).status, 403, "but award notices are a manager's");
  assert.equal((await post(E.agreementEmail(facts, "review"), `account:${estimator.id}`)).status, 403, "and so are the subcontract's");
  assert.equal((await post(E.invitationEmail(facts), `account:${viewer.id}`)).status, 403, "A viewer sends nothing");
  process.env.DEMO_PASSWORD = "team-password-for-checks";
  assert.equal((await post(E.awardEmail(facts), "team")).status, 200, "The team password sends award notices");
} finally {
  globalThis.fetch = realFetch;
  delete process.env.RESEND_API_KEY; delete process.env.EMAIL_FROM; delete process.env.DEMO_PASSWORD;
}

console.log("Bid emails checked: the invitation, reminder, award notice and thank-you, with the due date, the private link (not for the others) and the sender's name; mailto links; who is still to bid; sending through Resend only once it is set up (key, sender, reply-to, a refusal's reason); the route refusing bad requests, and answering when nothing can be sent.");

// Accounts and roles (lib/roles; Marcel's Features list, item 34, priority 1): each person signs in with their own email
// and password and acts under their own name; the role says what they may change, and the server refuses the rest. Run
// in a fresh folder, so the local copy's .data/ is never touched: the file stores stand in for the database.
import assert from "node:assert/strict";
import { register } from "node:module";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

register("./ts-resolver.mjs", import.meta.url);
process.chdir(mkdtempSync(join(tmpdir(), "structor-accounts-")));
delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL; delete process.env.VERCEL;
process.env.DEMO_PASSWORD = "team-password-for-checks";

const R = await import("../lib/roles.ts");
const W = await import("../lib/passwords.ts");
const D = await import("../lib/demo-password.ts");
const S = await import("../lib/account-store.ts");
const Q = await import("../lib/request-session.ts");

// ── Roles ──
assert.deepEqual(R.ROLES.map(r => r.id), ["leader", "manager", "estimator", "viewer"]);
assert.deepEqual(["team", "leader", "manager", "estimator", "viewer"].map(r => R.canSave(r, "procurement")), [true, true, true, true, false], "A viewer changes nothing");
assert.deepEqual(["team", "leader", "manager", "estimator"].map(r => R.canSave(r, "awards")), [true, true, true, false], "An estimator doesn't award");
assert.equal(R.canSave("estimator", "buyout"), false);
assert.deepEqual(["team", "leader", "manager", "estimator", "viewer"].map(R.canDeleteProject), [true, true, true, false, false]);
assert.deepEqual(["team", "leader", "manager", "estimator", "viewer"].map(R.canManageAccounts), [true, true, false, false, false]);
assert.equal(R.canRunAi("viewer"), false);
assert.match(R.refusal("estimator", "awards"), /project manager or a division leader/);
assert.match(R.refusal("viewer", "procurement"), /change nothing/);
assert.deepEqual([R.initials("Marcel Khoury"), R.initials("safi"), R.initials("  ")], ["MK", "S", "?"]);

// ── Passwords: scrypt hashes, never the password ──
const hash = await W.hashPassword("correct horse battery");
assert.match(hash, /^scrypt\$16384\$8\$1\$/);
assert.ok(!hash.includes("correct"));
assert.equal(await W.passwordFits("correct horse battery", hash), true);
assert.equal(await W.passwordFits("correct horse batterY", hash), false);
assert.notEqual(await W.hashPassword("correct horse battery"), hash, "Each hash has its own salt");
assert.equal(W.passwordProblem("short"), "Use at least 10 characters.");
assert.equal(W.passwordProblem("long enough!"), null);
assert.match(W.temporaryPassword(), /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);

// ── Sessions: the team's, and a person's, signed with the team password ──
const secret = process.env.DEMO_PASSWORD, now = Date.parse("2026-12-11T02:00:00Z");
const team = await D.sessionToken(secret, now);
assert.deepEqual(await D.cookieSession(team, secret, now), { kind: "team" }, "The team's session as before");
const id = "0123456789abcdef01";
const person = await D.accountToken(secret, id, now);
assert.match(person, /^a\.\d{13}\.0123456789abcdef01\./);
assert.deepEqual(await D.cookieSession(person, secret, now), { kind: "account", id });
assert.equal(await D.cookieSession(person, "another password", now), null, "Changing the password ends every session");
assert.equal(await D.cookieSession(person.replace(id, "fedcba9876543210fe"), secret, now), null, "Another person's id doesn't carry the signature");
assert.equal(await D.cookieSession(person, secret, now + 31 * 86_400_000), null, "It ends after 30 days");
assert.equal(await D.cookieSession(`${person}.extra`, secret, now), null);
await assert.rejects(() => D.accountToken(secret, "not-an-id", now));

// ── The accounts, in the local file store ──
const store = S.accountStore();
assert.ok(store, "A local copy keeps accounts in a file");
const leader = await store.create({ name: "Marcel Khoury", email: "Marcel@Example.com ", role: "leader", hash: await W.hashPassword("leader password 1") });
assert.equal(leader.email, "marcel@example.com", "Emails are kept trimmed and lower case");
assert.equal("hash" in leader, false, "A hash never leaves the store");
assert.equal(await store.create({ name: "Again", email: "MARCEL@example.com", role: "viewer", hash: "x" }), null, "One account an email");
assert.equal((await store.byEmail("marcel@EXAMPLE.com")).id, leader.id);
const estimator = await store.create({ name: "Safi", email: "safi@example.com", role: "estimator", hash: await W.hashPassword("estimator pass 1") });
const viewer = await store.create({ name: "Rawad", email: "rawad@example.com", role: "viewer", hash: await W.hashPassword("viewer password 1") });
assert.equal((await store.update(viewer.id, { role: "manager" })).role, "manager");
await store.update(viewer.id, { role: "viewer" });
assert.deepEqual((await store.list()).map(a => a.name), ["Marcel Khoury", "Rawad", "Safi"]);
assert.deepEqual(await store.settings(), { teamSignIn: true });

// ── Who a request acts for (proxy.ts sets the header from the cookie) ──
const asked = (session, init = {}) => new Request("http://structor.test/api/x", { ...init, headers: { ...(session ? { [D.SESSION_HEADER]: session } : {}), ...(init.headers ?? {}) } });
assert.deepEqual((await Q.requestSession(asked("open"))).acting, "team", "No password set: a local copy opens everything");
assert.deepEqual((await Q.requestSession(asked(`account:${estimator.id}`))).acting, "estimator");
assert.equal((await Q.requestSession(asked(`account:${estimator.id}`))).name, "Safi");
assert.equal(await Q.requestSession(asked("account:ffffffffffffffffff")), null, "A removed account acts for no one");
assert.equal(await Q.requestSession(asked(null)), null);

// ── Saving: the server refuses what a role can't change, and records who changed it ──
const Shared = await import("../app/api/shared/route.ts");
const save = (session, key, value = { lines: [] }, base = 0) => Shared.PUT(new Request(`http://structor.test/api/shared?scope=p1&key=${key}&base=${base}`, { method: "PUT", body: gzipSync(JSON.stringify(value)), headers: { [D.SESSION_HEADER]: session } }));
assert.equal((await save(`account:${viewer.id}`, "procurement")).status, 403, "A viewer's save is refused");
assert.match((await (await save(`account:${viewer.id}`, "procurement")).json()).error, /change nothing/);
assert.equal((await save(`account:${estimator.id}`, "awards")).status, 403, "An estimator can't change the awards");
assert.equal((await save(`account:${estimator.id}`, "procurement")).status, 200, "An estimator saves scopes");
assert.equal((await save(`account:${leader.id}`, "awards")).status, 200, "A division leader awards");
const rows = await (await import("../lib/shared-store.ts")).sharedStore().list("p1");
assert.deepEqual(rows.map(r => [r.key, r.updatedBy]), [["awards", "Marcel Khoury"], ["procurement", "Safi"]], "Each save carries its person's name");
assert.equal((await save(`account:${estimator.id}`, "project", { name: "P1", deleted: { at: "x" } })).status, 403, "An estimator can't delete a project");
const remove = session => Shared.DELETE(new Request("http://structor.test/api/shared?scope=p1", { method: "DELETE", headers: { [D.SESSION_HEADER]: session } }));
assert.equal((await remove(`account:${estimator.id}`)).status, 403);
assert.equal((await Shared.GET(new Request("http://structor.test/api/shared?scope=p1", { headers: { [D.SESSION_HEADER]: `account:${viewer.id}` } }))).status, 200, "A viewer reads everything");

// ── Signing in ──
const Login = await import("../app/api/login/route.ts");
const signIn = body => Login.POST(new Request("http://structor.test/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const ok = await signIn({ email: "SAFI@example.com", password: "estimator pass 1" });
assert.equal(ok.status, 200);
const cookie = ok.headers.get("set-cookie");
assert.match(cookie, new RegExp(`structor_session=a\\.\\d{13}\\.${estimator.id}\\.`), "A person's sign-in sets their session");
assert.match(cookie, /HttpOnly/i);
assert.equal((await signIn({ email: "safi@example.com", password: "wrong password" })).status, 401);
assert.equal((await signIn({ password: secret })).status, 200, "The team password still signs in");

// ── Managing accounts: a division leader, and the team password; the last way in is kept ──
const Accounts = await import("../app/api/accounts/route.ts");
const manage = (session, method, body, query = "") => Accounts[method](new Request(`http://structor.test/api/accounts${query}`, { method, headers: { [D.SESSION_HEADER]: session, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }));
assert.equal((await manage(`account:${estimator.id}`, "GET")).status, 403, "Only a division leader manages accounts");
const added = await manage("team", "POST", { name: "  Chris  Park ", email: "chris@example.com", role: "manager" });
assert.equal(added.status, 201);
const { account: chris, password: chrisPassword } = await added.json();
assert.equal(chris.name, "Chris Park");
assert.match(chrisPassword, /^[a-z2-9]{4}-/, "A temporary password, answered once");
assert.equal((await signIn({ email: "chris@example.com", password: chrisPassword })).status, 200, "It signs them in");
assert.equal((await manage("team", "POST", { name: "Dup", email: "CHRIS@example.com", role: "viewer" })).status, 409);
assert.equal((await manage("team", "PUT", { teamSignIn: false })).status, 409, "The team password can't turn itself off");
assert.equal((await manage(`account:${leader.id}`, "PUT", { teamSignIn: false })).status, 200, "A division leader's own account can");
Q.forgetSessions();
assert.equal((await signIn({ password: secret })).status, 401, "Then the team password no longer signs in");
assert.equal(await Q.requestSession(asked("team")), null, "and a team session acts for no one");
assert.equal((await manage(`account:${leader.id}`, "PATCH", { id: leader.id, role: "manager" })).status, 409, "The last division leader stays one");
assert.equal((await manage(`account:${leader.id}`, "DELETE", null, `?id=${leader.id}`)).status, 409);
const reset = await (await manage(`account:${leader.id}`, "PATCH", { id: estimator.id, reset: true })).json();
assert.equal((await signIn({ email: "safi@example.com", password: "estimator pass 1" })).status, 401, "A reset password replaces the old one");
assert.equal((await signIn({ email: "safi@example.com", password: reset.password })).status, 200);
await manage(`account:${leader.id}`, "PATCH", { id: viewer.id, disabled: true });
Q.forgetSessions();
assert.equal(await Q.requestSession(asked(`account:${viewer.id}`)), null, "A turned-off person acts for no one at once");
assert.equal((await signIn({ email: "rawad@example.com", password: "viewer password 1" })).status, 401);

// ── One's own password ──
const Me = await import("../app/api/me/route.ts");
const meAs = session => Me.GET(new Request("http://structor.test/api/me", { headers: { [D.SESSION_HEADER]: session } }));
assert.deepEqual(await (await meAs(`account:${chris.id}`)).json(), { kind: "account", name: "Chris Park", email: "chris@example.com", role: "manager", roleName: "Project manager", teamSignIn: false });
const change = body => Me.PATCH(new Request("http://structor.test/api/me", { method: "PATCH", headers: { [D.SESSION_HEADER]: `account:${chris.id}`, "content-type": "application/json" }, body: JSON.stringify(body) }));
assert.equal((await change({ current: "wrong", password: "a brand new one" })).status, 400);
assert.equal((await change({ current: chrisPassword, password: "short" })).status, 400);
assert.equal((await change({ current: chrisPassword, password: "a brand new one" })).status, 200);
assert.equal((await signIn({ email: "chris@example.com", password: "a brand new one" })).status, 200);

console.log("Accounts checked: four roles and what each may save, delete and manage; scrypt passwords; a person's signed session beside the team's; the account store; the server refusing a viewer's save, an estimator's award and project deletion, and recording each save under its person; signing in by email or team password; adding people with a temporary password, resets, turning people off; the team password turned off only from a leader's own account, and the last leader kept; changing one's own password.");

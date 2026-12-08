// Marcel, 7 Dec: a company's own roles for the project team, and the trades each team member owns.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const T = await import("../lib/project-team.ts");
const P = await import("../lib/procurement.ts");

// Roles: the standard list, then every role the company typed on any project, once each, in order.
const projects = [{ team: [{ name: "Safi Rahimi", role: "Estimator" }, { name: "Ana Lopez", role: " Senior  estimator " }] }, { team: [{ name: "Joe Bloggs", role: "senior estimator" }, { name: "Kim Ng", role: "Assistant PM" }] }];
const roles = T.teamRoles(projects);
assert.deepEqual(roles.slice(0, T.CONSTRUCTION_ROLES.length), [...T.CONSTRUCTION_ROLES], "The standard roles first");
assert.deepEqual(roles.slice(T.CONSTRUCTION_ROLES.length), ["Assistant PM", "Senior estimator"], "Then the company's own, tidied, once each, in order");
assert.deepEqual(T.teamRoles([], ["Field engineer", "estimator"]).slice(T.CONSTRUCTION_ROLES.length), ["Field engineer"], "A standard role typed in another case isn't added again");

// Adding a member with a role of the company's own.
const project = { id: "p", name: "P", team: [{ name: "Safi Rahimi", role: "Estimator" }] };
assert.deepEqual(T.addProjectMember(project, " Kim  Ng ", " Assistant  PM ").team.at(-1), { name: "Kim  Ng", role: "Assistant PM" });
assert.throws(() => T.addProjectMember(project, "Kim Ng", "  "), /choose or type a role/);
assert.throws(() => T.addProjectMember(project, "safi rahimi", "estimator"), /already on the project/);
assert.equal(T.cleanRole("x".repeat(80)).length, 60);

// Trades per person: exactly the chosen ones; one they owned and didn't choose has no owner after.
const pkg = (id, code, owner = "") => ({ id, name: id[0].toUpperCase() + id.slice(1), division: code.slice(0, 2), code, owner, due: "" });
const state = { packages: [pkg("masonry", "04 22 00", "Safi Rahimi"), pkg("concrete", "03 30 00"), pkg("steel", "05 12 00", "Kim Ng"), pkg("roofing", "07 54 23", "safi rahimi")], scopes: [], invitations: [], outreach: [], notifications: [] };
const next = P.assignTrades(state, "Safi Rahimi", ["concrete", "steel"]);
assert.deepEqual(next.packages.map(p => [p.id, p.owner]), [["masonry", ""], ["concrete", "Safi Rahimi"], ["steel", "Safi Rahimi"], ["roofing", ""]], "Chosen ones moved to them, the rest of theirs let go, others' untouched otherwise");
assert.deepEqual(P.tradesOwnedBy(next, " safi rahimi ").map(p => p.id), ["concrete", "steel"], "In CSI order, whatever the case");
assert.deepEqual(P.tradesOwnedBy(next, ""), []);
assert.throws(() => P.assignTrades(state, " ", ["concrete"]), /Name the person/);
assert.throws(() => P.assignTrades(state, "Safi Rahimi", ["gone"]));

console.log("Project team: the company's own roles, members with them, and the trades each member owns");

// Finish areas from the 3D model into the trades' takeoffs (lib/model-takeoff), and a finished bid form teaching the AI
// memory (lib/bid-form-memory): both roadmap items, on the full-site copy branch.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const T = await import("../lib/model-takeoff.ts");
const F = await import("../lib/bid-form-memory.ts");
const P = await import("../lib/procurement.ts");

// ── Model areas onto the lines naming their tag ──
const areas = [
  { tag: "LVT-1", value: 1200.5, unit: "SF", category: "floor", level: "Level 01", rooms: ["101", "102"] },
  { tag: "LVT-01", value: 800, unit: "SF", category: "floor", level: "Level 02", rooms: ["201"] },
  { tag: "ACP-1", value: 2500, unit: "SF", category: "ceiling", level: "Level 01", rooms: ["101"] },
  { tag: "RB-1", value: 300, unit: "LF", category: "base", level: "Level 01", rooms: [] },
  { tag: "RB-1", value: 40, unit: "SF", category: "wall-finish", level: "Level 01", rooms: [] },
  { tag: "P-1", value: null, unit: "SF", category: "wall-finish", level: "Level 01", rooms: [] },
];
const line = (id, title, extra = {}) => ({ id, title, detail: "", quantity: undefined, ...extra });
const found = T.modelQuantities([
  line("lvt", "Furnish and install LVT-1 luxury vinyl tile in admin spaces."),
  line("acp", "Furnish and install ACP-1 acoustic ceiling panels throughout."),
  line("both", "Furnish and install LVT-1 and ACP-1 at the lobby."),
  line("rb", "Furnish and install RB-1 rubber base."),
  line("paint", "Paint P-1 walls."),
  line("none", "Patch existing gypsum board."),
  line("had", "Furnish and install LVT-1 at the corridor.", { quantity: { value: 10, unit: "SF" } }),
], areas);
assert.deepEqual(found.map(q => [q.scopeId, q.tag, q.value, q.unit, q.zones]), [["lvt", "LVT-1", 2000.5, "SF", 2], ["acp", "ACP-1", 2500, "SF", 1]],
  "One tag, measured in one unit: summed (LVT-01 is LVT-1); two tags, mixed units, no measure, no tag, or a quantity already: left");
assert.match(found[0].basis, /^From the 3D model: LVT-1 on 2 floor zones in 3 rooms \(Level 01, Level 02\), 2,000\.5 SF\./);

let state = { packages: [{ id: "flooring", name: "Flooring", code: "09 65 19", owner: "Sadie", due: "", division: "09" }], scopes: [], invitations: [], outreach: [], notifications: [] };
state = P.addScope(state, { packageId: "flooring", title: "Furnish and install LVT-1 luxury vinyl tile in admin spaces.", source: "A-506" }, "Sadie", "2026-12-11T03:00:00Z");
const id = state.scopes[0].id;
const applied = T.applyModelQuantities(state, [{ ...found[0], scopeId: id }], "Sadie", "2026-12-11T03:00:00Z");
assert.equal(applied.added, 1);
const q = applied.state.scopes[0].quantity;
assert.deepEqual([q.value, q.unit, q.origin, q.checked], [2000.5, "SF", "model", false], "From the model, Not checked");
assert.equal(T.applyModelQuantities(applied.state, [{ ...found[0], scopeId: id, value: 5 }], "Sadie").added, 0, "Never over a quantity already there");

// ── A finished bid form teaches the memory ──
let form = { scopes: [] };
form = P.addScope({ ...state, scopes: [] }, { packageId: "flooring", title: "Furnish and install LVT-1 luxury vinyl tile in admin spaces.", detail: "Include transitions.", source: "09 65 19 · §2.2.A" }, "Sadie", "2026-12-11T03:00:00Z");
form = P.addScope(form, { packageId: "flooring", title: "Furnish and install rubber base RB-1.", source: "A-506" }, "Sadie", "2026-12-11T03:00:00Z");
form = P.addScope(form, { packageId: "flooring", title: "Draft line not approved.", source: "09 65 13 · §1.1" }, "Sadie", "2026-12-11T03:00:00Z");
for (const s of form.scopes.slice(0, 2)) form = P.approveScope(form, s.id, "Sadie", "2026-12-11T03:00:00Z");
const project = { id: "whittier", name: "Whittier ES" };
const entries = F.bidFormEntries(form, form.packages[0], project);
assert.deepEqual(entries.map(e => [e.kind, e.text]), [
  ["assignment", "Flooring carries 09 65 19."],
  ["example", "Furnish and install LVT-1 luxury vinyl tile in admin spaces."],
  ["example", "Furnish and install rubber base RB-1."],
], "Approved lines and the sections they cite; a draft line isn't the playbook");
assert.ok(entries.every(e => e.origin === "import" && e.trades.includes("09 65 19") && e.trades.includes("flooring")), "Tagged by the trade's code and name");
assert.equal(entries[1].detail, "Include transitions.");
assert.deepEqual(entries.map(e => e.events[0]), ["form:whittier:flooring:section:09 65 19", `form:whittier:flooring:line:${form.scopes[0].id}`, `form:whittier:flooring:line:${form.scopes[1].id}`], "Ids from the project, trade and line: sent again, nothing new");
assert.deepEqual(F.memoryBatches(Array.from({ length: 450 }, (_, i) => i)).map(b => b.length), [200, 200, 50]);

console.log("Model takeoff and bid-form memory checked: a line naming one finish tag takes the model's total for it (tags normalised, one unit), Not checked, from the model, never over a quantity; a finished bid form's approved lines and cited sections become memory proposals with stable ids, in batches the memory takes.");

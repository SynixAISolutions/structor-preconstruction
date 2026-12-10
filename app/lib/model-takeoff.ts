// Finish areas from the 3D model into the trades' takeoffs (roadmap: "the square footage of each interior finish, from the
// model, flowing into each trade's detailed takeoff"). The model's interior (Interior finishes) has a quantity for every
// floor and ceiling zone, wall-finish band and base run, tagged with the finish schedule's tag (LVT-1, ACP-1, P-1). A bid-
// form line that names a tag (lib/finish-schedule namedTags: "Furnish and install LVT-1 luxury vinyl tile in admin
// spaces") takes the model's total for that tag as its quantity, Not checked, with where it comes from; a line naming
// several tags, or tags the model measures in different units, is left for a person. Lines with a quantity keep it. Pure.

import { namedTags } from "./finish-schedule";
import { quantityLabel, setScopeQuantity, type Procurement, type ScopeItem } from "./procurement";

/** What the model measures (app/ui/model-quantity-rows ModelQuantityRow): one zone, band or run, with its finish tag. */
export type ModelArea = { tag: string; value: number | null; unit: string; category: string; level: string; rooms: string[] };
export type ModelQuantity = { scopeId: string; tag: string; value: number; unit: string; basis: string; zones: number };

const CATEGORY: Record<string, string> = { floor: "floor zone", ceiling: "ceiling zone", "wall-finish": "wall-finish band", base: "base run" };

/** The model's quantity for each of these lines that names exactly one finish tag the model measures, in one unit. */
export function modelQuantities(lines: readonly Pick<ScopeItem, "id" | "title" | "detail" | "quantity">[], areas: readonly ModelArea[]): ModelQuantity[] {
  const byTag = new Map<string, ModelArea[]>();
  for (const area of areas) {
    if (!(area.value && area.value > 0)) continue;
    for (const tag of namedTags(area.tag)) byTag.set(tag, [...(byTag.get(tag) ?? []), area]);
  }
  const out: ModelQuantity[] = [];
  for (const line of lines) {
    if (line.quantity) continue;
    const tags = [...namedTags(`${line.title} ${line.detail}`)].filter(t => byTag.has(t));
    if (tags.length !== 1) continue;
    const found = byTag.get(tags[0])!, units = [...new Set(found.map(a => a.unit))];
    if (units.length !== 1) continue;
    const value = Math.round(found.reduce((sum, a) => sum + a.value!, 0) * 100) / 100;
    const kinds = [...new Set(found.map(a => CATEGORY[a.category] ?? a.category))];
    const levels = [...new Set(found.map(a => a.level))].filter(Boolean), rooms = new Set(found.flatMap(a => a.rooms));
    out.push({ scopeId: line.id, tag: tags[0], value, unit: units[0], zones: found.length,
      basis: `From the 3D model: ${tags[0]} on ${found.length} ${kinds.join(" and ")}${found.length === 1 ? "" : "s"}${rooms.size ? ` in ${rooms.size} room${rooms.size === 1 ? "" : "s"}` : ""}${levels.length ? ` (${levels.join(", ")})` : ""}, ${quantityLabel({ value, unit: units[0] })}. Check the model's zones against the finish plan.` });
  }
  return out;
}

/** The model's quantities on their lines, Not checked; a line that has a quantity keeps it. */
export function applyModelQuantities(state: Procurement, found: readonly ModelQuantity[], by: string, at = new Date().toISOString()): { state: Procurement; added: number } {
  let next = state, added = 0;
  for (const q of found) {
    const item = next.scopes.find(s => s.id === q.scopeId);
    if (!item || item.quantity) continue;
    next = setScopeQuantity(next, q.scopeId, { value: q.value, unit: q.unit, basis: q.basis, origin: "model", ref: null, checked: false }, by, at);
    added++;
  }
  return { state: next, added };
}

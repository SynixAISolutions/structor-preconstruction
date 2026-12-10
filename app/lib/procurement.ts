// Procurement: trade packages, their scope / bid-form items, invitations, outreach and
// notifications for ONE project. Stored as a single project-scoped draft ("procurement").
//
// Marcel's workflow (17 + 20 Sep reviews):
// - AI drafts scope items per trade; an estimator approves each one before anyone outside
//   the company sees it. Scope and bid form are the same checklist.
// - An item in the wrong trade is MOVED to another trade, and that trade's owner is tagged.
//   An item every subcontractor must carry (e.g. temporary dust protection) is APPLIED TO
//   ALL TRADES instead of being duplicated.
// - "Publish to subcontractors" releases a package's bid form and notifies its invited bidders.
// - Outreach keeps a log per invited company: calls, notes, messages.
//
// Every action is a pure function (state in, new state out). Rule violations throw
// ProcurementRuleError with a message fit to show the user. Notifications are RECORDED
// here; nothing is emailed yet.

import type { GeneralScope } from "./general-scope";

export type ScopeOrigin = "ai" | "drawing" | "specification" | "estimator";
export type ScopeStatus = "draft" | "approved";

export type ScopeEvent =
  | { kind: "created" | "approved" | "reopened" | "edited" | "quantity-checked"; at: string; by: string }
  /** `quantity` as it reads ("1,240 LF"); empty when it was removed. */
  | { kind: "quantity"; at: string; by: string; quantity: string }
  /** `price` as it reads ("$3.10 / SF"); empty when it was removed. */
  | { kind: "unit-price"; at: string; by: string; price: string }
  | { kind: "moved"; at: string; by: string; from: string; to: string }
  | { kind: "copied"; at: string; by: string; from: string; to: string }
  | { kind: "applied-to-all"; at: string; by: string }
  /** The AI found the same work on another sheet or in another wording; this line carries it too. */
  | { kind: "merged"; at: string; by: string; from: string };

/**
 * How much work a scope item covers (Marcel's issues log, item 19, 18 Nov: "make sure we have quantity take offs next
 * to every item in the detailed scopes especially for subcontractor view"): the contractor's own figure, shown to
 * bidders beside the line for reference, like the QTY and UOM columns of his bid forms. Optional: a line such as
 * "Acknowledge the bid documents" has none.
 */
export type ScopeQuantity = {
  value: number;
  /** "SF", "LF", "EA", "CY"… */
  unit: string;
  /** Where the number comes from, in words: the takeoff line, or the sheet and what was measured or counted. */
  basis: string;
  /** "model": a finish area from the 3D model (lib/model-takeoff). */
  origin: "estimator" | "takeoff" | "ai" | "model";
  /** The Quantity takeoffs line (origin "takeoff") or AI finding (origin "ai") it was taken from. */
  ref: string | null;
  /** An estimator has checked it. One from a takeoff line nobody has reviewed, or proposed by AI, starts unchecked and holds publishing. */
  checked: boolean;
  /** For a quantity read from a drawing: the sheet and the printed words it rests on, to open and check. */
  citation?: QuantityCitation | null;
};
export type QuantityCitation = { document: string; page: number; sheet: string | null; quote: string; fromImage: boolean };

/**
 * The contractor's own unit price for a line (Marcel's issues log, item 16, 18 Nov: "divides them up by trade where could
 * add unit prices and get a rough idea for plugs in leveling"): the trade's takeoff is the bid form's lines, each with
 * its quantity and this price. It stays with the team: bidders never see it (a published form carries only the
 * quantity), as his ROM sheets say, "Do not include MCN budget rates".
 */
export type ScopeUnitPrice = {
  /** Dollars per `unit`. */
  rate: number;
  /** The quantity's unit when it was priced: a price per SF says nothing once the quantity is in LF. */
  unit: string;
  /** Where the price comes from, in words. */
  basis: string;
  /** Typed by an estimator, a benchmark from the unit cost database, or the rate of a Quantity takeoffs line. */
  origin: "estimator" | "benchmark" | "estimate";
  by: string; at: string;
};

export type ScopeItem = {
  id: string;
  /** The trade package that owns the item (for an all-trades item: where it came from). */
  packageId: string;
  title: string;
  detail: string;
  /** Drawing or specification reference, e.g. "AD-101 · Note 04" or "02 41 19 · §3.2". */
  source: string;
  origin: ScopeOrigin;
  status: ScopeStatus;
  /** Carried in every package's bid form. */
  allTrades: boolean;
  /** The contractor's quantity for the line; absent or null when it has none. */
  quantity?: ScopeQuantity | null;
  /** The contractor's unit price for the line, never shown to bidders; absent or null when it has none. */
  unitPrice?: ScopeUnitPrice | null;
  history: ScopeEvent[];
};

/** The bid form exactly as bidders received it. */
export type PublishedForm = { version: number; at: string; by: string; items: PublishedItem[] };
/** A bid-form line as bidders received it; `quantity` only when the line had one. */
export type PublishedItem = { id: string; title: string; detail: string; source: string; quantity?: { value: number; unit: string } };

export type TradePackage = {
  id: string;
  /** Trade name. Division 09 splits into several trades (drywall, flooring, …). */
  name: string;
  /** CSI division, "09". */
  division: string;
  /** Main specification section, "09 29 00". */
  code: string;
  /** Estimator responsible for the trade; tagged when items move in. */
  owner: string;
  due: string;
  published?: PublishedForm;
  /** Specification sections this package carries, as the AI set them (lib/bid-package-ai); others follow the CSI rules. */
  sections?: string[];
  /** Drawing sheets that show this package's work, most telling first, as the AI set them. */
  sheets?: string[];
  /** The trade's general scope: a few lines lumping its detailed items, in the contractor's bid-form style (lib/general-scope). */
  general?: GeneralScope;
};

export type InvitationStatus = "invited" | "bidding" | "declined" | "submitted";
export type Invitation = { id: string; packageId: string; bidderId: string; status: InvitationStatus; invitedAt: string; by: string };

/** "email": an email Structor sent or the estimator wrote from Structor (lib/bid-emails). */
export type OutreachKind = "call" | "note" | "message" | "email";
export type OutreachEntry = { id: string; packageId: string; bidderId: string; kind: OutreachKind; text: string; at: string; by: string };

export type NotificationKind = "scope-moved" | "scope-applied-to-all" | "bid-form-published" | "invited" | "bid-received" | "bid-message" | "bid-declined";
/** `recipient` is a team member's name (recipientType "team") or a directory bidder id ("bidder"). */
export type ProcurementNotification = { id: string; kind: NotificationKind; recipientType: "team" | "bidder"; recipient: string; packageId: string; text: string; at: string; read: boolean };

export type Procurement = {
  packages: TradePackage[];
  scopes: ScopeItem[];
  invitations: Invitation[];
  outreach: OutreachEntry[];
  notifications: ProcurementNotification[];
};

/** What the UI shows for a package. Derived, never stored. */
export type PackageStatus = "draft" | "ready" | "published" | "revised";

/** Minimal view of a directory company, so this module does not depend on the directory's full shape. */
export type DirectoryCompany = { id: string; company: string; name: string; trade: string };

export class ProcurementRuleError extends Error {
  constructor(message: string) { super(message); this.name = "ProcurementRuleError"; }
}

const now = () => new Date().toISOString();
const newId = () => crypto.randomUUID();
const fail = (message: string): never => { throw new ProcurementRuleError(message); };

function findPackage(state: Procurement, id: string): TradePackage {
  return state.packages.find(p => p.id === id) ?? fail("That trade package no longer exists.");
}
function findScope(state: Procurement, id: string): ScopeItem {
  return state.scopes.find(s => s.id === id) ?? fail("That scope item no longer exists.");
}
const replaceScope = (state: Procurement, item: ScopeItem): Procurement => ({ ...state, scopes: state.scopes.map(s => s.id === item.id ? item : s) });
const notify = (n: Omit<ProcurementNotification, "id" | "read">): ProcurementNotification => ({ ...n, id: newId(), read: false });

// ── Reading ─────────────────────────────────────────────────────────────────

/** A package's bid form: its own items plus every all-trades item, all-trades first. */
export function bidForm(state: Procurement, packageId: string): ScopeItem[] {
  return [
    ...state.scopes.filter(s => s.allTrades),
    ...state.scopes.filter(s => !s.allTrades && s.packageId === packageId),
  ];
}

const formContent = (items: ScopeItem[]): PublishedItem[] => items.map(({ id, title, detail, source, quantity }) =>
  ({ id, title, detail, source, ...(quantity ? { quantity: { value: quantity.value, unit: quantity.unit } } : {}) }));

/** Why a package cannot be published right now; empty when it can. */
export function publishBlockers(state: Procurement, packageId: string): string[] {
  const pkg = findPackage(state, packageId);
  const form = bidForm(state, packageId);
  const reasons: string[] = [];
  if (!form.length) reasons.push(`${pkg.name} has no scope items yet.`);
  const drafts = form.filter(s => s.status !== "approved").length;
  if (drafts) reasons.push(`${drafts} scope item${drafts === 1 ? " is" : "s are"} not approved by an estimator.`);
  const unchecked = form.filter(s => s.quantity && !s.quantity.checked).length;
  if (unchecked) reasons.push(`${unchecked} quantit${unchecked === 1 ? "y needs" : "ies need"} an estimator's check.`);
  if (pkg.published && !isRevised(state, pkg)) reasons.push("This version is already published.");
  return reasons;
}

function isRevised(state: Procurement, pkg: TradePackage): boolean {
  return !!pkg.published && JSON.stringify(formContent(bidForm(state, pkg.id))) !== JSON.stringify(pkg.published.items);
}

export function packageStatus(state: Procurement, packageId: string): PackageStatus {
  const pkg = findPackage(state, packageId);
  if (pkg.published) return isRevised(state, pkg) ? "revised" : "published";
  const form = bidForm(state, packageId);
  return form.length && form.every(s => s.status === "approved") ? "ready" : "draft";
}

/**
 * Companies that can still be invited to a package. With no query, only companies whose
 * trade matches the package; with a query, any company whose name or contact matches.
 */
export function inviteCandidates(state: Procurement, directory: DirectoryCompany[], packageId: string, query = ""): DirectoryCompany[] {
  const pkg = findPackage(state, packageId);
  const invited = new Set(state.invitations.filter(i => i.packageId === packageId).map(i => i.bidderId));
  const q = query.trim().toLowerCase();
  return directory.filter(c => !invited.has(c.id) && (q
    ? `${c.company} ${c.name} ${c.trade}`.toLowerCase().includes(q)
    : c.trade.trim().toLowerCase() === pkg.name.trim().toLowerCase()));
}

export const outreachLog = (state: Procurement, packageId: string, bidderId: string): OutreachEntry[] =>
  state.outreach.filter(e => e.packageId === packageId && e.bidderId === bidderId).sort((a, b) => b.at.localeCompare(a.at));

export const unreadFor = (state: Procurement, person: string): ProcurementNotification[] =>
  state.notifications.filter(n => n.recipientType === "team" && n.recipient === person && !n.read);

// ── Trade packages ──────────────────────────────────────────────────────────
// A new project starts with no packages (15 Oct: "I created a new project and put in the drawings,
// will it write the scopes for me?"). They come from the project manual's divisions, or by hand.

/**
 * The usual subcontract trades: Jelleff's 24 bid packages (MCN's way of buying out, 22 Oct) plus the common
 * other divisions. Which sections and sheets each covers is lib/project-scopes.
 */
export const STANDARD_TRADES: { id: string; name: string; code: string }[] = [
  { id: "demolition", name: "Demolition", code: "02 41 19" },
  { id: "abatement", name: "Hazardous materials abatement", code: "02 82 00" },
  { id: "concrete", name: "Concrete", code: "03 30 00" },
  { id: "masonry", name: "Masonry", code: "04 22 00" },
  // Marcel, 18 Nov: his bid form is "structural steel and miscellaneous metals", one package.
  { id: "steel", name: "Structural steel & miscellaneous metals", code: "05 12 00" },
  { id: "carpentry", name: "Carpentry", code: "06 10 00" },
  { id: "waterproofing", name: "Waterproofing, air barrier & joint sealants", code: "07 10 00" },
  { id: "metal-panels", name: "Metal panels", code: "07 42 00" },
  { id: "thermal", name: "Roofing", code: "07 54 23" },
  { id: "openings", name: "Doors, frames & hardware", code: "08 11 13" },
  { id: "special-doors", name: "Special doors", code: "08 33 13" },
  { id: "glazing", name: "Aluminum & glazing", code: "08 40 00" },
  { id: "drywall", name: "Drywall", code: "09 29 00" },
  { id: "tile", name: "Tile", code: "09 30 13" },
  { id: "flooring", name: "Flooring", code: "09 65 19" },
  { id: "painting", name: "Painting & wall coverings", code: "09 91 23" },
  { id: "specialties", name: "Specialties", code: "10 00 00" },
  { id: "signage", name: "Signage", code: "10 14 00" },
  { id: "equipment", name: "Equipment", code: "11 00 00" },
  { id: "furnishings", name: "Furnishings", code: "12 00 00" },
  { id: "special-construction", name: "Special construction", code: "13 00 00" },
  { id: "conveying", name: "Elevators", code: "14 20 00" },
  { id: "fire-protection", name: "Fire protection", code: "21 13 13" },
  { id: "plumbing", name: "Plumbing", code: "22 00 00" },
  { id: "mechanical", name: "Mechanical", code: "23 00 00" },
  { id: "electrical", name: "Electrical", code: "26 00 00" },
  { id: "low-voltage", name: "Low voltage", code: "27 00 00" },
  { id: "security", name: "Electronic safety & security", code: "28 00 00" },
  { id: "earthwork", name: "Earthwork", code: "31 00 00" },
  { id: "asphalt", name: "Asphalt paving", code: "32 12 16" },
  { id: "site-concrete", name: "Site concrete", code: "32 13 13" },
  { id: "fencing", name: "Site fencing", code: "32 31 00" },
  { id: "pavers", name: "Unit pavers", code: "32 14 00" },
  { id: "landscaping", name: "Landscaping & turf", code: "32 90 00" },
  { id: "site-improvements", name: "Exterior improvements", code: "32 00 00" },
  // Marcel, 18 Nov: site utilities are bought as "wet utilities and dry utilities", not one package.
  { id: "utilities", name: "Wet utilities", code: "33 10 00" },
  { id: "dry-utilities", name: "Dry utilities", code: "33 70 00" },
  { id: "geothermal", name: "Geothermal wells", code: "33 20 00" },
];

/** Adds a trade package. `id` is kept for a standard trade; otherwise one is made from the name. */
export function addPackage(state: Procurement, input: { name: string; code: string; owner?: string; due?: string; id?: string }): Procurement {
  const name = input.name.trim() || fail("Name the trade.");
  const code = input.code.trim();
  if (!/^\d{2} \d{2} \d{2}(?:\.\d{2})?$/.test(code)) fail("Give the trade's main specification section, e.g. 09 29 00.");
  if (state.packages.some(p => p.name.toLowerCase() === name.toLowerCase())) fail(`${name} is already a trade package.`);
  const due = input.due?.trim() ?? "";
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) fail("Use a date for the bid due date.");
  const base = input.id?.trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "trade";
  let id = base;
  for (let n = 2; state.packages.some(p => p.id === id); n++) id = `${base}-${n}`;
  return { ...state, packages: [...state.packages, { id, name, division: code.slice(0, 2), code, owner: input.owner?.trim() ?? "", due }] };
}

/** Renames a trade or changes its main section, owner or due date. A published bid form keeps the name it was published under until republished. */
/**
 * The trades one person owns (Marcel, 7 Dec: "I should be able to assign those ... a circle here where you can assign"):
 * they own exactly `packageIds`; a trade they owned and isn't chosen is left without an owner.
 */
export function assignTrades(state: Procurement, owner: string, packageIds: string[]): Procurement {
  const name = owner.trim() || fail("Name the person who owns the trades.");
  const chosen = new Set(packageIds);
  for (const id of chosen) findPackage(state, id);
  return { ...state, packages: state.packages.map(p => chosen.has(p.id) ? { ...p, owner: name } : p.owner.trim().toLowerCase() === name.toLowerCase() ? { ...p, owner: "" } : p) };
}
/** The trades a person owns, in CSI order. */
export const tradesOwnedBy = (state: Pick<Procurement, "packages">, owner: string) =>
  state.packages.filter(p => owner.trim() && p.owner.trim().toLowerCase() === owner.trim().toLowerCase()).sort((a, b) => a.code.localeCompare(b.code));

export function editPackage(state: Procurement, id: string, changes: { name?: string; code?: string; owner?: string; due?: string }): Procurement {
  const pkg = findPackage(state, id);
  const name = changes.name === undefined ? pkg.name : changes.name.trim() || fail("Name the trade.");
  const code = changes.code === undefined ? pkg.code : changes.code.trim();
  if (!/^\d{2} \d{2} \d{2}(?:\.\d{2})?$/.test(code)) fail("Give the trade's main specification section, e.g. 09 29 00.");
  if (state.packages.some(p => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) fail(`${name} is already a trade package.`);
  const due = changes.due === undefined ? pkg.due : changes.due.trim();
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) fail("Use a date for the bid due date.");
  const next = { ...pkg, name, code, division: code.slice(0, 2), owner: changes.owner === undefined ? pkg.owner : changes.owner.trim(), due };
  return { ...state, packages: state.packages.map(p => p.id === id ? next : p) };
}

/** Removes a trade with nothing in it yet. To combine trades, move the scope items first (moveScope). */
export function removePackage(state: Procurement, id: string): Procurement {
  const pkg = findPackage(state, id);
  if (pkg.published) fail(`${pkg.name}'s bid form has been published; it can't be removed.`);
  if (state.scopes.some(s => s.packageId === id)) fail(`Move ${pkg.name}'s scope items to another trade first.`);
  if (state.invitations.some(i => i.packageId === id)) fail(`${pkg.name} has invited bidders; it can't be removed.`);
  return { ...state, packages: state.packages.filter(p => p.id !== id) };
}

/**
 * Combines one trade into another: the AI's bid packages are a starting point, and an estimator buys some trades
 * together. Its scope items move to the other package as drafts for its estimator (tagged once), its specification
 * sections and drawing sheets join that package, so readings and drawing references find them there, and the trade
 * is removed. Items in every trade's bid form stay in every trade's bid form. Refused for a published trade or one
 * with invited bidders, as removing it is.
 */
export function combinePackages(state: Procurement, fromId: string, toId: string, by: string, at = now()): Procurement {
  const from = findPackage(state, fromId), to = findPackage(state, toId);
  if (from.id === to.id) fail("Choose another trade to combine it with.");
  if (from.published) fail(`${from.name}'s bid form has been published; it can't be combined.`);
  if (state.invitations.some(i => i.packageId === from.id)) fail(`${from.name} has invited bidders; it can't be combined.`);
  let moved = 0;
  const scopes = state.scopes.map((s): ScopeItem => {
    if (s.packageId !== from.id) return s;
    if (s.allTrades) return { ...s, packageId: to.id };
    moved++;
    return { ...s, packageId: to.id, status: "draft", history: [...s.history, { kind: "moved", at, by, from: from.id, to: to.id }] };
  });
  const join = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])];
  // Sheets join only a package with its own list; one without picks its sheets by the CSI rules, which still apply.
  const merged: TradePackage = { ...to, sections: from.sections || to.sections ? join(to.sections, from.sections) : undefined, sheets: to.sheets ? join(to.sheets, from.sheets) : undefined };
  const packages = state.packages.filter(p => p.id !== from.id).map(p => p.id === to.id ? merged : p);
  if (!moved || !to.owner || to.owner === by) return { ...state, packages, scopes };
  return { ...state, packages, scopes, notifications: [...state.notifications, notify({
    kind: "scope-moved", recipientType: "team", recipient: to.owner, packageId: to.id, at,
    text: `${by} combined ${from.name} into ${to.name}: ${moved} scope item${moved === 1 ? "" : "s"} moved. They need your review.`,
  })] };
}

// ── Scope review ────────────────────────────────────────────────────────────

export function addScope(state: Procurement, input: { packageId: string; title: string; detail?: string; source?: string; origin?: ScopeOrigin }, by: string, at = now()): Procurement {
  findPackage(state, input.packageId);
  const title = input.title.trim() || fail("Describe the scope item.");
  const item: ScopeItem = {
    id: newId(), packageId: input.packageId, title, detail: input.detail?.trim() ?? "", source: input.source?.trim() ?? "",
    origin: input.origin ?? "estimator", status: "draft", allTrades: false, history: [{ kind: "created", at, by }],
  };
  return { ...state, scopes: [...state.scopes, item] };
}

/** Changing the wording, detail or source sends an approved item back to draft for re-review. */
export function editScope(state: Procurement, id: string, changes: Partial<Pick<ScopeItem, "title" | "detail" | "source">>, by: string, at = now()): Procurement {
  const item = findScope(state, id);
  const next = { ...item, ...Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, String(v ?? "").trim()])) } as ScopeItem;
  if (!next.title) fail("A scope item needs a description.");
  if (next.title === item.title && next.detail === item.detail && next.source === item.source) return state;
  return replaceScope(state, { ...next, status: "draft", history: [...item.history, { kind: "edited", at, by }] });
}

/**
 * The AI found this line's work again: its sheet goes in the line's detail ("Also on AD0101, AD0200."), and its wording
 * when it says more than the line does, and the line stays as it was. Only a line the AI wrote and no one has touched
 * since is changed.
 */
export function addRepeat(state: Procurement, id: string, repeat: { title: string; source: string }, saysMore: boolean, by: string, at = now()): Procurement {
  const item = findScope(state, id);
  if (item.origin !== "ai" || item.status !== "draft" || item.history.some(h => h.kind !== "created" && h.kind !== "merged")) return state;
  const source = repeat.source.trim(), where = source && !item.source.includes(source) ? ` on ${source}` : "", wording = `Also${where}: ${repeat.title.trim()}`;
  // "Also on A, B." is one sentence, however many sheets: the next sheet joins it.
  const listed = /(?:^| )Also on ([^.:]+)\.$/.exec(item.detail);
  if (!saysMore && where && listed) {
    if (listed[1].split(", ").includes(source)) return replaceScope(state, { ...item, history: [...item.history, { kind: "merged", at, by, from: source }] });
    return replaceScope(state, { ...item, detail: item.detail.slice(0, listed.index) + item.detail.slice(listed.index).replace(listed[1], `${listed[1]}, ${source}`), history: [...item.history, { kind: "merged", at, by, from: source }] });
  }
  const also = !saysMore ? (where ? `Also${where}.` : "") : item.detail.includes(repeat.title.trim()) ? "" : wording;
  if (!also || item.detail.length + also.length > REPEAT_DETAIL) return replaceScope(state, { ...item, history: [...item.history, { kind: "merged", at, by, from: source }] });
  return replaceScope(state, { ...item, detail: [item.detail, also].filter(Boolean).join(" "), history: [...item.history, { kind: "merged", at, by, from: source }] });
}
const REPEAT_DETAIL = 2000;

export function approveScope(state: Procurement, id: string, by: string, at = now()): Procurement {
  const item = findScope(state, id);
  if (item.status === "approved") return state;
  return replaceScope(state, { ...item, status: "approved", history: [...item.history, { kind: "approved", at, by }] });
}

export function reopenScope(state: Procurement, id: string, by: string, at = now()): Procurement {
  const item = findScope(state, id);
  if (item.status === "draft") return state;
  return replaceScope(state, { ...item, status: "draft", history: [...item.history, { kind: "reopened", at, by }] });
}

/**
 * Moves an item to another trade — or, for an all-trades item, back to a single trade.
 * It returns to draft so the receiving estimator reviews it, and that estimator is tagged
 * unless they made the move themselves.
 */
export function moveScope(state: Procurement, id: string, toPackageId: string, by: string, at = now()): Procurement {
  const item = findScope(state, id);
  const from = findPackage(state, item.packageId);
  const to = findPackage(state, toPackageId);
  if (to.id === from.id && !item.allTrades) fail(`This item is already in ${to.name}.`);
  const moved: ScopeItem = { ...item, packageId: to.id, allTrades: false, status: "draft", history: [...item.history, { kind: "moved", at, by, from: from.id, to: to.id }] };
  const next = replaceScope(state, moved);
  if (to.owner === by) return next;
  return { ...next, notifications: [...next.notifications, notify({
    kind: "scope-moved", recipientType: "team", recipient: to.owner, packageId: to.id, at,
    text: `${by} moved "${item.title}" from ${from.name} to ${to.name}. It needs your review.`,
  })] };
}

/**
 * Copies an item into another trade's bid form (Danial, 26 Oct: move or copy). The copy is a draft there,
 * remembers where it came from, and the receiving estimator is tagged; the original stays as it was.
 */
export function copyScope(state: Procurement, id: string, toPackageId: string, by: string, at = now()): Procurement {
  const item = findScope(state, id);
  const from = findPackage(state, item.packageId);
  const to = findPackage(state, toPackageId);
  if (to.id === from.id && !item.allTrades) fail(`This item is already in ${to.name}.`);
  const words = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (state.scopes.some(s => s.packageId === to.id && !s.allTrades && words(s.title) === words(item.title))) fail(`${to.name} already has this item.`);
  const copy: ScopeItem = { ...item, id: newId(), packageId: to.id, allTrades: false, status: "draft", history: [{ kind: "copied", at, by, from: from.id, to: to.id }] };
  const next = { ...state, scopes: [...state.scopes, copy] };
  if (!to.owner || to.owner === by) return next;
  return { ...next, notifications: [...next.notifications, notify({
    kind: "scope-moved", recipientType: "team", recipient: to.owner, packageId: to.id, at,
    text: `${by} copied "${item.title}" from ${from.name} to ${to.name}. It needs your review.`,
  })] };
}

/** Puts an item in every trade's bid form. Every other package owner is tagged once. */
export function applyScopeToAllTrades(state: Procurement, id: string, by: string, at = now()): Procurement {
  const item = findScope(state, id);
  if (item.allTrades) return state;
  const next = replaceScope(state, { ...item, allTrades: true, status: "draft", history: [...item.history, { kind: "applied-to-all", at, by }] });
  const owners = [...new Set(state.packages.map(p => p.owner))].filter(owner => owner && owner !== by);
  return { ...next, notifications: [...next.notifications, ...owners.map(owner => notify({
    kind: "scope-applied-to-all", recipientType: "team", recipient: owner, packageId: item.packageId, at,
    text: `${by} added "${item.title}" to every trade's bid form. It needs review before publishing.`,
  }))] };
}

// ── Quantities ──────────────────────────────────────────────────────────────

export const QUANTITY_UNITS = ["SF", "SY", "LF", "EA", "CY", "TON", "LB", "GAL", "LS"] as const;
/** "1,240 LF", "46.5 TON". */
export const quantityLabel = (q: { value: number; unit: string }): string => `${q.value.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${q.unit}`;

export type QuantityInput = { value: number; unit: string; basis: string; origin?: ScopeQuantity["origin"]; ref?: string | null; checked?: boolean; citation?: QuantityCitation | null };

function cleanQuantity(input: QuantityInput): ScopeQuantity {
  const value = Number(input.value);
  if (!Number.isFinite(value) || value <= 0 || value >= 1e9) fail("Enter a quantity greater than 0.");
  const unit = String(input.unit ?? "").trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9./ ]{0,7}$/.test(unit)) fail("Enter the unit, e.g. SF, LF or EA.");
  if (unit === "EA" && !Number.isInteger(value)) fail("A count in EA is a whole number.");
  const basis = String(input.basis ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
  if (!basis) fail("Say where the quantity comes from: the sheet and what was measured or counted, or the takeoff line.");
  const origin = input.origin ?? "estimator";
  const c = input.citation;
  const citation = c && typeof c.document === "string" && c.document.trim() && Number.isInteger(c.page) && c.page > 0 && typeof c.quote === "string"
    ? { document: c.document.trim(), page: c.page, sheet: c.sheet?.trim() || null, quote: c.quote.trim().slice(0, 300), fromImage: !!c.fromImage } : null;
  return { value: Math.round(value * 100) / 100, unit, basis, origin, ref: input.ref ?? null, checked: input.checked ?? origin === "estimator", ...(citation ? { citation } : {}) };
}

/**
 * Sets an item's quantity, or clears it with null. The item keeps its approval, since its wording is unchanged, but a
 * published bid form shows Revised until the new quantity is published. An estimator's own figure counts as checked.
 */
export function setScopeQuantity(state: Procurement, id: string, input: QuantityInput | null, by: string, at = now()): Procurement {
  const item = findScope(state, id);
  const quantity = input ? cleanQuantity(input) : null;
  if (JSON.stringify(quantity) === JSON.stringify(item.quantity ?? null)) return state;
  return replaceScope(state, { ...item, quantity, history: [...item.history, { kind: "quantity", at, by, quantity: quantity ? quantityLabel(quantity) : "" }] });
}

export type UnitPriceInput = { rate: number; basis?: string; origin?: ScopeUnitPrice["origin"] };
/** "$3.10 / SF", "$1,250 / EA". */
export const unitPriceLabel = (p: { rate: number; unit: string }): string => `$${p.rate.toLocaleString("en-US", { minimumFractionDigits: p.rate % 1 ? 2 : 0, maximumFractionDigits: 2 })} / ${p.unit}`;
const PRICE_BASIS: Record<ScopeUnitPrice["origin"], string> = { estimator: "Entered by an estimator", benchmark: "Unit cost database", estimate: "Quantity takeoffs line" };

/**
 * Sets the contractor's unit price for a line, per the unit of its quantity, or clears it with null. A line needs its
 * quantity first: the price is per that quantity's unit. Bidders never see it, so a published form isn't Revised by it.
 */
export function setScopeUnitPrice(state: Procurement, id: string, input: UnitPriceInput | null, by: string, at = now()): Procurement {
  const item = findScope(state, id);
  if (!input) return item.unitPrice ? replaceScope(state, { ...item, unitPrice: null, history: [...item.history, { kind: "unit-price", at, by, price: "" }] }) : state;
  if (!item.quantity) fail("Add the line's quantity first: the unit price is per its unit.");
  const rate = Number(input.rate);
  if (!Number.isFinite(rate) || rate <= 0 || rate >= 1e8) fail("Enter a unit price greater than $0.");
  const origin = input.origin ?? "estimator";
  const unitPrice: ScopeUnitPrice = { rate: Math.round(rate * 100) / 100, unit: item.quantity!.unit, basis: String(input.basis ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || PRICE_BASIS[origin], origin, by, at };
  const was = item.unitPrice;
  if (was && was.rate === unitPrice.rate && was.unit === unitPrice.unit && was.basis === unitPrice.basis) return state;
  return replaceScope(state, { ...item, unitPrice, history: [...item.history, { kind: "unit-price", at, by, price: unitPriceLabel(unitPrice) }] });
}

/** An estimator confirms a quantity they didn't enter themselves. */
export function checkScopeQuantity(state: Procurement, id: string, by: string, at = now()): Procurement {
  const item = findScope(state, id);
  if (!item.quantity) fail("This item has no quantity to check.");
  if (item.quantity!.checked) return state;
  return replaceScope(state, { ...item, quantity: { ...item.quantity!, checked: true }, history: [...item.history, { kind: "quantity-checked", at, by }] });
}

// ── Publishing and outreach ─────────────────────────────────────────────────

/** Releases the package's current bid form to its invited bidders and notifies each of them. */
export function publishPackage(state: Procurement, packageId: string, by: string, at = now()): Procurement {
  const blockers = publishBlockers(state, packageId);
  if (blockers.length) fail(blockers.join(" "));
  const pkg = findPackage(state, packageId);
  const version = (pkg.published?.version ?? 0) + 1;
  const published: PublishedForm = { version, at, by, items: formContent(bidForm(state, packageId)) };
  const invitees = state.invitations.filter(i => i.packageId === packageId && i.status !== "declined");
  return {
    ...state,
    packages: state.packages.map(p => p.id === packageId ? { ...p, published } : p),
    notifications: [...state.notifications, ...invitees.map(i => notify({
      kind: "bid-form-published", recipientType: "bidder", recipient: i.bidderId, packageId, at,
      text: version === 1 ? `The ${pkg.name} bid form is ready for your price.` : `The ${pkg.name} bid form was revised (version ${version}). Please review the changes.`,
    }))],
  };
}

/** Invites a directory company. If the bid form is already out, they are told straight away. */
export function inviteBidder(state: Procurement, packageId: string, bidderId: string, by: string, at = now()): Procurement {
  const pkg = findPackage(state, packageId);
  if (state.invitations.some(i => i.packageId === packageId && i.bidderId === bidderId)) fail("This company is already invited to this package.");
  const invitation: Invitation = { id: newId(), packageId, bidderId, status: "invited", invitedAt: at, by };
  const next = { ...state, invitations: [...state.invitations, invitation] };
  if (!pkg.published) return next;
  return { ...next, notifications: [...next.notifications, notify({
    kind: "invited", recipientType: "bidder", recipient: bidderId, packageId, at,
    text: `You are invited to bid ${pkg.name}. The bid form is ready for your price.`,
  })] };
}

/**
 * Invited, bidding or declined, as the estimator hears it. "Submitted" is not set by hand: it comes
 * from a bid submitted in the portal (markInvitationSubmitted), so proposal counts are real.
 */
export function setInvitationStatus(state: Procurement, invitationId: string, status: InvitationStatus): Procurement {
  const invitation = state.invitations.find(i => i.id === invitationId) ?? fail("That invitation no longer exists.");
  if (status === "submitted") fail("A bid is marked submitted when the company submits it in the portal.");
  if (invitation.status === "submitted") fail("This company has submitted a bid; its status can't be changed by hand.");
  return { ...state, invitations: state.invitations.map(i => i.id === invitationId ? { ...i, status } : i) };
}

/** Records that the invited company submitted a bid in the portal (called with submitBid). */
export function markInvitationSubmitted(state: Procurement, invitationId: string): Procurement {
  const invitation = state.invitations.find(i => i.id === invitationId) ?? fail("That invitation no longer exists.");
  if (invitation.status === "declined") fail("A declined company cannot submit a bid.");
  return { ...state, invitations: state.invitations.map(i => i.id === invitationId ? { ...i, status: "submitted" } : i) };
}

/** Adds a call, note or message to an invited company's outreach log. */
export function logOutreach(state: Procurement, input: { packageId: string; bidderId: string; kind: OutreachKind; text: string }, by: string, at = now()): Procurement {
  if (!state.invitations.some(i => i.packageId === input.packageId && i.bidderId === input.bidderId)) fail("Invite this company to the package before logging outreach.");
  const text = input.text.trim() || fail("Write what happened.");
  return { ...state, outreach: [...state.outreach, { id: newId(), ...input, text, at, by }] };
}

export function markNotificationsRead(state: Procurement, ids: string[]): Procurement {
  const read = new Set(ids);
  return { ...state, notifications: state.notifications.map(n => read.has(n.id) ? { ...n, read: true } : n) };
}

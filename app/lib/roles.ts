// Accounts and roles (Marcel's Features list, item 34, priority 1: "a sign-in for each person with roles for project
// managers, estimators and division leaders, in place of the shared team password"). Each person signs in with their
// email and password and acts under their own name; their role says what they may change. The team password still opens
// everything, as a division leader would, until a division leader turns it off. Pure: the sign-in, the server's checks
// on every save and the screens share it.

export type Role = "leader" | "manager" | "estimator" | "viewer";
/** Who a request or a screen acts for: a person's role, or "team" for the shared team password (everything). */
export type Acting = Role | "team";

export const ROLES: readonly { id: Role; name: string; can: string }[] = [
  { id: "leader", name: "Division leader", can: "Everything, and the team's accounts." },
  { id: "manager", name: "Project manager", can: "Everything on the projects: scopes, bidding, awards, contracts and deleting a project." },
  { id: "estimator", name: "Estimator", can: "Scopes, takeoffs, bidding and leveling. Not awards, contracts or deleting a project." },
  { id: "viewer", name: "Viewer", can: "Sees every page and changes nothing." },
];

export const isRole = (value: unknown): value is Role => ROLES.some(r => r.id === value);
export const roleName = (role: Acting): string => role === "team" ? "Team password" : ROLES.find(r => r.id === role)!.name;

/**
 * Saved records only a project manager or a division leader changes: the awards (subcontract agreements, their
 * execution) and the buyout. An estimator recommends; a manager awards.
 */
export const MANAGER_RECORDS: ReadonlySet<string> = new Set(["awards", "buyout", "pay-apps", "rating-criteria"]);

/** Whether this role may save a project's or the organization's record `key` (a draft name, lib/use-local-draft). */
export const canSave = (role: Acting, key: string): boolean =>
  role !== "viewer" && !(role === "estimator" && MANAGER_RECORDS.has(key));

/** Why a save is refused, for the person who tried. */
export function refusal(role: Acting, key: string): string {
  if (role === "viewer") return "Viewers can look at everything but change nothing. A division leader can change your role.";
  if (key === "rating-criteria") return "The rating criteria are changed by a project manager or a division leader; you can still rate subcontractors.";
  return MANAGER_RECORDS.has(key) ? "Awards, contracts, pay applications and the buyout are changed by a project manager or a division leader." : "Your role can't change this.";
}

export const canDeleteProject = (role: Acting): boolean => role === "team" || role === "leader" || role === "manager";
export const canManageAccounts = (role: Acting): boolean => role === "team" || role === "leader";
/** Running the AI spends the company's credits: everyone who can change the work may. */
export const canRunAi = (role: Acting): boolean => role !== "viewer";

/** A person's initials for the top bar: "Marcel Khoury" is MK. */
export const initials = (name: string): string => name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("") || "?";

/** What /api/me answers: who is signed in on this browser. */
export type Me = { kind: "team" | "account"; name: string; email: string; role: Acting; roleName: string; teamSignIn: boolean };

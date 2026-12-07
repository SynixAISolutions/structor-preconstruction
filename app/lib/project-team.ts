import type { Project } from "./projects";
export const CONSTRUCTION_ROLES = ["Project manager", "Preconstruction manager", "Estimator", "Project engineer", "Superintendent", "Architect", "Structural engineer", "MEP engineer", "Owner representative", "Contracts administrator", "Procurement manager", "Subcontractor"] as const;
/** "Safi Rahman" → ["Safi", "Rahman"]: the first word is the first name and the rest the last name ("" when there is none). */
export function splitName(name: string): [string, string] {
  const clean = name.trim().replace(/\s+/g, " "), space = clean.indexOf(" ");
  return space < 0 ? [clean, ""] : [clean.slice(0, space), clean.slice(space + 1)];
}

/** A person's full name from their first and last name; both are needed (Marcel, 6 Dec: "name and family name"). */
export function fullName(first: string, last: string): string {
  if (!first.trim() || !last.trim()) throw new Error("Enter the person's first and last name.");
  return `${first.trim()} ${last.trim()}`;
}

/** A role as typed: spaces tidied, at most 60 characters. */
export const cleanRole = (role: string) => role.trim().replace(/\s+/g, " ").slice(0, 60);

/**
 * The roles to choose from: the standard ones, then every role the company has typed on any of its projects (Marcel,
 * 7 Dec: "there's different companies named the roles. So let's make sure they can add their own roles to it").
 */
export function teamRoles(projects: Pick<Project, "team">[], extra: string[] = []): string[] {
  const standard = new Set(CONSTRUCTION_ROLES.map(r => r.toLowerCase())), own = new Map<string, string>();
  for (const role of [...projects.flatMap(p => p.team.map(m => m.role)), ...extra].map(cleanRole)) if (role && !standard.has(role.toLowerCase()) && !own.has(role.toLowerCase())) own.set(role.toLowerCase(), role);
  return [...CONSTRUCTION_ROLES, ...[...own.values()].sort((a, b) => a.localeCompare(b))];
}

export function addProjectMember(project: Project, name: string, role: string): Project {
  const clean = name.trim(), r = cleanRole(role);
  if (!clean || clean.length > 150 || !r) throw new Error("Enter a name and choose or type a role.");
  if (project.team.some(m => m.name.trim().toLowerCase() === clean.toLowerCase() && m.role.toLowerCase() === r.toLowerCase())) throw new Error("This member and role are already on the project.");
  return { ...project, team: [...project.team, { name: clean, role: r }] };
}

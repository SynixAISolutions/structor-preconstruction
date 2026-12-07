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

export function addProjectMember(project: Project, name: string, role: string): Project {
  const clean = name.trim();
  if (!clean || clean.length > 150 || !CONSTRUCTION_ROLES.some(r => r === role)) throw new Error("Enter a name and choose a construction role.");
  if (project.team.some(m => m.name.trim().toLowerCase() === clean.toLowerCase() && m.role === role)) throw new Error("This member and role are already on the project.");
  return { ...project, team: [...project.team, { name: clean, role }] };
}

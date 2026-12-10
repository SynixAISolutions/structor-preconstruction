import { accountStore, validEmail, type Account } from "../../../lib/account-store";
import { hashPassword, temporaryPassword } from "../../../lib/passwords";
import { forgetSessions, refuse, requestSession, signedOut, teamSignInOn } from "../../../lib/request-session";
import { canManageAccounts, isRole, type Role } from "../../../lib/roles";

// The team's accounts (lib/roles, Marcel's Features list item 34), for a division leader or the team password:
//   GET                                  the accounts and whether the team password still signs in
//   POST  { name, email, role }          adds a person with a temporary password, answered once
//   PATCH { id, name?, role?, disabled?, reset? }  changes a person; reset gives a new temporary password
//   DELETE ?id=                          removes a person
//   PUT   { teamSignIn }                 turns the team password's sign-in on or off
// The workspace always keeps a way in: the team password can be turned off only by a division leader signed in with
// their own account, and while it is off the last active division leader can't be removed, turned off or demoted.
export const runtime = "nodejs";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const cleanName = (name: unknown) => typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 80) : "";

async function manager(request: Request) {
  const session = await requestSession(request);
  if (!session) return { answer: signedOut() };
  if (!canManageAccounts(session.acting)) return { answer: refuse("Only a division leader manages the team's accounts.") };
  const store = accountStore();
  if (!store) return { answer: refuse("Accounts aren't set up on this server yet: connect the database in Vercel.", 503) };
  return { session, store };
}

/** Whether, after this change, an active division leader would still be left (needed while the team password is off). */
async function leaderLeft(accounts: Account[], change: { id: string; role?: Role; disabled?: boolean; removed?: boolean }): Promise<boolean> {
  if (await teamSignInOn()) return true;
  return accounts.some(a => {
    if (a.id === change.id) return !change.removed && (change.role ?? a.role) === "leader" && !(change.disabled ?? a.disabled);
    return a.role === "leader" && !a.disabled;
  });
}
const lastLeader = () => refuse("This is the last active division leader, and the team password is off: keep one division leader, or turn the team password back on first.", 409);

export async function GET(request: Request) {
  const { answer, store } = await manager(request);
  if (answer) return answer;
  return json({ accounts: await store!.list(), teamSignIn: await teamSignInOn() });
}

export async function POST(request: Request) {
  const { answer, store } = await manager(request);
  if (answer) return answer;
  const body = await request.json().catch(() => null) as { name?: unknown; email?: unknown; role?: unknown } | null;
  const name = cleanName(body?.name);
  if (!name) return refuse("Enter the person's name.", 400);
  if (!validEmail(body?.email)) return refuse("Enter the person's email address.", 400);
  if (!isRole(body?.role)) return refuse("Choose the person's role.", 400);
  const password = temporaryPassword();
  const account = await store!.create({ name, email: body!.email as string, role: body!.role, hash: await hashPassword(password) });
  if (!account) return refuse("Someone already signs in with that email.", 409);
  return json({ account, password }, 201);
}

export async function PATCH(request: Request) {
  const { answer, store } = await manager(request);
  if (answer) return answer;
  const body = await request.json().catch(() => null) as { id?: unknown; name?: unknown; role?: unknown; disabled?: unknown; reset?: unknown } | null;
  const accounts = await store!.list();
  const current = accounts.find(a => a.id === body?.id);
  if (!current) return refuse("That person's account is gone. Reload the page.", 404);
  const changes: { name?: string; role?: Role; disabled?: boolean; hash?: string } = {};
  if (body?.name !== undefined) { const name = cleanName(body.name); if (!name) return refuse("Enter the person's name.", 400); changes.name = name; }
  if (body?.role !== undefined) { if (!isRole(body.role)) return refuse("Choose the person's role.", 400); changes.role = body.role; }
  if (body?.disabled !== undefined) changes.disabled = body.disabled === true;
  if (!(await leaderLeft(accounts, { id: current.id, role: changes.role, disabled: changes.disabled }))) return lastLeader();
  const password = body?.reset === true ? temporaryPassword() : null;
  if (password) changes.hash = await hashPassword(password);
  const account = await store!.update(current.id, changes);
  forgetSessions();
  return json({ account, ...(password ? { password } : {}) });
}

export async function DELETE(request: Request) {
  const { answer, store } = await manager(request);
  if (answer) return answer;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const accounts = await store!.list();
  if (!accounts.some(a => a.id === id)) return refuse("That person's account is gone. Reload the page.", 404);
  if (!(await leaderLeft(accounts, { id, removed: true }))) return lastLeader();
  await store!.remove(id);
  forgetSessions();
  return json({ removed: true });
}

export async function PUT(request: Request) {
  const { answer, session, store } = await manager(request);
  if (answer) return answer;
  const body = await request.json().catch(() => null) as { teamSignIn?: unknown } | null;
  if (typeof body?.teamSignIn !== "boolean") return refuse("Say whether the team password signs in.", 400);
  if (!body.teamSignIn) {
    if (!session!.accountId) return refuse("Sign in with your own division leader account to turn the team password off: turning it off here would sign you out.", 409);
    if (!(await store!.list()).some(a => a.role === "leader" && !a.disabled)) return refuse("Add an active division leader before turning the team password off.", 409);
  }
  await store!.saveSettings({ teamSignIn: body.teamSignIn });
  forgetSessions();
  return json({ teamSignIn: body.teamSignIn });
}

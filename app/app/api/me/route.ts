import { accountStore } from "../../../lib/account-store";
import { hashPassword, passwordFits, passwordProblem } from "../../../lib/passwords";
import { forgetSessions, refuse, requestSession, signedOut, teamSignInOn } from "../../../lib/request-session";
import { roleName, type Me } from "../../../lib/roles";

// Who is signed in on this browser (lib/roles), and changing one's own password. GET answers Me; PATCH
// { current, password } sets a new password for the signed-in person's account.
export const runtime = "nodejs";

export async function GET(request: Request) {
  const session = await requestSession(request);
  if (!session) return signedOut();
  const me: Me = { kind: session.accountId ? "account" : "team", name: session.name, email: session.email, role: session.acting, roleName: roleName(session.acting), teamSignIn: await teamSignInOn() };
  return Response.json(me, { headers: { "cache-control": "no-store" } });
}

export async function PATCH(request: Request) {
  const session = await requestSession(request);
  if (!session) return signedOut();
  const store = accountStore();
  if (!session.accountId || !store) return refuse("Only a person's own account has a password to change. The team password is set in Vercel.", 400);
  const body = await request.json().catch(() => null) as { current?: unknown; password?: unknown } | null;
  const account = await store.byId(session.accountId);
  if (!account || typeof body?.current !== "string" || !(await passwordFits(body.current, account.hash))) {
    await new Promise(resolve => setTimeout(resolve, 600));
    return refuse("Your current password isn't right.", 400);
  }
  const problem = passwordProblem(body?.password);
  if (problem) return refuse(problem, 400);
  await store.update(account.id, { hash: await hashPassword(body!.password as string) });
  forgetSessions();
  return Response.json({ ok: true });
}

// Who a request acts for (lib/roles), as the sign-in guard (proxy.ts) found it on the session cookie and passed on in
// SESSION_HEADER: the team password, a person's account, or "open" where no password is set (a local copy). A person's
// account is looked up again, kept a few seconds, so a removed or turned-off person, or a changed role, counts at once;
// the team password stops counting once a division leader turns it off. Server only.

import { accountStore } from "./account-store";
import { SESSION_HEADER } from "./demo-password";
import type { Acting } from "./roles";

export type RequestSession = { acting: Acting; name: string; email: string; accountId: string | null };

const FRESH_MS = 15_000;
const accounts = new Map<string, { at: number; value: RequestSession | null }>();
let signIn: { at: number; team: boolean } | null = null;

/** Whether the team password still signs in (lib/account-store settings), read again every few seconds. */
export async function teamSignInOn(now = Date.now()): Promise<boolean> {
  if (signIn && now - signIn.at < FRESH_MS) return signIn.team;
  const store = accountStore();
  const team = store ? (await store.settings().catch(() => ({ teamSignIn: true }))).teamSignIn : true;
  signIn = { at: now, team };
  return team;
}

/** Forgets what was read, after a change to the accounts or the setting. */
export function forgetSessions(): void { accounts.clear(); signIn = null; }

/** The session a request acts for, or null when it has none (signed out, removed, turned off). */
export async function requestSession(request: Request, now = Date.now()): Promise<RequestSession | null> {
  const header = request.headers.get(SESSION_HEADER) ?? "";
  // No password set and not on Vercel (a local copy, the checks): open, as the sign-in guard passes every request there.
  const open = header === "open" || (!header && !process.env.DEMO_PASSWORD?.trim() && !process.env.VERCEL);
  if (open) return { acting: "team", name: "", email: "", accountId: null };
  if (header === "team") return (await teamSignInOn(now)) ? { acting: "team", name: "", email: "", accountId: null } : null;
  const id = /^account:([a-f0-9]{18})$/.exec(header)?.[1];
  if (!id) return null;
  const kept = accounts.get(id);
  if (kept && now - kept.at < FRESH_MS) return kept.value;
  const found = await accountStore()?.byId(id).catch(() => null) ?? null;
  const value = found && !found.disabled ? { acting: found.role, name: found.name, email: found.email, accountId: found.id } : null;
  accounts.set(id, { at: now, value });
  return value;
}

/**
 * The answer for a route that changes stored work (files, page text, the AI memory) or runs the AI, when its session
 * can't: none left (401) or a viewer (403); null when it may go on.
 */
export async function mayChangeWork(request: Request, what = "change the project's files or run the AI"): Promise<Response | null> {
  const session = await requestSession(request);
  if (!session) return signedOut();
  return session.acting === "viewer" ? refuse(`Viewers can look at everything but can't ${what}. A division leader can change your role.`) : null;
}

/** A JSON refusal for a request its role can't make. */
export const refuse = (error: string, status = 403) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });
/** The answer for a request with no session left. */
export const signedOut = () => refuse("Your Structor sign-in has ended. Reload the page and sign in again.", 401);

import { NextResponse } from "next/server";
import { accountStore, validEmail } from "../../../lib/account-store";
import { accountToken, passwordMatches, SESSION_COOKIE, SESSION_DAYS, sessionToken } from "../../../lib/demo-password";
import { passwordFits } from "../../../lib/passwords";
import { teamSignInOn } from "../../../lib/request-session";

// Signing in and out from the Structor sign-in page (lib/demo-password). POST { email, password } signs a person in with
// their account (lib/roles, Marcel's Features list item 34); POST { password } alone is the team password, while a
// division leader hasn't turned it off. Either sets the session cookie; DELETE clears it.
export const runtime = "nodejs";

const cookie = (value: string, maxAge: number, request: Request) => ({
  name: SESSION_COOKIE, value, maxAge, path: "/", httpOnly: true, sameSite: "lax" as const,
  secure: new URL(request.url).protocol === "https:",
});
/** A pause on every wrong sign-in slows down guessing. */
const wrong = async (error: string) => { await new Promise(resolve => setTimeout(resolve, 600)); return NextResponse.json({ error }, { status: 401 }); };

export async function POST(request: Request) {
  const password = process.env.DEMO_PASSWORD;
  if (!password?.trim()) {
    return process.env.VERCEL
      ? NextResponse.json({ error: "Sign-in isn't set up on this server yet (no DEMO_PASSWORD)." }, { status: 503 })
      : NextResponse.json({ ok: true });
  }
  const body = await request.json().catch(() => null) as { email?: unknown; password?: unknown } | null;
  const typed = typeof body?.password === "string" ? body.password : "";
  if (typeof body?.email === "string" && body.email.trim()) {
    const store = accountStore();
    if (!store) return NextResponse.json({ error: "Accounts aren't set up on this server yet: connect the database in Vercel." }, { status: 503 });
    const account = validEmail(body.email) ? await store.byEmail(body.email).catch(() => null) : null;
    if (!account || account.disabled || !typed || !(await passwordFits(typed, account.hash))) return wrong("That email and password don't match an account. Check them, or ask your division leader to reset your password.");
    const response = NextResponse.json({ ok: true, name: account.name });
    response.cookies.set(cookie(await accountToken(password, account.id), SESSION_DAYS * 86_400, request));
    return response;
  }
  if (!(await teamSignInOn())) return wrong("The team password no longer opens Structor. Sign in with your own email and password.");
  if (!passwordMatches(typed, password)) return wrong("That password isn't right. Check it and try again.");
  const response = NextResponse.json({ ok: true });
  response.cookies.set(cookie(await sessionToken(password), SESSION_DAYS * 86_400, request));
  return response;
}

export async function DELETE(request: Request) {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(cookie("", 0, request));
  return response;
}

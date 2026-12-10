import { NextResponse, type NextRequest } from "next/server";
import { cookieSession, passwordAccepted, SESSION_COOKIE, SESSION_HEADER } from "./lib/demo-password";

/**
 * Asks for the demo password (DEMO_PASSWORD in Vercel) before any page, file or API route: a page goes to
 * the Structor sign-in page, an API call gets a 401 with a message. A signed-in browser carries the session
 * cookie; scripts can still send the password as a Basic header.
 */
export async function proxy(request: NextRequest) {
  // Who the request acts for goes on to every route in SESSION_HEADER (lib/request-session), set here only: a value a
  // browser sent is always replaced or removed.
  const pass = (session: string | null) => {
    const headers = new Headers(request.headers);
    if (session) headers.set(SESSION_HEADER, session); else headers.delete(SESSION_HEADER);
    return NextResponse.next({ request: { headers } });
  };
  // The subcontractor portal has no password: its page shows nothing without a signed link, and its
  // API checks that link on every call (lib/portal-links). The sign-in page and its API are open too.
  const path = request.nextUrl.pathname;
  if (path.startsWith("/portal/") || path.startsWith("/api/portal/") || path === "/login" || path === "/api/login") return pass(null);
  const password = process.env.DEMO_PASSWORD;
  if (passwordAccepted(request.headers.get("authorization"), password, !!process.env.VERCEL)) return pass(password?.trim() ? "team" : "open");
  // The team password's session, or a person's (lib/roles: each signs in with their own email and password).
  const session = await cookieSession(request.cookies.get(SESSION_COOKIE)?.value, password);
  if (session) return pass(session.kind === "team" ? "team" : `account:${session.id}`);
  if (path.startsWith("/api/")) return NextResponse.json({ error: "Your Structor sign-in has ended. Reload the page and sign in again." }, { status: 401 });
  const login = new URL("/login", request.url);
  if (path !== "/") login.searchParams.set("next", `${path}${request.nextUrl.search}`);
  return NextResponse.redirect(login);
}

// Build assets carry no project data; everything else, the API included, is behind the password.
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };

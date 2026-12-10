import { gunzipSync, gzipSync } from "node:zlib";
import { MAX_SAVED_BYTES, ORG_SCOPE, sharedStore, validKey, validScope } from "../../../lib/shared-store";
import { refuse, requestSession, signedOut } from "../../../lib/request-session";
import { canDeleteProject, canSave, refusal } from "../../../lib/roles";

// Shared saving (lib/shared-store, lib/shared-sync): every screen's saved data, one row per project and draft name.
//   GET  ?scope=<project>             the scope's rows and versions
//   GET  ?scope=<project>&key=<name>  one row's value, gzip-compressed JSON (version in x-version)
//   GET  ?every=<name>                that row of every scope, as JSON (the project records)
//   PUT  ?scope=&key=&base=<version>  saves a gzip-compressed JSON body over `base`; 409 with the current version
//                                     when someone else's save landed first
//   DELETE ?scope=<project>           removes a deleted project's drafts; its record stays as the marker, and only a
//                                     project whose shared record is marked deleted can be emptied
// A deleted project stays deleted: its record keeps the mark whatever is saved over it, and its drafts are refused (410).
// 503 when no database is connected: the app then keeps saving in the browser only. The sign-in (proxy.ts) guards it.
export const runtime = "nodejs";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const notSetUp = () => json({ error: "Shared saving isn't set up yet: connect the database in Vercel.", configured: false }, 503);
const failed = (error: unknown) => json({ error: `The shared copy couldn't be reached (${error instanceof Error ? error.message : "database error"}).` }, 502);

export async function GET(request: Request) {
  const store = sharedStore();
  if (!store) return notSetUp();
  // Every signed-in role reads everything (lib/roles); a removed or turned-off person, nothing.
  if (!(await requestSession(request))) return signedOut();
  const params = new URL(request.url).searchParams;
  const scope = params.get("scope"), key = params.get("key"), every = params.get("every");
  try {
    if (every !== null) {
      if (!validKey(every)) return json({ error: "Name the draft." }, 400);
      const rows = await store.everyScope(every);
      return json({ rows: rows.map(({ value, ...r }) => ({ ...r, value: JSON.parse(gunzipSync(Buffer.from(value, "base64")).toString("utf8")) })) });
    }
    if (!validScope(scope)) return json({ error: "Name the project." }, 400);
    if (key === null) return json({ rows: await store.list(scope) });
    if (!validKey(key)) return json({ error: "Name the draft." }, 400);
    const found = await store.get(scope, key);
    if (!found) return json({ error: "Nothing is saved under that name." }, 404);
    return new Response(Buffer.from(found.value, "base64"), { headers: { "content-type": "application/octet-stream", "cache-control": "no-store", "x-version": String(found.version), "x-updated-at": found.updatedAt } });
  } catch (error) {
    return failed(error);
  }
}

export async function DELETE(request: Request) {
  const store = sharedStore();
  if (!store) return notSetUp();
  const session = await requestSession(request);
  if (!session) return signedOut();
  if (!canDeleteProject(session.acting)) return refuse("A project is deleted by a project manager or a division leader.");
  const scope = new URL(request.url).searchParams.get("scope");
  if (!validScope(scope) || scope === ORG_SCOPE) return json({ error: "Name the project." }, 400);
  try {
    if (!(await deletedMark(scope))) return json({ error: "Only a deleted project's saved data can be removed." }, 409);
    return json({ removed: await store.removeScope(scope, "project") });
  } catch (error) {
    return failed(error);
  }
}

/** The deletion mark on a project's shared record, if it has one. */
async function deletedMark(scope: string): Promise<unknown> {
  const record = await sharedStore()?.get(scope, "project");
  if (!record) return undefined;
  try { return (JSON.parse(gunzipSync(Buffer.from(record.value, "base64")).toString("utf8")) as { deleted?: unknown }).deleted || undefined; } catch { return undefined; }
}

export async function PUT(request: Request) {
  const store = sharedStore();
  if (!store) return notSetUp();
  const params = new URL(request.url).searchParams;
  const scope = params.get("scope"), key = params.get("key"), base = Number(params.get("base"));
  if (!validScope(scope) || !validKey(key)) return json({ error: "Name the project and the draft." }, 400);
  if (!Number.isInteger(base) || base < 0) return json({ error: "Say which version this change was made on." }, 400);
  const body = Buffer.from(await request.arrayBuffer());
  if (!body.length || body.length > MAX_SAVED_BYTES) return json({ error: `A saved draft must be between 1 byte and ${MAX_SAVED_BYTES / 1_000_000} MB compressed.` }, 413);
  // Only readable JSON is kept: a broken save must not become everyone's copy.
  let incoming: unknown;
  try { incoming = JSON.parse(gunzipSync(body).toString("utf8")); } catch { return json({ error: "The saved draft isn't compressed JSON." }, 400); }
  // Each role saves what it may (lib/roles: a viewer nothing, an estimator not the awards or the buyout), under its name.
  const session = await requestSession(request);
  if (!session) return signedOut();
  if (!canSave(session.acting, key)) return refuse(refusal(session.acting, key));
  if (key === "project" && (incoming as { deleted?: unknown } | null)?.deleted && !canDeleteProject(session.acting)) return refuse("A project is deleted by a project manager or a division leader.");
  const by = (session.name || request.headers.get("x-by") || "").trim().slice(0, 80);
  try {
    // A deleted project stays deleted (19 Nov: a tab still on the code from before Delete project read the markers,
    // dropped the mark it didn't know, and saved the projects back, so all eight came back for everyone).
    let saved = body;
    const deleted = scope === ORG_SCOPE ? undefined : await deletedMark(scope);
    if (deleted) {
      if (key !== "project") return json({ error: "This project was deleted.", deleted: true }, 410);
      if (!(incoming as { deleted?: unknown } | null)?.deleted) saved = gzipSync(JSON.stringify({ ...(incoming as object), deleted }));
    }
    const result = await store.save(scope, key, saved.toString("base64"), base, by);
    return json({ version: result.version }, result.saved ? 200 : 409);
  } catch (error) {
    return failed(error);
  }
}

import { sendable, type BidEmailKind } from "../../../lib/bid-emails";
import { EmailFailed, EmailNotSetUp, emailSetup, sendEmail } from "../../../lib/email-send";
import { refuse, requestSession, signedOut } from "../../../lib/request-session";
import { canSave } from "../../../lib/roles";

// Email to subcontractors (lib/bid-emails), sent by a person who pressed Send:
//   GET                                       whether this workspace can send email, and from whom
//   POST { kind, to, subject, text }          sends one email; invitations and reminders by whoever may change the
//                                             bidding, award and regret notices by whoever may change the awards (lib/roles)
export const runtime = "nodejs";

const KINDS: readonly BidEmailKind[] = ["invitation", "reminder", "award", "regret", "agreement"];

export async function GET(request: Request) {
  if (!(await requestSession(request))) return signedOut();
  return Response.json(emailSetup(), { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  const session = await requestSession(request);
  if (!session) return signedOut();
  const body = await request.json().catch(() => null) as { kind?: unknown; to?: unknown; subject?: unknown; text?: unknown } | null;
  const kind = KINDS.find(k => k === body?.kind);
  if (!kind) return refuse("Say which email this is.", 400);
  const record = kind === "award" || kind === "regret" || kind === "agreement" ? "awards" : "procurement";
  if (!canSave(session.acting, record)) return refuse(kind === "award" || kind === "regret" || kind === "agreement" ? "Award and subcontract notices are sent by a project manager or a division leader." : "Your role can't email subcontractors.");
  if (!sendable(body?.to)) return refuse("The company has no email address to send to. Add one in the directory.", 400);
  const subject = typeof body?.subject === "string" ? body.subject.replace(/\s+/g, " ").trim() : "";
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!subject || subject.length > 200) return refuse("Write a subject of up to 200 characters.", 400);
  if (!text || text.length > 20_000) return refuse("Write the email, up to 20,000 characters.", 400);
  try {
    const id = await sendEmail({ to: body!.to as string, subject, text, ...(session.email ? { replyTo: session.email } : {}) });
    return Response.json({ id, sentBy: session.name || null });
  } catch (error) {
    if (error instanceof EmailNotSetUp) return refuse(error.message, 503);
    if (error instanceof EmailFailed) return refuse(error.message, 502);
    throw error;
  }
}

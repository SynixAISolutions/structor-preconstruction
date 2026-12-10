// Sending email from Structor (lib/bid-emails): through Resend, once the workspace sets RESEND_API_KEY and EMAIL_FROM
// ("Structor <bids@company.com>", a sender on a domain verified in Resend) in Vercel. Without them nothing is sent and
// the screens offer the estimator's own email program instead. Server only.

export class EmailNotSetUp extends Error {}
export class EmailFailed extends Error {}

/** Whether email can be sent, and from whom (no key is ever shown). */
export function emailSetup(env: Record<string, string | undefined> = process.env): { configured: boolean; from: string } {
  const from = (env.EMAIL_FROM ?? "").trim();
  return { configured: !!env.RESEND_API_KEY?.trim() && !!from, from };
}

/** Sends one plain-text email; resolves to the provider's id. `replyTo`: the person who sent it, so answers reach them. */
export async function sendEmail(email: { to: string; subject: string; text: string; replyTo?: string }, env: Record<string, string | undefined> = process.env, send: typeof fetch = fetch): Promise<string> {
  const { configured, from } = emailSetup(env);
  if (!configured) throw new EmailNotSetUp("Email isn't set up for this workspace yet: add RESEND_API_KEY and EMAIL_FROM in Vercel, or use Write the email.");
  const response = await send("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [email.to], subject: email.subject, text: email.text, ...(email.replyTo ? { reply_to: email.replyTo } : {}) }),
  });
  const body = await response.json().catch(() => ({})) as { id?: string; message?: string };
  if (!response.ok || !body.id) throw new EmailFailed(`The email service refused it${body.message ? `: ${body.message}` : ` (${response.status})`}.`);
  return body.id;
}

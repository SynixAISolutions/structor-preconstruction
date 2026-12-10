"use client";

// Email from the screens (lib/bid-emails): whether this workspace can send it (/api/email), and sending one. Without an
// email service the screens offer the estimator's own email program (a mailto link) instead.

import { useEffect, useState } from "react";
import type { BidEmail } from "./bid-emails";

export type EmailSetup = { configured: boolean; from: string };
const NONE: EmailSetup = { configured: false, from: "" };
let setup: Promise<EmailSetup> | null = null;

export function loadEmailSetup(): Promise<EmailSetup> {
  return setup ??= fetch("/api/email", { cache: "no-store" }).then(r => r.ok ? r.json() as Promise<EmailSetup> : NONE).catch(() => NONE);
}

/** Whether this workspace sends email itself (null while asking). */
export function useEmailSetup(): EmailSetup | null {
  const [value, setValue] = useState<EmailSetup | null>(null);
  useEffect(() => { let live = true; void loadEmailSetup().then(v => { if (live) setValue(v); }); return () => { live = false; }; }, []);
  return value;
}

/** Sends one email; rejects with the server's reason. */
export async function sendBidEmail(email: BidEmail): Promise<void> {
  const response = await fetch("/api/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(email) });
  if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? `The email couldn't be sent (${response.status}).`);
}

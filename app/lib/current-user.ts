"use client";

// Who is signed in on this browser (lib/roles, /api/me), for the screens: the name changes are recorded under, the role
// that says what may be changed. CURRENT_USER and CURRENT_ROLE are live bindings, set once /api/me answers: every
// screen's history entries, notifications and owner checks read the signed-in person's name. Before it answers, and for
// the team password, they keep the name the workspace always used.

import { useSyncExternalStore } from "react";
import { canSave, refusal, type Acting, type Me } from "./roles";

/** The name changes were recorded under before accounts, kept for the team password. */
export const TEAM_NAME = "Marcel Khoury";
export let CURRENT_USER = TEAM_NAME;
export let CURRENT_ROLE: Acting = "team";

let me: Me | null = null;
let asked: Promise<Me | null> | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Asks the server who is signed in, once; again with `fresh` (after a change to one's own account). */
export function loadMe(fresh = false): Promise<Me | null> {
  if (asked && !fresh) return asked;
  asked = fetch("/api/me", { cache: "no-store" }).then(r => r.ok ? r.json() as Promise<Me> : null).catch(() => null).then(answer => {
    me = answer;
    CURRENT_USER = answer?.kind === "account" ? answer.name : TEAM_NAME;
    CURRENT_ROLE = answer?.role ?? "team";
    listeners.forEach(l => l());
    return answer;
  });
  return asked;
}

/** The signed-in person, for a screen (null until /api/me answers). */
export function useMe(): Me | null {
  return useSyncExternalStore(subscribe, () => me, () => null);
}

// ── Refusals: a change the signed-in role can't make ──

export const REFUSED = "structor-refused";
let lastRefusal = 0;
/** Tells the screen (app/page.tsx shows it) why a change wasn't made, at most every few seconds. */
export function announceRefusal(message: string): void {
  if (typeof window === "undefined" || Date.now() - lastRefusal < 4000) return;
  lastRefusal = Date.now();
  window.dispatchEvent(new CustomEvent(REFUSED, { detail: message }));
}

/** Whether the signed-in role may change the saved record `key`; when not, says why. */
export function mayChange(key: string): boolean {
  if (canSave(CURRENT_ROLE, key)) return true;
  announceRefusal(refusal(CURRENT_ROLE, key));
  return false;
}

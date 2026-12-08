"use client";

import { useEffect } from "react";
import { Hourglass } from "lucide-react";
import { holdPage } from "../../lib/stay-on-page";

/** While `active`, holds the page for `what` (lib/stay-on-page): moving to another page or closing the tab asks first. */
export function useStayOnPage(active: boolean, what: string) {
  useEffect(() => active ? holdPage(what) : undefined, [active, what]);
}

/** The line shown while AI work runs on this page (Marcel, 7 Dec): stay here, or it stops. */
export function StayOnPageNote({ what }: { what: string }) {
  return <p className="stay-on-page" role="status"><Hourglass size={14} aria-hidden/><span><strong>Stay on this page until {what} finishes.</strong> Moving to another page or closing the tab stops it.</span></p>;
}

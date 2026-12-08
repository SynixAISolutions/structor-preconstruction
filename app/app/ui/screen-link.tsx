"use client";

import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from "react";
import type { Screen } from "../../lib/screens";

/**
 * A menu entry that is a real link to its screen (Marcel, 7 Dec: "when you right click here, it should open up a new
 * Structor tab"). A plain click opens the screen here, as the menu's buttons did; the right-click menu's Open link in new
 * tab, Ctrl/⌘-click and a middle click open it in a new tab, where the app opens on the same project (it is remembered in
 * this browser) at that screen (the address's #screen).
 */
export function ScreenLink({ screen, onOpen, children, ...rest }: { screen: Screen; onOpen: () => void; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick">) {
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen();
  };
  return <a href={`#${screen}`} onClick={open} {...rest}>{children}</a>;
}

import type { Id } from "@/db/schema";

/**
 * Research items open in their own window: the same app, at the same address, with
 * "#research=<id>" in place of the screens. Both windows share the one database, so what is
 * written in either shows in the other at once.
 */

const MARK = "#research=";

/** The research item a window was opened for, or null for the app's main window. */
export function researchIdFromHash(hash: string): Id | null {
  return hash.startsWith(MARK) ? decodeURIComponent(hash.slice(MARK.length)) || null : null;
}

/** The address of a research item's window. */
export function researchWindowUrl(id: Id, location: Pick<Location, "origin" | "pathname" | "search"> = window.location): string {
  return `${location.origin}${location.pathname}${location.search}${MARK}${encodeURIComponent(id)}`;
}

/**
 * Opens a research item in its own window, or brings its window forward if it is already open.
 * Call it straight from the click: a browser only lets a page open a window in answer to one, so
 * for an item still being made, open its window first (it shows "Opening…" until the item
 * appears) and make the item after. Returns null when the window could not open.
 */
export function openResearchWindow(id: Id): Window | null {
  const opened = window.open(researchWindowUrl(id), `boxcar-research-${id}`, "popup,width=1180,height=840");
  opened?.focus();
  return opened;
}

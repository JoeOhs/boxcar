import { useEffect } from "react";
import { db, type AiSettings, type ResearchCard, type ResearchNote } from "@/db/schema";
import { askAi } from "./ai";
import { textFingerprint } from "./chapterSummary";
import { CARD_LIMIT } from "./researchRetrieval";

/**
 * Summary cards for research items: two or three sentences saying what an item covers, so the
 * Ghostwriter always knows what is in the research, even when no passage of an item matches
 * the request. A card is written once, when an item is kept or imported, and again only after
 * its text changes, so it costs one small AI request per item, never one per Ghostwriter request.
 */

/** Most of an item sent to have its card written; a longer item is sent as its headings and spaced-out excerpts. */
const CARD_SOURCE_CHARACTERS = 16000;

const CARD_PERSONA =
  "You write summary cards for an author's research files. A card says in two or three plain sentences what the file covers: " +
  "its subject, and the kinds of facts, names, places, dates and details it holds. It is a guide to what is in the file, not a retelling of it.";

/** The fingerprint a card is made from: the item's title and text. A different fingerprint means the card is stale. */
function cardSource(note: ResearchNote): string {
  return textFingerprint(`${note.title}\n\n${note.content}`);
}

/** True when the item has a card made from its current title and text. */
export function hasFreshCard(note: ResearchNote): boolean {
  return !!note.card && note.card.sourceHash === cardSource(note);
}

/** What the card writer reads: the whole item, or for a long one its headings and excerpts from across it. */
function cardInput(content: string): string {
  if (content.length <= CARD_SOURCE_CHARACTERS) return content;
  const headings = content.split("\n").filter((line) => /^#{1,6}\s/.test(line)).slice(0, 60).join("\n");
  const pieces = 8;
  const each = Math.floor((CARD_SOURCE_CHARACTERS - headings.length) / pieces);
  const step = Math.floor(content.length / pieces);
  const excerpts = Array.from({ length: pieces }, (_, i) => `[…] ${content.slice(i * step, i * step + each).trim()}`);
  return `${headings ? `HEADINGS:\n${headings}\n\n` : ""}EXCERPTS FROM ACROSS THE FILE:\n${excerpts.join("\n\n")}`;
}

/** Writes an item's summary card and saves it on the item. */
export async function writeResearchCard(settings: AiSettings, note: ResearchNote): Promise<ResearchCard> {
  const reply = await askAi(settings, CARD_PERSONA, [
    { role: "user", content: `Write the summary card. Reply with the card only.\n\nFILE "${note.title}":\n${cardInput(note.content)}` },
  ]);
  const text = reply.trim().replace(/\s+/g, " ").slice(0, CARD_LIMIT * 2);
  if (!text) throw new Error(`The AI returned an empty summary card for "${note.title || "Untitled"}".`);
  const card: ResearchCard = { text, sourceHash: cardSource(note), createdAt: Date.now() };
  await db.researchNotes.update(note.id, { card });
  return card;
}

// Cards being written now, by item id, so two windows or screens never write the same one twice.
const writing = new Set<string>();

/**
 * Writes the missing or stale cards of the kept items the Ghostwriter may read, one at a time.
 * A failure is left for the next time (the item's opening stands in for its card meanwhile).
 */
export async function refreshResearchCards(settings: AiSettings, notes: ResearchNote[]): Promise<void> {
  const stale = notes.filter((n) => !n.status && n.shareWithGhostwriter && n.content.trim() && !hasFreshCard(n) && !writing.has(n.id));
  for (const note of stale) {
    writing.add(note.id);
    try {
      // Read again: the text may have changed, or the card been written elsewhere, meanwhile.
      const current = await db.researchNotes.get(note.id);
      if (current && !current.status && !hasFreshCard(current)) await writeResearchCard(settings, current);
    } catch {
      // Left for the next refresh.
    } finally {
      writing.delete(note.id);
    }
  }
}

/** Keeps the cards up to date in the background while a screen that uses them is open, after the research has been still for a few seconds. */
export function useResearchCards(notes: ResearchNote[] | undefined, settings: AiSettings | null | undefined, reachable: boolean): void {
  const key = (notes ?? []).map((n) => `${n.id}:${n.updatedAt}:${n.status ?? ""}:${n.shareWithGhostwriter}:${n.card?.sourceHash ?? ""}`).join("|");
  useEffect(() => {
    if (!notes || !settings || !reachable) return;
    const timer = window.setTimeout(() => void refreshResearchCards(settings, notes), 4000);
    return () => window.clearTimeout(timer);
  }, [key, settings, reachable]);
}

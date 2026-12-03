import type { Chapter, Id, Suggestion } from "@/db/schema";
import { citedChapters } from "./chapterRefs";
import { hasFreshSummary, textFingerprint } from "./chapterSummary";
import type { GenreCategory } from "./genres";
import { htmlToText } from "./text";

/**
 * Spotting developmental flags whose chapters have changed since the editors read them.
 * A flag is written against the text as it was during the developmental pass; once the
 * author (or the Ghostwriter, fixing another flag) rewrites those chapters, the flag may
 * already be fixed. Nothing is stored twice: each flag keeps a short fingerprint per chapter.
 */

/** A short fingerprint of a chapter's text as it is now. */
export function chapterPrint(chapter: Chapter): string {
  return textFingerprint(htmlToText(chapter.content));
}

/** The chapters a flag is about: its own chapter (unless it is about the whole book) and every chapter it names. */
export function flagChapters(flag: Pick<Suggestion, "chapterId" | "comment">, ordered: Chapter[]): Chapter[] {
  const own = flag.comment.startsWith("Whole book:") ? [] : ordered.filter((c) => c.id === flag.chapterId);
  const named = citedChapters(flag.comment, ordered);
  return [...own, ...named.filter((c) => !own.includes(c))];
}

/** The fingerprints saved on a new flag, one per chapter it is about. */
export function printsFor(flag: Pick<Suggestion, "chapterId" | "comment">, ordered: Chapter[]): Record<Id, string> {
  return Object.fromEntries(flagChapters(flag, ordered).map((c) => [c.id, chapterPrint(c)]));
}

/**
 * The chapters a flag is about whose text has changed since the editors read it, in book order.
 * A flag saved with fingerprints is compared against them. An older editors' flag, saved before
 * fingerprints, is compared against the chapter summary the editors read (made just before they
 * wrote it). Flags with neither, such as the author's own, are never marked.
 */
export function changedSince(flag: Suggestion, ordered: Chapter[], kind: GenreCategory): Chapter[] {
  const chapters = flagChapters(flag, ordered);
  if (flag.textPrints) {
    return chapters.filter((c) => flag.textPrints![c.id] !== undefined && flag.textPrints![c.id] !== chapterPrint(c));
  }
  if (flag.source !== "ai" || flag.role !== "dev-editor") return [];
  return chapters.filter((c) => c.devSummary && !hasFreshSummary(c, kind));
}

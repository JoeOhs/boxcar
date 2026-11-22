import type { Chapter, ChapterKind, HeadingStyle, Id } from "@/db/schema";

const RANK: Record<ChapterKind, number> = { front: 0, chapter: 1, back: 2, scrap: 3 };

/**
 * Book order: front matter, then chapters, then back matter, then the Scrap bin; by `order`
 * within each, and by when they were made when two share an order. The left menu shows this
 * same order, so the move arrows always swap with the neighbour the author can see.
 */
export function sortChapters(chapters: Chapter[]): Chapter[] {
  return [...chapters].sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.order - b.order || a.createdAt - b.createdAt);
}

/**
 * Whether `moveChapter` would move this chapter: a chapter needs a neighbour in its section,
 * and a part needs a neighbouring part (it moves past a whole part at a time).
 * `sorted` is the manuscript's chapters in book order (see `sortChapters`).
 */
export function canMoveChapter(sorted: Chapter[], chapter: Chapter, direction: "up" | "down"): boolean {
  const group = sorted.filter((c) => c.kind === chapter.kind);
  const line = isPart(chapter) ? group.filter(isPart) : group;
  const at = line.findIndex((c) => c.id === chapter.id);
  if (at < 0) return false;
  return direction === "up" ? at > 0 : at < line.length - 1;
}

/** The chapters that make the book. The Scrap bin is kept out of the preview, the export and the epub. */
export function bookChapters(chapters: Chapter[]): Chapter[] {
  return chapters.filter((chapter) => chapter.kind !== "scrap");
}

/** True for a part divider: only the chapters section has parts. */
export function isPart(chapter: Chapter): boolean {
  return chapter.kind === "chapter" && chapter.isPart === true;
}

/**
 * Numbers for the chapters section: chapters are numbered 1, 2, 3 ... and parts
 * are numbered 1, 2, 3 ... on their own, so adding a part never renumbers a chapter.
 * Front matter, back matter and the Scrap bin have no number.
 */
export function numberChapters(sorted: Chapter[]): Map<Id, number> {
  const numbers = new Map<Id, number>();
  let chapter = 0;
  let part = 0;
  for (const c of sorted) {
    if (c.kind !== "chapter") continue;
    numbers.set(c.id, isPart(c) ? ++part : ++chapter);
  }
  return numbers;
}

/** A part and the chapters that belong to it, in book order. `part` is null for chapters before the first part. */
export interface PartGroup {
  part: Chapter | null;
  chapters: Chapter[];
}

/**
 * The chapters section split into parts. A book without parts is one group with
 * `part: null`; chapters written before the first part form a leading group too.
 * Expects the chapters section in order (see `sortChapters`).
 */
export function groupByPart(sorted: Chapter[]): PartGroup[] {
  const groups: PartGroup[] = [];
  for (const c of sorted) {
    if (c.kind !== "chapter") continue;
    if (isPart(c)) groups.push({ part: c, chapters: [] });
    else if (groups.length === 0) groups.push({ part: null, chapters: [c] });
    else groups[groups.length - 1].chapters.push(c);
  }
  return groups;
}

export const CHAPTER_KIND_LABEL: Record<ChapterKind, string> = {
  front: "Front matter",
  chapter: "Chapters",
  back: "Back matter",
  scrap: "Scrap bin",
};

/**
 * The text used for a chapter (or part) in the table of contents. A part titled
 * "Part One" (or any title starting with "Part") is shown as written, so it is
 * never doubled up as "Part 1: Part One".
 */
export function chapterLabel(chapter: Chapter, number: number | undefined, style: HeadingStyle): string {
  const title = chapter.title.trim();
  if (chapter.kind !== "chapter" || number === undefined) return title || "Untitled";
  const noun = isPart(chapter) ? "Part" : "Chapter";
  if (isPart(chapter) && /^part\b/i.test(title)) return title;
  if (style === "plain") return title || `${noun} ${number}`;
  if (style === "numbered") return `${noun} ${number}`;
  return title ? `${noun} ${number}: ${title}` : `${noun} ${number}`;
}

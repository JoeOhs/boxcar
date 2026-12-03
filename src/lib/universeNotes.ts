import { useLiveQuery } from "dexie-react-hooks";
import { db, newId, type AgentRole, type Chapter, type CorkNote, type Id, type NoteLink, type TrimSize } from "@/db/schema";
import { AGENT_LABEL } from "./ai";
import { isPart, numberChapters, sortChapters } from "./chapters";
import { htmlToText } from "./text";
import { createUniverseNode, patchUniverseNode } from "./universe";

/**
 * Notes in the Universe: short, minimal cards floating in the graph, beside the nodes. A note can
 * be attached to a node, tagged and coloured, and can link to a passage of the manuscript, shown
 * with its chapter and an estimated page and opened in Write with one click. They replace the
 * Cork board; notes made there are kept and given a place in the graph.
 */

/** Most characters the author can type in a note: one thought per note. */
export const NOTE_LIMIT = 280;

/** The colour of a new note, until the author picks one. */
export const DEFAULT_NOTE_COLOR = "#a8a29e";

// Old Cork board paper colours, shown as the nearest colour of the Universe palette.
const PAPER: Record<string, string> = { yellow: "#f59e0b", pink: "#ec4899", blue: "#3b82f6", green: "#22c55e" };

/** A note's colour as a colour value (an old paper colour becomes the matching one). */
export function noteColor(note: Pick<CorkNote, "color">): string {
  return PAPER[note.color] ?? (note.color || DEFAULT_NOTE_COLOR);
}

/** The notes of a book, oldest first. undefined while loading. */
export function useUniverseNotes(manuscriptId: Id): CorkNote[] | undefined {
  return useLiveQuery(() => db.corkNotes.where("manuscriptId").equals(manuscriptId).sortBy("createdAt"), [manuscriptId]);
}

export async function createNote(
  manuscriptId: Id,
  fields: Partial<Pick<CorkNote, "text" | "x" | "y" | "nodeId" | "link" | "color" | "tags" | "fromRole">> = {},
): Promise<CorkNote> {
  const now = Date.now();
  const note: CorkNote = {
    id: newId(),
    manuscriptId,
    text: fields.fromRole ? (fields.text ?? "") : (fields.text ?? "").slice(0, NOTE_LIMIT),
    color: fields.color ?? DEFAULT_NOTE_COLOR,
    x: fields.x ?? 0,
    y: fields.y ?? 0,
    inGraph: true,
    tags: fields.tags ?? [],
    ...(fields.nodeId ? { nodeId: fields.nodeId } : {}),
    ...(fields.link ? { link: fields.link } : {}),
    ...(fields.fromRole ? { fromRole: fields.fromRole } : {}),
    createdAt: now,
    updatedAt: now,
  };
  await db.corkNotes.add(note);
  return note;
}

export async function patchNote(
  id: Id,
  changes: Partial<Pick<CorkNote, "text" | "color" | "x" | "y" | "tags" | "nodeId" | "link" | "inGraph">>,
): Promise<void> {
  await db.corkNotes.update(id, { ...changes, updatedAt: Date.now() });
}

/**
 * Saves a note's new text, limited to NOTE_LIMIT. A note already longer (one kept from the old
 * Cork board) keeps its length but can't grow, so it can only be shortened.
 */
export async function setNoteText(note: CorkNote, text: string): Promise<void> {
  await patchNote(note.id, { text: text.slice(0, Math.max(NOTE_LIMIT, note.text.length)) });
}

export async function deleteNote(id: Id): Promise<void> {
  await db.corkNotes.delete(id);
}

/** A short name from the start of a text: its first line, without Markdown marks, at most 60 characters. */
function nameFrom(text: string): string {
  const firstLine = text.trim().split("\n")[0].replace(/[*#>_`]/g, "").trim();
  return firstLine.length > 60 ? firstLine.slice(0, 57).trimEnd() + "..." : firstLine;
}

/** Turns a note into a Concept node (its first line the name, the whole note the description) and attaches the note to it. */
export async function noteToNode(note: CorkNote): Promise<Id> {
  const node = await createUniverseNode(note.manuscriptId, "concept", nameFrom(note.text));
  await patchUniverseNode(node.id, { summary: note.text.trim() });
  await patchNote(note.id, { nodeId: node.id });
  return node.id;
}

/**
 * "Send to Universe" on an AI chat reply. A reply within the limit becomes a note. A longer one
 * becomes a Concept node holding the whole reply, with a short note attached to it saying where
 * it came from, so nothing is cut and every note stays short.
 */
export async function sendReplyToUniverse(manuscriptId: Id, text: string, role: AgentRole): Promise<{ note: CorkNote; nodeId?: Id }> {
  const reply = text.trim();
  const spot = await freeSpot(manuscriptId);
  if (reply.length <= NOTE_LIMIT) return { note: await createNote(manuscriptId, { text: reply, fromRole: role, ...spot }) };
  const node = await createUniverseNode(manuscriptId, "concept", nameFrom(reply));
  await patchUniverseNode(node.id, { summary: reply });
  const intro = `From the ${AGENT_LABEL[role].toLowerCase()}: ${nameFrom(reply)}`;
  const note = await createNote(manuscriptId, { text: intro.slice(0, NOTE_LIMIT), nodeId: node.id, fromRole: role, ...spot });
  return { note, nodeId: node.id };
}

/** Where a new note goes when it has no better place: a spot on a ring around the middle, a little further out for each note. */
async function freeSpot(manuscriptId: Id): Promise<{ x: number; y: number }> {
  const count = await db.corkNotes.where("manuscriptId").equals(manuscriptId).count();
  const angle = count * 2.4;
  const reach = 260 + (count % 6) * 30;
  return { x: Math.round(Math.cos(angle) * reach), y: Math.round(Math.sin(angle) * reach) };
}

/** Gives notes from the old Cork board a place in the graph: a column to the left of the middle, in the order they were made. */
export async function placeBoardNotes(notes: CorkNote[]): Promise<void> {
  const unplaced = notes.filter((n) => !n.inGraph);
  await Promise.all(unplaced.map((n, i) => patchNote(n.id, { x: -520 + Math.floor(i / 6) * 210, y: -260 + (i % 6) * 110, inGraph: true })));
}

// ---------------------------------------------------------------------------
// Links to a passage, with a page estimate
// ---------------------------------------------------------------------------

/** About how many words a printed page of the book holds at each page size (body text, typical margins). */
const WORDS_PER_PAGE: Record<TrimSize, number> = { "5x8": 250, "5.25x8": 265, "5.5x8.5": 290, "6x9": 330 };

const countWords = (text: string) => (text.match(/\S+/g) ?? []).length;

export interface LinkPlace {
  chapter: Chapter;
  /** "Ch. 32", or the section's title for front and back matter. */
  label: string;
  /** The estimated page, counting the words of everything before the passage. */
  page: number;
  /** False when the passage can no longer be found as quoted (it was reworded); the page is then the chapter's first. */
  found: boolean;
}

/**
 * Where a note's link points: its chapter, and the page the passage would fall on in print,
 * estimated from the words before it at the book's page size. Chapters start on a new page.
 * Returns null when the chapter is gone.
 */
export function placeOfLink(chapters: Chapter[], link: NoteLink, trimSize: TrimSize): LinkPlace | null {
  const ordered = sortChapters(chapters).filter((c) => c.kind !== "scrap" && !isPart(c));
  const at = ordered.findIndex((c) => c.id === link.chapterId);
  if (at < 0) return null;
  const perPage = WORDS_PER_PAGE[trimSize] ?? 290;
  let page = 1;
  for (const c of ordered.slice(0, at)) page += Math.max(1, Math.ceil(countWords(htmlToText(c.content)) / perPage));
  const chapter = ordered[at];
  const text = htmlToText(chapter.content);
  const quote = link.quote.trim();
  const index = quote ? text.indexOf(quote) : 0;
  const found = index >= 0;
  if (found && index > 0) page += Math.floor(countWords(text.slice(0, index)) / perPage);
  const number = numberChapters(sortChapters(chapters)).get(chapter.id);
  return { chapter, label: number !== undefined ? `Ch. ${number}` : chapter.title.trim() || "Untitled", page, found };
}

/** The start of a quoted passage for a link chip: "He had seen ninety winte…". */
export function quoteSnippet(quote: string, length = 32): string {
  const q = quote.trim().replace(/\s+/g, " ");
  return q.length > length ? `${q.slice(0, length - 1).trimEnd()}…` : q;
}

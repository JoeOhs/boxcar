import { describe, expect, it } from "vitest";
import { db } from "@/db/schema";
import {
  createNote,
  deleteNote,
  NOTE_LIMIT,
  noteColor,
  noteToNode,
  patchNote,
  placeBoardNotes,
  placeOfLink,
  sendReplyToUniverse,
  setNoteText,
} from "@/lib/universeNotes";
import { chapter, seedBook } from "./helpers";

const words = (n: number, w = "word") => Array.from({ length: n }, () => w).join(" ");

describe("notes in the Universe (they replace the Cork board)", () => {
  it("are moved, rewritten, recoloured, tagged, attached and deleted", async () => {
    const { m } = await seedBook();
    const note = await createNote(m.id, { text: "draft" });
    expect(note).toMatchObject({ inGraph: true, tags: [], color: "#a8a29e" });
    await patchNote(note.id, { x: 300, y: -120, text: "final", color: "#14b8a6", tags: ["lifespan"], nodeId: "n1" });
    expect(await db.corkNotes.get(note.id)).toMatchObject({ x: 300, y: -120, text: "final", color: "#14b8a6", tags: ["lifespan"], nodeId: "n1" });
    await deleteNote(note.id);
    expect(await db.corkNotes.get(note.id)).toBeUndefined();
  });

  it("what the author types is limited to 280 characters; a longer old note can only be shortened", async () => {
    const { m } = await seedBook();
    expect(NOTE_LIMIT).toBe(280);
    const note = await createNote(m.id, { text: "x".repeat(400) });
    expect(note.text.length).toBe(280);
    await setNoteText(note, "y".repeat(300));
    expect((await db.corkNotes.get(note.id))?.text.length).toBe(280);

    // A note kept from the old Cork board, longer than the limit.
    const old = { ...note, id: "old", text: "z".repeat(500) };
    await db.corkNotes.add(old);
    await setNoteText(old, "z".repeat(520));
    expect((await db.corkNotes.get("old"))?.text.length).toBe(500);
    await setNoteText(old, "z".repeat(450));
    expect((await db.corkNotes.get("old"))?.text.length).toBe(450);
  });

  it("an AI reply within the limit becomes a note; a longer one becomes a Concept node with a short note attached", async () => {
    const { m } = await seedBook();
    const short = await sendReplyToUniverse(m.id, "Respect is the destination.", "dev-editor");
    expect(short.nodeId).toBeUndefined();
    expect(short.note).toMatchObject({ text: "Respect is the destination.", fromRole: "dev-editor" });

    const reply = `**The timeline** needs one anchor year.\n${words(120, "detail")}`;
    const long = await sendReplyToUniverse(m.id, reply, "dev-editor");
    const node = await db.universeNodes.get(long.nodeId!);
    expect(node).toMatchObject({ kind: "concept", name: "The timeline needs one anchor year.", summary: reply.trim() });
    expect(long.note).toMatchObject({ nodeId: long.nodeId, text: "From the developmental editor: The timeline needs one anchor year." });
    expect(long.note.text.length).toBeLessThanOrEqual(NOTE_LIMIT);
  });

  it("a note becomes a Concept node named by its first line, and stays attached to it", async () => {
    const { m } = await seedBook();
    const note = await createNote(m.id, { text: "**Respect** is the destination\nLove is the road there." });
    const nodeId = await noteToNode(note);
    expect(await db.universeNodes.get(nodeId)).toMatchObject({ kind: "concept", name: "Respect is the destination" });
    expect((await db.corkNotes.get(note.id))?.nodeId).toBe(nodeId);
  });

  it("notes from the old Cork board keep their paper colour and are given a place in the graph", async () => {
    const { m } = await seedBook();
    await db.corkNotes.bulkAdd([
      { id: "a", manuscriptId: m.id, text: "one", color: "yellow", x: 24, y: 24, createdAt: 1, updatedAt: 1 },
      { id: "b", manuscriptId: m.id, text: "two", color: "blue", x: 268, y: 24, createdAt: 2, updatedAt: 2 },
    ]);
    expect(noteColor({ color: "yellow" })).toBe("#f59e0b");
    await placeBoardNotes(await db.corkNotes.toArray());
    const [a, b] = await db.corkNotes.bulkGet(["a", "b"]);
    expect([a?.inGraph, b?.inGraph]).toEqual([true, true]);
    expect([a?.x, a?.y]).not.toEqual([b?.x, b?.y]);
  });
});

describe("a note's link to a passage", () => {
  it("names the chapter and estimates the page from the words before the passage", async () => {
    const { m } = await seedBook();
    // At 5.5 x 8.5 in a page holds about 290 words: 600 words take 3 pages, so chapter 2 starts on page 4.
    await chapter(m, `<p>${words(600)}</p>`, "chapter", "One");
    const two = await chapter(m, `<p>${words(300)} He had seen ninety winters by then.</p>`, "chapter", "Two");
    const chapters = await db.chapters.toArray();
    const place = placeOfLink(chapters, { chapterId: two.id, quote: "He had seen ninety winters" }, "5.5x8.5")!;
    expect(place).toMatchObject({ label: "Ch. 2", page: 5, found: true });
    expect(placeOfLink(chapters, { chapterId: two.id, quote: "" }, "5.5x8.5")?.page).toBe(4);
    // A bigger page holds more words.
    expect(placeOfLink(chapters, { chapterId: two.id, quote: "He had seen ninety winters" }, "6x9")?.page).toBe(3);
  });

  it("a reworded passage still opens its chapter; a deleted chapter gives no place", async () => {
    const { m } = await seedBook();
    const one = await chapter(m, "<p>Something else now.</p>", "chapter", "One");
    const chapters = await db.chapters.toArray();
    expect(placeOfLink(chapters, { chapterId: one.id, quote: "a sentence no longer here" }, "6x9")).toMatchObject({ found: false, page: 1 });
    expect(placeOfLink(chapters, { chapterId: "gone", quote: "" }, "6x9")).toBeNull();
  });
});

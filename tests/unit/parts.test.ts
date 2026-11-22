import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { db } from "@/db/schema";
import { createChapter, moveChapter, movePartTo, moveChapterTo, saveChapter } from "@/lib/store";
import { chapterLabel, groupByPart, numberChapters, sortChapters } from "@/lib/chapters";
import { buildEpub, buildPreviewDocument } from "@/lib/epub";
import { chapter, seedBook } from "./helpers";

async function part(manuscriptId: string, title: string) {
  return createChapter(manuscriptId, "chapter", title, "", { isPart: true });
}

async function titles(manuscriptId: string) {
  return sortChapters(await db.chapters.where("manuscriptId").equals(manuscriptId).toArray()).map((c) => c.title);
}

describe("parts (optional divisions of the chapters section)", () => {
  it("a book without parts is one group, numbered as before", async () => {
    const { m } = await seedBook();
    await chapter(m, "", "chapter", "A");
    await chapter(m, "", "chapter", "B");
    const sorted = sortChapters(await db.chapters.toArray());
    expect(groupByPart(sorted)).toEqual([{ part: null, chapters: sorted }]);
    expect([...numberChapters(sorted).values()]).toEqual([1, 2]);
  });

  it("chapters belong to the part before them; parts and chapters are numbered separately", async () => {
    const { m } = await seedBook();
    await chapter(m, "", "chapter", "Prologue");
    const p1 = await part(m.id, "The Return");
    const a = await chapter(m, "", "chapter", "A");
    const p2 = await part(m.id, "Fire");
    const b = await chapter(m, "", "chapter", "B");
    const sorted = sortChapters(await db.chapters.toArray());
    expect(groupByPart(sorted).map((g) => [g.part?.title ?? null, g.chapters.map((c) => c.title)])).toEqual([
      [null, ["Prologue"]],
      ["The Return", ["A"]],
      ["Fire", ["B"]],
    ]);
    const numbers = numberChapters(sorted);
    expect([numbers.get(p1.id), numbers.get(a.id), numbers.get(p2.id), numbers.get(b.id)]).toEqual([1, 2, 2, 3]);
  });

  it("labels parts like chapters, without doubling a title that already says Part", async () => {
    const { m } = await seedBook();
    const named = await part(m.id, "The Return");
    const already = await part(m.id, "Part II");
    expect(chapterLabel(named, 1, "numbered-with-title")).toBe("Part 1: The Return");
    expect(chapterLabel(named, 1, "numbered")).toBe("Part 1");
    expect(chapterLabel(already, 2, "numbered-with-title")).toBe("Part II");
  });

  it("movePartTo moves a part with its chapters and never splits another part", async () => {
    const { m } = await seedBook();
    const p1 = await part(m.id, "P1");
    await chapter(m, "", "chapter", "a1");
    const p2 = await part(m.id, "P2");
    const b1 = await chapter(m, "", "chapter", "b1");
    await chapter(m, "", "chapter", "b2");
    await movePartTo(p2.id, p1.id);
    expect(await titles(m.id)).toEqual(["P2", "b1", "b2", "P1", "a1"]);
    // Dropped among P2's chapters, P1 lands after P2 instead of splitting it.
    await movePartTo(p1.id, b1.id);
    expect(await titles(m.id)).toEqual(["P2", "b1", "b2", "P1", "a1"]);
    await movePartTo(p1.id, p2.id);
    expect(await titles(m.id)).toEqual(["P1", "a1", "P2", "b1", "b2"]);
  });

  it("moving a part up or down passes the whole neighbouring part", async () => {
    const { m } = await seedBook();
    await part(m.id, "P1");
    await chapter(m, "", "chapter", "a1");
    const p2 = await part(m.id, "P2");
    await chapter(m, "", "chapter", "b1");
    await moveChapter(p2.id, "up");
    expect(await titles(m.id)).toEqual(["P2", "b1", "P1", "a1"]);
    await moveChapter(p2.id, "down");
    expect(await titles(m.id)).toEqual(["P1", "a1", "P2", "b1"]);
  });

  it("a chapter moved in front of a part joins the part before it", async () => {
    const { m } = await seedBook();
    await part(m.id, "P1");
    await chapter(m, "", "chapter", "a1");
    const p2 = await part(m.id, "P2");
    const b1 = await chapter(m, "", "chapter", "b1");
    await moveChapterTo(b1.id, "chapter", p2.id);
    const groups = groupByPart(sortChapters(await db.chapters.toArray()));
    expect(groups.map((g) => g.chapters.map((c) => c.title))).toEqual([["a1", "b1"], []]);
  });

  it("a chapter can be turned into a part and back", async () => {
    const { m } = await seedBook();
    const c = await chapter(m, "<p>An epigraph.</p>", "chapter", "Part I");
    await saveChapter(c.id, { isPart: true });
    expect((await db.chapters.get(c.id))!.isPart).toBe(true);
    await saveChapter(c.id, { isPart: false });
    expect(numberChapters(sortChapters(await db.chapters.toArray())).get(c.id)).toBe(1);
  });

  it("the epub gives each part its own page and nests its chapters in the contents", async () => {
    const { m } = await seedBook();
    await part(m.id, "The Return");
    await chapter(m, "<p>Hello.</p>", "chapter", "Home");
    const chapters = await db.chapters.toArray();
    const zip = await JSZip.loadAsync(await (await buildEpub(m, "Pen Name", chapters)).arrayBuffer());
    const nav = await zip.file("OEBPS/nav.xhtml")!.async("string");
    expect(nav).toMatch(/<li><a href="chapter-1\.xhtml">Part 1: The Return<\/a><ol><li><a href="chapter-2\.xhtml">Chapter 1: Home<\/a><\/li><\/ol><\/li>/);
    const partPage = await zip.file("OEBPS/chapter-1.xhtml")!.async("string");
    expect(partPage).toContain('epub:type="part"');
    expect(partPage).toContain('<span class="chapnum">Part 1</span>The Return');
    const preview = buildPreviewDocument(m, "Pen Name", chapters, m.format);
    expect(preview).toContain('<section class="part"');
  });
});

import { describe, expect, it } from "vitest";
import { db } from "@/db/schema";
import { createChapter, moveChapter, moveChapterTo } from "@/lib/store";
import { canMoveChapter, groupByPart, sortChapters } from "@/lib/chapters";
import { chapter, seedBook } from "./helpers";

async function sorted(manuscriptId: string) {
  return sortChapters(await db.chapters.where("manuscriptId").equals(manuscriptId).toArray());
}

describe("the chapter move arrows in the writing space", () => {
  it("swap with the neighbour shown in the menu even when two chapters share an order", async () => {
    const { m } = await seedBook();
    const a = await chapter(m, "", "chapter", "A");
    const b = await chapter(m, "", "chapter", "B");
    const c = await chapter(m, "", "chapter", "C");
    // Older data (imports, backups) can hold equal orders; the menu breaks ties by creation time.
    await db.chapters.update(a.id, { order: 0, createdAt: 1 });
    await db.chapters.update(b.id, { order: 0, createdAt: 2 });
    await db.chapters.update(c.id, { order: 0, createdAt: 3 });
    expect((await sorted(m.id)).map((x) => x.title)).toEqual(["A", "B", "C"]);
    await moveChapter(c.id, "up");
    expect((await sorted(m.id)).map((x) => x.title)).toEqual(["A", "C", "B"]);
    await moveChapter(a.id, "down");
    expect((await sorted(m.id)).map((x) => x.title)).toEqual(["C", "A", "B"]);
  });

  it("are unavailable at the ends of a section, and for a part with no neighbouring part", async () => {
    const { m } = await seedBook();
    const front = await chapter(m, "", "front", "Dedication");
    const lead = await chapter(m, "", "chapter", "Prologue");
    const p1 = await createChapter(m.id, "chapter", "P1", "", { isPart: true });
    const a1 = await chapter(m, "", "chapter", "a1");
    const all = await sorted(m.id);
    const find = (id: string) => all.find((x) => x.id === id)!;
    // The only front matter section has nowhere to go.
    expect(canMoveChapter(all, find(front.id), "up")).toBe(false);
    expect(canMoveChapter(all, find(front.id), "down")).toBe(false);
    expect(canMoveChapter(all, find(lead.id), "up")).toBe(false);
    expect(canMoveChapter(all, find(lead.id), "down")).toBe(true);
    expect(canMoveChapter(all, find(a1.id), "down")).toBe(false);
    // The only part moves past whole parts, so neither arrow would do anything.
    expect(canMoveChapter(all, find(p1.id), "up")).toBe(false);
    expect(canMoveChapter(all, find(p1.id), "down")).toBe(false);
  });

  it("whenever an arrow is available, it moves the chapter", async () => {
    const { m } = await seedBook();
    await chapter(m, "", "chapter", "Prologue");
    await createChapter(m.id, "chapter", "P1", "", { isPart: true });
    await chapter(m, "", "chapter", "a1");
    await createChapter(m.id, "chapter", "P2", "", { isPart: true });
    await chapter(m, "", "chapter", "b1");
    for (const direction of ["up", "down"] as const) {
      for (const c of await sorted(m.id)) {
        const before = (await sorted(m.id)).map((x) => x.id).join();
        const fresh = (await sorted(m.id)).find((x) => x.id === c.id)!;
        const can = canMoveChapter(await sorted(m.id), fresh, direction);
        await moveChapter(c.id, direction);
        const after = (await sorted(m.id)).map((x) => x.id).join();
        expect(after !== before, `${c.title} ${direction}`).toBe(can);
      }
    }
  });

  it("sending a part to the Scrap bin keeps its chapters in the book, in the part before", async () => {
    const { m } = await seedBook();
    await createChapter(m.id, "chapter", "P1", "", { isPart: true });
    await chapter(m, "", "chapter", "a1");
    const p2 = await createChapter(m.id, "chapter", "P2", "", { isPart: true });
    await chapter(m, "", "chapter", "b1");
    await moveChapterTo(p2.id, "scrap", null);
    const all = await sorted(m.id);
    expect(groupByPart(all).map((g) => [g.part?.title, g.chapters.map((c) => c.title)])).toEqual([["P1", ["a1", "b1"]]]);
    expect(all.find((c) => c.id === p2.id)?.kind).toBe("scrap");
  });
});

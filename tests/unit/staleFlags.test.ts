import { describe, expect, it } from "vitest";
import { db, newId, type AiSettings, type Manuscript, type Suggestion } from "@/db/schema";
import { categoryOf } from "@/lib/chapterSummary";
import { briefOrder } from "@/lib/chapterRefs";
import { runDevelopmentalReview } from "@/lib/developmentalReview";
import { changedSince } from "@/lib/staleFlags";
import { saveChapter } from "@/lib/store";
import { chapter, mockFetch, openAiReply, seedBook } from "./helpers";

const S: AiSettings = { provider: "openai", apiKey: "k", model: "m" };

/** A two-chapter book reviewed by the editors: the first editor raises a chapter flag and a whole-book flag, both naming chapter 2. */
async function reviewed() {
  const { m } = await seedBook();
  const alpha = await chapter(m, "<p>She left in 1998.</p>", "chapter", "Alpha");
  const beta = await chapter(m, "<p>She came home in 2004.</p>", "chapter", "Beta");
  let editor = 0;
  mockFetch((call) => {
    const prompt: string = call.body.messages.at(-1).content;
    if (prompt.startsWith("Summarise this chapter")) return openAiReply("A summary.");
    editor++;
    return openAiReply(
      editor === 1
        ? JSON.stringify([
            { chapter: 1, comment: "The departure here does not fit the return in [2]." },
            { chapter: 0, comment: "The stay is four years in [1] but six in [2]." },
          ])
        : "[]",
    );
  });
  await runDevelopmentalReview(m, S);
  const flags = (await db.suggestions.toArray()).sort((a, b) => a.createdAt - b.createdAt);
  return { m, alpha, beta, chapterFlag: flags[0], bookFlag: flags[1] };
}

async function changed(m: Manuscript, flag: Suggestion) {
  const ordered = briefOrder(await db.chapters.where("manuscriptId").equals(m.id).toArray());
  const fresh = (await db.suggestions.get(flag.id))!;
  return changedSince(fresh, ordered, categoryOf(m)).map((c) => c.title);
}

describe("flags whose chapters changed since the editors read them", () => {
  it("each flag keeps a fingerprint of the chapters it is about, and nothing is marked until they change", async () => {
    const { m, alpha, beta, chapterFlag, bookFlag } = await reviewed();
    expect(Object.keys(chapterFlag.textPrints ?? {}).sort()).toEqual([alpha.id, beta.id].sort());
    // A whole-book flag is about the chapters it names, not the section it is filed under.
    expect(Object.keys(bookFlag.textPrints ?? {}).sort()).toEqual([alpha.id, beta.id].sort());
    expect(await changed(m, chapterFlag)).toEqual([]);
    expect(await changed(m, bookFlag)).toEqual([]);
  });

  it("names the chapters that changed; only the flags about them are marked", async () => {
    const { m, alpha, beta, chapterFlag, bookFlag } = await reviewed();
    await saveChapter(beta.id, { content: "<p>She came home in 2002.</p>" });
    expect(await changed(m, chapterFlag)).toEqual(["Beta"]);
    expect(await changed(m, bookFlag)).toEqual(["Beta"]);

    // Renaming or changing the status is not a change to the text.
    await saveChapter(alpha.id, { title: "Alpha", status: "revised" });
    expect(await changed(m, chapterFlag)).toEqual(["Beta"]);
  });

  it("an older flag saved without fingerprints is compared with the summaries the editors read; the author's own flags never are", async () => {
    const { m, alpha, chapterFlag } = await reviewed();
    await db.suggestions.update(chapterFlag.id, { textPrints: undefined });
    expect(await changed(m, chapterFlag)).toEqual([]);
    await saveChapter(alpha.id, { content: "<p>She left in 1999.</p>" });
    expect(await changed(m, chapterFlag)).toEqual(["Alpha"]);

    const mine: Suggestion = { ...chapterFlag, id: newId(), source: "user", role: undefined, textPrints: undefined };
    await db.suggestions.add(mine);
    expect(await changed(m, mine)).toEqual([]);
  });
});

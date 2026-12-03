import { describe, expect, it } from "vitest";
import { db } from "@/db/schema";
import { genreById } from "@/lib/genres";
import { checkPenName, generatePenNames, handleFor, isWellKnownAuthor, nameStyleFor, namesFromPersonal, searchLinks, wellKnownMatch } from "@/lib/penNames";
import { createWorkspace, patchWorkspace } from "@/lib/store";

/** A repeatable stand-in for Math.random, so the tests see the same names every run. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe("genre-styled pen names", () => {
  it("each genre has a style of its own, and horror no longer shares fantasy's names", () => {
    expect(nameStyleFor(genreById("fantasy"))).toBe("epic");
    expect(nameStyleFor(genreById("horror"))).toBe("dark");
    expect(nameStyleFor(genreById("thriller"))).toBe("punchy");
    expect(nameStyleFor(genreById("business"))).toBe("professional");
    expect(nameStyleFor(undefined)).toBe("sleek");
    const fantasy = new Set(generatePenNames(genreById("fantasy"), 40, [], [], seeded(1)));
    const horror = generatePenNames(genreById("horror"), 40, [], [], seeded(1));
    expect(horror.filter((n) => fantasy.has(n))).toEqual([]);
  });

  it("uses the forms readers know (full names, initials, a middle initial), never repeats, and never suggests a well-known author", () => {
    const names = generatePenNames(genreById("thriller"), 60, [], [], seeded(7));
    expect(new Set(names).size).toBe(names.length);
    expect(names.some((n) => /^\p{L}+ \p{L}+$/u.test(n))).toBe(true);
    expect(names.some((n) => /^[A-Z]\. [A-Z]\. \p{L}+$/u.test(n))).toBe(true);
    expect(names.some((n) => /^\p{L}+ [A-Z]\. \p{L}+$/u.test(n))).toBe(true);
    expect(names.filter(isWellKnownAuthor)).toEqual([]);
    const again = generatePenNames(genreById("thriller"), 5, names.slice(0, 5), [], seeded(9));
    expect(again.filter((n) => names.slice(0, 5).includes(n))).toEqual([]);
  });

  it("the reasons steer them: gender-neutral first names, and short ones when the name must be easy", () => {
    const neutral = generatePenNames(genreById("romance"), 30, [], ["neutral"], seeded(3));
    const firsts = neutral.filter((n) => !/^[A-Z]\./.test(n)).map((n) => n.split(" ")[0]);
    expect(firsts.length).toBeGreaterThan(0);
    for (const first of firsts) expect("Alex Jordan Morgan Riley Casey Quinn Avery Rowan Sage Reese Emerson Ellis Hayden Sydney Taylor Jamie Robin Blake Drew Shay Kit Remy Jules Sasha Marlowe Sloane Finley Arden Lane Rory".split(" ")).toContain(first);
    const easy = generatePenNames(genreById("fantasy"), 20, [], ["simplify"], seeded(4));
    for (const name of easy) expect(name.split(" ").at(-1)!.length).toBeLessThanOrEqual(6);
  });
});

describe("pen names from the author's own names", () => {
  it("pairs them, makes initials, and finds names in their letters, but never hands back a name as typed", () => {
    const ideas = namesFromPersonal(["Rose", "Marlowe", "Ana Maria Costa"], 12, [], seeded(2));
    const names = ideas.map((i) => i.name);
    expect(names).not.toContain("Maria Costa");
    expect(names).not.toContain("Ana Maria");
    expect(ideas.some((i) => i.how.includes(" + "))).toBe(true);
    expect(ideas.some((i) => i.how.startsWith("initial"))).toBe(true);
    expect(ideas.some((i) => i.how === "hidden in the letters of your names")).toBe(true);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("checking a pen name before choosing it", () => {
  it("warns about well-known authors, even spelled a little differently", () => {
    expect(wellKnownMatch("Stephen King")).toBe("Stephen King");
    expect(wellKnownMatch("Steven King")).toBe("Stephen King");
    expect(wellKnownMatch("j.k. rowling")).toBe("J. K. Rowling");
    expect(wellKnownMatch("Laura Carter")).toBeUndefined();
    expect(checkPenName("Jon Grisham")[0]).toMatchObject({ level: "warn" });
  });

  it("checks length for a thumbnail, how easy it is to say and spell, and the author's other workspaces", () => {
    const short = checkPenName("Kate Cross", ["Kate Cross"]);
    expect(short.map((c) => c.level)).toEqual(["ok", "warn", "ok", "ok"]);
    const hard = checkPenName("Brzczkowski Quaxxonbergstein");
    expect(hard.find((c) => c.text.startsWith("Long"))?.level).toBe("warn");
    expect(hard.find((c) => c.text.startsWith("Harder"))?.text).toContain("a run of consonants");
    expect(checkPenName("Zoë Ash").some((c) => c.text.includes("accented"))).toBe(true);
  });

  it("gives search links the author opens themselves, with a handle made from the name", () => {
    expect(handleFor("Laura M. Carter")).toBe("lauramcarter");
    const links = searchLinks("Laura M. Carter");
    expect(links.map((l) => l.label)).toEqual(["Web", "Amazon books", "Goodreads", "Instagram @lauramcarter", "X @lauramcarter", "TikTok @lauramcarter", "lauramcarter.com"]);
    expect(links[0].url).toBe("https://www.google.com/search?q=%22Laura%20M.%20Carter%22+author");
  });

  it("the workshop's reasons, names and shortlist are kept with the workspace", async () => {
    const w = await createWorkspace("Ze Caetano");
    await patchWorkspace(w.id, { penNameWorkshop: { reasons: ["privacy"], personal: ["Rose"], shortlist: [{ name: "Rose Marlowe", note: "Grandma", addedAt: 1 }] } });
    expect((await db.workspaces.get(w.id))?.penNameWorkshop?.shortlist[0]).toMatchObject({ name: "Rose Marlowe", note: "Grandma" });
  });
});

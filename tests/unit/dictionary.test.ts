import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { Dictionary, editDistance, type DictionaryData } from "@/lib/dictionary";
import { lookupWord } from "@/lib/lookup";
// @ts-expect-error: a plain JavaScript build script, without type declarations.
import { DICTIONARY_FILE, ensureDictionary } from "../../scripts/build-dictionary.mjs";
import { json, mockFetch } from "./helpers";

let data: DictionaryData;
let dictionary: Dictionary;

beforeAll(() => {
  ensureDictionary();
  data = JSON.parse(readFileSync(DICTIONARY_FILE, "utf8"));
  dictionary = new Dictionary(data);
});

/** Serves the dictionary file as the app's own server would, and answers anything else with `other` (recording what was asked). */
function serveDictionary(other: (url: string) => Response = () => new Response("offline", { status: 503 })) {
  const asked: string[] = [];
  mockFetch((call) => {
    if (call.url.endsWith("dictionary/wordnet.json")) return json(data);
    asked.push(call.url);
    return other(call.url);
  });
  return asked;
}

describe("the offline dictionary made from WordNet", () => {
  it("has the whole of WordNet: about 147,000 words, each meaning with its definition and the words that share it", () => {
    expect(data.words.length).toBeGreaterThan(140000);
    const bank = dictionary.lookup("bank")!;
    const nouns = bank.meanings.find((m) => m.partOfSpeech === "noun")!.definitions;
    expect(nouns.some((d) => d.startsWith("sloping land"))).toBe(true);
    expect(nouns.some((d) => d.includes("financial institution"))).toBe(true);
    expect(bank.synonyms).toContain("depository financial institution");
    // Example sentences are left out of the definitions.
    expect(nouns.every((d) => !d.includes('"'))).toBe(true);
  });

  it("traces inflected and irregular forms back to the dictionary word", () => {
    const base = (w: string) => dictionary.lookup(w)?.word;
    expect([base("ran"), base("mice"), base("stories"), base("biggest"), base("walked"), base("happier"), base("Salvador's")]).toEqual([
      "run", "mouse", "story", "big", "walk", "happy", "salvador",
    ]);
    // A verb form shows the verb first; a comparison, the adjective.
    expect(dictionary.lookup("ran")!.meanings[0].partOfSpeech).toBe("verb");
    expect(dictionary.lookup("walked")!.meanings[0].partOfSpeech).toBe("verb");
    expect(dictionary.lookup("happier")!.meanings[0].partOfSpeech).toBe("adjective");
    expect(dictionary.lookup("bank")!.meanings[0].partOfSpeech).toBe("noun");
    // "running" is a noun and an adjective in its own right, and the verb "run" is added.
    expect(dictionary.lookup("running")!.meanings.map((m) => m.partOfSpeech)).toEqual(["noun", "adjective", "verb"]);
  });

  it("gives opposites and, for adjectives, the near-synonyms WordNet groups with them", () => {
    const happy = dictionary.lookup("happy")!;
    expect(happy.antonyms).toContain("unhappy");
    expect(happy.synonyms).toEqual(expect.arrayContaining(["glad", "felicitous"]));
    expect(dictionary.lookup("big")!.antonyms).toContain("small");
  });

  it("suggests the closest real words for a misspelling, most common first", () => {
    expect(dictionary.suggestions("recieve")[0]).toBe("receive");
    expect(dictionary.suggestions("definately")[0]).toBe("definitely");
    expect(dictionary.suggestions("beleive")[0]).toBe("believe");
    expect(editDistance("form", "from", 2)).toBe(1);
    expect(editDistance("cat", "elephant", 2)).toBe(3);
  });
});

describe("looking up a word", () => {
  it("works with no connection, and asks nothing of the online services", async () => {
    const asked = serveDictionary();
    const result = await lookupWord("ran", false);
    expect(result).toMatchObject({ word: "ran", base: "run", found: true, source: "offline" });
    expect(result.meanings.map((m) => m.partOfSpeech)).toContain("verb");
    expect(asked).toEqual([]);
  });

  it("a word WordNet has never asks the online services, even when online", async () => {
    const asked = serveDictionary();
    expect((await lookupWord("melancholy", true)).source).toBe("offline");
    expect(asked).toEqual([]);
  });

  it("a word WordNet lacks is asked of the online services when online", async () => {
    const asked = serveDictionary((url) =>
      url.includes("dictionaryapi")
        ? json([{ meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "a self-portrait photograph" }] }] }])
        : json([{ word: "self-portrait" }]),
    );
    const result = await lookupWord("selfie", true);
    expect(result).toMatchObject({ found: true, source: "online", meanings: [{ partOfSpeech: "noun", definitions: ["a self-portrait photograph"] }] });
    expect(asked.length).toBe(3);
  });

  it("a misspelling offline, or online when the services can't be reached, gets spelling suggestions instead of an error", async () => {
    serveDictionary();
    const offline = await lookupWord("recieve", false);
    expect(offline).toMatchObject({ found: false, source: "offline" });
    expect(offline.spellingSuggestions[0]).toBe("receive");
    const unreachable = await lookupWord("recieve", true);
    expect(unreachable.spellingSuggestions[0]).toBe("receive");
  });
});

import { describe, expect, it } from "vitest";
import { db, type AiSettings, type ResearchNote } from "@/db/schema";
import { hasFreshCard, refreshResearchCards } from "@/lib/researchCards";
import { describeUse, passagesOf, rankPassages, RESEARCH_BUDGET, researchFor, words } from "@/lib/researchRetrieval";
import { patchResearchNote } from "@/lib/store";
import { mockFetch, openAiReply } from "./helpers";

const S: AiSettings = { provider: "openai", apiKey: "k", model: "m" };

let made = 0;
function item(title: string, content: string, extra: Partial<ResearchNote> = {}): ResearchNote {
  made++;
  return { id: `r${made}`, manuscriptId: "m", kind: "note", title, content, url: "", shareWithGhostwriter: true, createdAt: made, updatedAt: made, ...extra };
}

/** Filler about nothing in particular, so the passages that matter have to be found among it. */
const filler = (n: number, topic: string) =>
  Array.from({ length: n }, (_, i) => `Paragraph ${i} about ${topic}: the weather was mild and the roads were quiet that season.`).join("\n\n");

describe("the words a passage is matched on", () => {
  it("sets accents and capitals aside, makes plurals singular and leaves out common words", () => {
    expect(words("São Salvador's markets and the CAPOEIRA rodas of 1998")).toEqual(["sao", "salvador", "market", "capoeira", "roda", "1998"]);
    expect(words("monasteries, boxes and glass")).toEqual(["monastery", "box", "glass"]);
  });

  it("splits an item along its headings into passages of about a thousand characters, labelled with the heading", () => {
    const passages = passagesOf(item("Camps", `# Training\n\n${filler(30, "training")}\n\n## Food\n\nRice and fish twice a day.`));
    expect(passages.length).toBeGreaterThan(2);
    for (const p of passages) expect(p.text.length).toBeLessThan(1700);
    expect(passages.at(-1)).toMatchObject({ label: "Camps · Food", text: "Rice and fish twice a day." });
  });
});

describe("the research the Ghostwriter reads with a request", () => {
  it("finds a passage deep inside a long item, far past where the old 4,000-character cut stopped", () => {
    const long = item("Muay Thai camps", `${filler(80, "the season")}\n\n## Diet\n\nFighters ate khao tom, a rice soup, before the morning run.\n\n${filler(40, "the season")}`);
    expect(long.content.indexOf("khao tom")).toBeGreaterThan(4000);
    const { text, used } = researchFor([long], "What would the fighters at the camp eat for breakfast? Mention the rice soup.");
    expect(text).toContain("Fighters ate khao tom, a rice soup");
    // Only the passage about food: "camp" is in the item's title, which every passage shares, so it picks none out.
    expect(used).toEqual([{ noteId: long.id, title: "Muay Thai camps", passages: 1 }]);
  });

  it("the newest item is reached even behind several long ones, and the total stays within the budget", () => {
    const old = [1, 2, 3, 4].map((n) => item(`Old notes ${n}`, filler(120, `harbour ${n}`)));
    const newest = item("Monastery", "Monks at Wat Pa Nanachat rise at 3am and walk barefoot for alms.");
    const { text, used } = researchFor([...old, newest], "Write the scene where Zé joins the monks on the alms walk at Wat Pa Nanachat.");
    expect(text).toContain("Monks at Wat Pa Nanachat rise at 3am");
    expect(text.length).toBeLessThanOrEqual(RESEARCH_BUDGET + 200);
    expect(used.find((u) => u.noteId === newest.id)?.passages).toBe(1);
  });

  it("every shared, kept item has a card (its summary card when written); drafts and hidden items are left out", () => {
    const carded = item("Capoeira", "Long text about capoeira.", { card: { text: "Covers capoeira's history in Bahia and its music.", sourceHash: "x", createdAt: 0 } });
    const plain = item("Ferries", "# Ferries\n\nThe ferry to Itaparica takes forty minutes.");
    const draft = item("Draft", "A draft report.", { status: "draft" });
    const hidden = item("Hidden", "Private notes.", { shareWithGhostwriter: false });
    const { text } = researchFor([carded, plain, draft, hidden], "anything");
    expect(text).toContain("- [note] Capoeira: Covers capoeira's history in Bahia and its music.");
    expect(text).toContain("- [note] Ferries: The ferry to Itaparica takes forty minutes.");
    expect(text).not.toContain("A draft report.");
    expect(text).not.toContain("Private notes.");
    expect(researchFor([draft, hidden], "anything").text).toBe("");
  });

  it("a request that matches nothing still gets the cards, and says so", () => {
    const a = item("Ferries", "The ferry to Itaparica takes forty minutes.");
    expect(rankPassages(passagesOf(a), "Continue in my voice.")).toEqual([]);
    const { used } = researchFor([a], "Continue in my voice.");
    expect(describeUse(used)).toBe("Used research: the summary of 1 item (no passage matched this request)");
    expect(describeUse([{ noteId: "1", title: "Camps", passages: 2 }, { noteId: "2", title: "Ferries", passages: 0 }])).toBe(
      "Used research: Camps (2 passages) · summaries of 2 items",
    );
  });
});

describe("summary cards", () => {
  it("are written once per kept, shared item, and again only after its text changes", async () => {
    const note = item("Camps", `# Camps\n\n${filler(400, "camp life")}`);
    const draft = item("Draft", "Not kept yet.", { status: "draft" });
    await db.researchNotes.bulkAdd([note, draft]);

    let calls = mockFetch(openAiReply("Covers daily life in Thai fight camps."), openAiReply("unused"));
    await refreshResearchCards(S, [note, draft]);
    expect(calls).toHaveLength(1);
    // A long item is sent as its headings and excerpts from across it, not whole.
    const sent: string = calls[0].body.messages.at(-1).content;
    expect(sent).toContain("HEADINGS:\n# Camps");
    expect(sent.length).toBeLessThan(17000);
    const saved = (await db.researchNotes.get(note.id))!;
    expect(saved.card?.text).toBe("Covers daily life in Thai fight camps.");
    expect(hasFreshCard(saved)).toBe(true);

    calls = mockFetch(openAiReply("unused"));
    await refreshResearchCards(S, [saved]);
    expect(calls).toHaveLength(0);

    await patchResearchNote(note.id, { content: "Rewritten: the camps in Chiang Mai." });
    const changed = (await db.researchNotes.get(note.id))!;
    expect(hasFreshCard(changed)).toBe(false);
    calls = mockFetch(openAiReply("Covers the Chiang Mai camps."));
    await refreshResearchCards(S, [changed]);
    expect((await db.researchNotes.get(note.id))?.card?.text).toBe("Covers the Chiang Mai camps.");
  });
});

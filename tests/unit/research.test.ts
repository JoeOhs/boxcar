import { describe, expect, it } from "vitest";
import { db, type AiSettings } from "@/db/schema";
import { readPlainText } from "@/lib/documents";
import { RESEARCH_ACCEPT, IMPORT_ACCEPT } from "@/lib/importFormats";
import { textOfPdf } from "@/lib/pdfRead";
import { blocksToPdf, wrapText } from "@/lib/pdfWrite";
import { discardResearch, importResearchFile, isKept, keepResearch, researchContext, researchFile } from "@/lib/research";
import { askResearcher, research, startResearch } from "@/lib/researcher";
import { researchIdFromHash, researchWindowUrl } from "@/lib/researchWindow";
import { deleteResearchNote } from "@/lib/store";
import { json, mockFetch, openAiReply, seedBook } from "./helpers";

const S: AiSettings = { provider: "openai", apiKey: "k", model: "m" };

/** Opens a PDF with pdf.js's Node build and reads it back with the app's own text reader. */
async function readBack(blob: Blob): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  try {
    return await textOfPdf(doc);
  } finally {
    await task.destroy();
  }
}

describe("Researcher reports wait as drafts until the author keeps them", () => {
  it("opens as a draft while it researches, then keeps or discards; only kept items reach the Ghostwriter", async () => {
    const { m } = await seedBook();
    mockFetch(openAiReply("# Forging\n\nSmiths folded the steel."));
    const { note, done } = await startResearch(S, m, "  medieval swords ");
    expect(note.status).toBe("researching");
    expect((await db.researchNotes.get(note.id))?.topic).toBe("medieval swords");
    await done;

    const draft = (await db.researchNotes.get(note.id))!;
    expect(draft).toMatchObject({ status: "draft", content: "# Forging\n\nSmiths folded the steel.", title: "Research: medieval swords" });
    expect(isKept(draft)).toBe(false);
    expect(researchContext([draft])).toBe("");

    await keepResearch(note.id, "pdf");
    const kept = (await db.researchNotes.get(note.id))!;
    expect([kept.status, kept.format, isKept(kept)]).toEqual([undefined, "pdf", true]);
    expect(researchContext([kept])).toContain("Smiths folded the steel.");

    await discardResearch(note.id);
    expect(await db.researchNotes.get(note.id)).toBeUndefined();
  });

  it("a report that fails keeps the reason on the draft, and trying again fills it in", async () => {
    const { m } = await seedBook();
    mockFetch(json({ error: { message: "rate limited" } }, 429));
    const { note, done } = await startResearch(S, m, "tides");
    await done;
    const failed = (await db.researchNotes.get(note.id))!;
    expect(failed.status).toBe("draft");
    expect(failed.error).toBeTruthy();

    mockFetch(openAiReply("Spring tides follow the new and full moon."));
    await research(S, m, note.id, "tides");
    const filled = (await db.researchNotes.get(note.id))!;
    expect([filled.status, filled.error, filled.content]).toEqual(["draft", undefined, "Spring tides follow the new and full moon."]);
  });
});

describe("talking with the Researcher about a research item", () => {
  it("reads the item, the passage asked about and the conversation so far; deleting the item deletes the talk", async () => {
    const { m } = await seedBook();
    mockFetch(openAiReply("## Swords\n\nThe longsword appears around 1350."));
    const { note, done } = await startResearch(S, m, "swords");
    await done;
    const item = (await db.researchNotes.get(note.id))!;

    let calls = mockFetch(openAiReply("Yes: the longsword spread from about 1350."));
    await askResearcher(S, m, item, "Is this date right?", "The longsword appears around 1350.");
    const first = calls[0].body.messages;
    expect(first[1].content).toContain('THE RESEARCH ITEM "Research: swords"');
    expect(first[1].content).toContain("The longsword appears around 1350.");
    expect(first.at(-1).content).toBe('About this passage:\n"""The longsword appears around 1350."""\n\nIs this date right?');

    calls = mockFetch(openAiReply("Bastard swords, war swords and greatswords."));
    await askResearcher(S, m, item, "What else were they called?");
    const second = calls[0].body.messages;
    // The earlier question (with its passage) and answer come before the new question.
    expect(second.at(-3).content).toContain('"""The longsword appears around 1350."""');
    expect(second.at(-2)).toMatchObject({ role: "assistant", content: "Yes: the longsword spread from about 1350." });
    expect(second.at(-1).content).toBe("What else were they called?");

    const talk = (await db.agentMessages.toArray()).filter((x) => x.researchId === note.id).sort((x, y) => x.createdAt - y.createdAt);
    expect(talk.map((x) => [x.from, x.role, x.quote ?? ""])).toEqual([
      ["user", "researcher", "The longsword appears around 1350."],
      ["agent", "researcher", ""],
      ["user", "researcher", ""],
      ["agent", "researcher", ""],
    ]);
    await deleteResearchNote(note.id);
    expect((await db.agentMessages.toArray()).filter((x) => x.researchId === note.id)).toHaveLength(0);
  });
});

describe("research files", () => {
  it("the research file picker takes PDFs; the manuscript importer is unchanged", () => {
    expect(RESEARCH_ACCEPT.split(",")).toContain(".pdf");
    expect(IMPORT_ACCEPT.split(",")).not.toContain(".pdf");
  });

  it("a kept report saves as a PDF that reads back as the same text, accents and curly quotes included", async () => {
    const { m } = await seedBook();
    const long = Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ");
    const note = {
      id: "r1", manuscriptId: m.id, kind: "note" as const, title: "Salvador, 1998", url: "", shareWithGhostwriter: true,
      content: `# The city\n\nZé walked past the “Pelourinho” — São Salvador’s old centre.\n\n- Capoeira rodas\n- Acarajé stalls\n\n${long}`,
      createdAt: 0, updatedAt: 0, format: "pdf" as const,
    };
    const { blob, name } = researchFile(note);
    expect(name).toBe("Salvador,-1998.pdf");
    const text = await readBack(blob);
    expect(text).toContain("Salvador, 1998");
    expect(text).toContain("Zé walked past the “Pelourinho” — São Salvador’s old centre.");
    expect(text).toContain("• Capoeira rodas");
    expect(text).toContain("word0 word1");
    expect(text).toContain("word399");
    expect(researchFile({ ...note, format: "md" }).name).toBe("Salvador,-1998.md");
  });

  it("long lines wrap within the page, and a long report runs onto more pages", async () => {
    for (const line of wrapText("A ".repeat(400), 468, 11)) expect(line.length).toBeLessThan(120);
    const blocks = readPlainText(Array.from({ length: 120 }, (_, i) => `Paragraph ${i} of the report.`).join("\n\n"), true);
    const pdf = await blocksToPdf("Long", blocks).text();
    expect(Number(/\/Count (\d+)/.exec(pdf)?.[1])).toBeGreaterThan(1);
  });

  it("imports a PDF's text into the research repository", async () => {
    const { m } = await seedBook();
    const pdf = blocksToPdf("Field notes", readPlainText("Monks rise at four.\n\nThey eat once a day.", true));
    const file = new File([await pdf.arrayBuffer()], "field-notes.pdf", { type: "application/pdf" });
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    // In the app pdf.js is loaded by pdfRead itself; here its Node build is put in its place.
    const { vi } = await import("vitest");
    vi.doMock("pdfjs-dist", () => pdfjs);
    try {
      const note = await importResearchFile(m.id, file);
      expect(note).toMatchObject({ kind: "file", title: "field notes", fileName: "field-notes.pdf", format: "pdf" });
      // A short PDF keeps its paragraphs apart too.
      expect(note.content).toBe("Field notes"+String.fromCharCode(10,10)+"Monks rise at four."+String.fromCharCode(10,10)+"They eat once a day.");
    } finally {
      vi.doUnmock("pdfjs-dist");
    }
  });
});

describe("research windows", () => {
  it("an item's window is the app's address with #research=<id>", () => {
    const url = researchWindowUrl("a b", { origin: "app://local", pathname: "/", search: "" });
    expect(url).toBe("app://local/#research=a%20b");
    expect(researchIdFromHash(new URL(url).hash)).toBe("a b");
    expect(researchIdFromHash("")).toBeNull();
    expect(researchIdFromHash("#other")).toBeNull();
  });
});

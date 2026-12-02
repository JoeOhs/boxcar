import { db, newId, type AgentMessage, type AiSettings, type Manuscript, type ResearchNote } from "@/db/schema";
import { askAi, ROLE_PROMPT, type ChatTurn } from "./ai";
import { genreById, genreContext } from "./genres";
import { createResearchNote } from "./store";
import { htmlToText } from "./text";

/**
 * The Researcher agent: the author names a topic and the agent writes a research report for
 * this book. The report waits as a draft, opened in its own window, where the author reads it,
 * talks it over with the Researcher, and keeps it in the research repository or discards it.
 */

/** Most of a research item given to the Researcher in a conversation about it, in characters. */
export const RESEARCH_CHAT_CHARACTERS = 60000;

/** What the Researcher knows about the book: title, genre, description and the opening, for tone and subject. */
async function bookBrief(manuscript: Manuscript): Promise<string> {
  const chapters = await db.chapters.where("manuscriptId").equals(manuscript.id).toArray();
  const opening = chapters
    .filter((c) => c.kind !== "scrap" && !c.isPart)
    .sort((a, b) => a.order - b.order)
    .slice(0, 3)
    .map((chapter) => htmlToText(chapter.content).slice(0, 400))
    .filter(Boolean)
    .join("\n\n");
  return [
    `The book is "${manuscript.title}".`,
    genreContext(genreById(manuscript.genre)),
    manuscript.description.trim() ? `The book is about: ${manuscript.description.trim()}` : "",
    opening ? `The opening of the book, for tone and subject:\n${opening}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Asks the Researcher for a report on a topic. Returns its text (Markdown). */
export async function writeResearchReport(settings: AiSettings, manuscript: Manuscript, topic: string): Promise<string> {
  const subject = topic.trim();
  if (!subject) throw new Error("Name a topic for the Researcher first.");
  const prompt =
    `Research this topic for the book: ${subject}\n\n${await bookBrief(manuscript)}\n\n` +
    `Write thorough, well-organised research notes for the author in Markdown, under clear headings. ` +
    `Include the facts, names, dates, places, vocabulary and concrete details a novelist would need, and say where a claim is uncertain. ` +
    `Do not write the book itself and do not invent sources. Keep the notes ready to read and reuse.`;
  const reply = (await askAi(settings, ROLE_PROMPT.researcher, [{ role: "user", content: prompt }])).trim();
  if (!reply) throw new Error("The Researcher sent back an empty report. Try again.");
  return reply;
}

/**
 * Starts the Researcher on a topic. The report is saved at once as a draft that is still being
 * researched, so its window can open straight away and show the work arriving; `done` settles
 * when the report (or the reason it failed) is saved on the draft.
 */
export async function startResearch(
  settings: AiSettings,
  manuscript: Manuscript,
  topic: string,
  id?: string,
): Promise<{ note: ResearchNote; done: Promise<void> }> {
  const subject = topic.trim();
  if (!subject) throw new Error("Name a topic for the Researcher first.");
  const note = await createResearchNote(manuscript.id, "note", `Research: ${subject.slice(0, 80)}`, "", "", id);
  await db.researchNotes.update(note.id, { status: "researching", topic: subject });
  return { note: { ...note, status: "researching", topic: subject }, done: research(settings, manuscript, note.id, subject) };
}

/** Writes the report onto a draft; used by startResearch and by "Try again" in the report's window. */
export async function research(settings: AiSettings, manuscript: Manuscript, noteId: string, topic: string): Promise<void> {
  await db.researchNotes.update(noteId, { status: "researching", error: undefined, updatedAt: Date.now() });
  try {
    const content = await writeResearchReport(settings, manuscript, topic);
    await db.researchNotes.update(noteId, { status: "draft", content, updatedAt: Date.now() });
  } catch (e) {
    const error = e instanceof Error ? e.message : "The Researcher could not finish.";
    await db.researchNotes.update(noteId, { status: "draft", error, updatedAt: Date.now() });
  }
}

/** The conversation with the Researcher about one research item, oldest first. */
export async function researchConversation(researchId: string): Promise<AgentMessage[]> {
  const rows = await db.agentMessages.filter((m) => m.researchId === researchId).toArray();
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Asks the Researcher about a research item, optionally about a passage the author selected in
 * it. The Researcher reads the item (up to RESEARCH_CHAT_CHARACTERS), the book's brief and the
 * conversation so far. The question and the answer are saved together once the answer is back.
 */
export async function askResearcher(
  settings: AiSettings,
  manuscript: Manuscript,
  note: ResearchNote,
  question: string,
  quote = "",
): Promise<AgentMessage> {
  const text = question.trim();
  if (!text) throw new Error("Write a question for the Researcher first.");
  const passage = quote.trim();
  const history = await researchConversation(note.id);

  const item =
    `THE RESEARCH ITEM "${note.title}" (${note.kind === "file" ? `imported file${note.fileName ? ` ${note.fileName}` : ""}` : note.kind})` +
    `${note.url ? `, from ${note.url}` : ""}:\n${note.content.slice(0, RESEARCH_CHAT_CHARACTERS) || "(empty)"}`;
  const turns: ChatTurn[] = [
    { role: "user", content: `${await bookBrief(manuscript)}\n\n${item}` },
    { role: "assistant", content: "I have read the research item and the book's brief. What would you like to know?" },
    ...history.map((m): ChatTurn => ({
      role: m.from === "user" ? "user" : "assistant",
      content: m.from === "user" && m.quote ? `About this passage:\n"""${m.quote}"""\n\n${m.text}` : m.text,
    })),
    { role: "user", content: passage ? `About this passage:\n"""${passage}"""\n\n${text}` : text },
  ];
  const system =
    `${ROLE_PROMPT.researcher}\n\nYou are talking with the author about a research item kept for their book. ` +
    `Answer from the item and what you know, and say plainly when you are unsure or the item may be wrong. ` +
    `When the author asks you to expand, correct or rewrite part of it, write the new text in Markdown, ready to add to the item.`;
  const reply = (await askAi(settings, system, turns)).trim();
  if (!reply) throw new Error("The Researcher sent back an empty answer. Try again.");

  // Always after the last message, so the conversation keeps its order even within one millisecond.
  const now = Math.max(Date.now(), (history[history.length - 1]?.createdAt ?? 0) + 1);
  const asked: AgentMessage = {
    id: newId(), manuscriptId: manuscript.id, role: "researcher", from: "user", text, researchId: note.id, createdAt: now,
    ...(passage ? { quote: passage } : {}),
  };
  const answer: AgentMessage = { id: newId(), manuscriptId: manuscript.id, role: "researcher", from: "agent", text: reply, researchId: note.id, createdAt: now + 1 };
  await db.agentMessages.bulkAdd([asked, answer]);
  return answer;
}

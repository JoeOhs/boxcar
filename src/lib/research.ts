import { db, type Id, type ResearchNote } from "@/db/schema";
import { documentToText, extensionOf, readDocument, readPlainText, titleFromFileName } from "./documents";
import { downloadBlob, fileSafeName } from "./download";
import { blocksToPdf } from "./pdfWrite";
import { researchFor } from "./researchRetrieval";
import { createResearchNote, deleteResearchNote } from "./store";

/** True for an item in the repository proper: not a Researcher report still being written or waiting to be kept. */
export function isKept(note: ResearchNote): boolean {
  return !note.status;
}

/**
 * The research the Ghostwriter may read with a request about `query`: a summary card of every
 * kept item the author has left shared, and the passages that bear on the request
 * (`researchFor` in researchRetrieval.ts). Drafts are never read.
 */
export function researchContext(notes: ResearchNote[], query = ""): string {
  return researchFor(notes, query).text;
}

/** Reads a file the author chooses (a PDF too) and keeps its text as a research item. */
export async function importResearchFile(manuscriptId: Id, file: File, id?: Id): Promise<ResearchNote> {
  const pdf = extensionOf(file.name) === ".pdf";
  const text = pdf
    ? await (await import("./pdfRead")).pdfToText(await file.arrayBuffer())
    : documentToText(await readDocument(file)).trim();
  if (!text) throw new Error("That file has no text to add to the research.");
  const note = await createResearchNote(manuscriptId, "file", titleFromFileName(file.name), text, "", id);
  const extra = { fileName: file.name, format: pdf ? ("pdf" as const) : ("md" as const) };
  await db.researchNotes.update(note.id, extra);
  return { ...note, ...extra };
}

/** Keeps a Researcher report in the repository, saved to the drive in the format chosen. */
export async function keepResearch(id: Id, format: "md" | "pdf"): Promise<void> {
  await db.researchNotes.update(id, { status: undefined, error: undefined, format, updatedAt: Date.now() });
}

/** Throws away a Researcher report the author doesn't want, with its conversation. */
export async function discardResearch(id: Id): Promise<void> {
  await deleteResearchNote(id);
}

/** A research item as Markdown: its title as a heading, its web address if it has one, then its text. */
export function researchMarkdown(note: ResearchNote): string {
  const body = note.content.trim();
  const head = /^#\s/.test(body) ? "" : `# ${note.title}\n\n`;
  return `${head}${note.url ? `Source: ${note.url}\n\n` : ""}${body}\n`;
}

/** A research item as a file in its format: Markdown, or a PDF laid out from the same text. */
export function researchFile(note: ResearchNote, format = note.format ?? "md"): { blob: Blob; name: string } {
  const base = fileSafeName(note.title || "research");
  if (format === "pdf") {
    const body = `${note.url ? `Source: ${note.url}\n\n` : ""}${note.content}`;
    return { blob: blocksToPdf(note.title || "Research", readPlainText(body, true)), name: `${base}.pdf` };
  }
  return { blob: new Blob([researchMarkdown(note)], { type: "text/markdown" }), name: `${base}.md` };
}

/** Saves a research item to the local drive, in its format. */
export function saveResearchToDrive(note: ResearchNote, format = note.format ?? "md"): void {
  const { blob, name } = researchFile(note, format);
  downloadBlob(blob, name);
}

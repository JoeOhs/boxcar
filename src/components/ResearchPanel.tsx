import { useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { BookOpen, ExternalLink, FileUp, Link as LinkIcon, Plus, Sparkles, Trash2 } from "lucide-react";
import { db, newId, type Id, type ResearchNote } from "@/db/schema";
import { aiReachable, useAiSettings } from "@/lib/ai";
import { RESEARCH_ACCEPT } from "@/lib/importFormats";
import { useOnline, useResearchNotes } from "@/lib/hooks";
import { startResearch } from "@/lib/researcher";
import { useResearchCards } from "@/lib/researchCards";
import { openResearchWindow } from "@/lib/researchWindow";
import { createResearchNote, deleteResearchNote } from "@/lib/store";
import { importResearchFile } from "@/lib/research";
import { cn } from "@/lib/utils";
import { useApp } from "@/state/AppState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const KIND_ICON = { note: BookOpen, link: LinkIcon, file: FileUp } as const;

const BLOCKED = "The window was blocked. Allow pop-ups for Boxcar, then click the item to open it.";

/**
 * The research repository, kept beside the writing desk: notes, web links and imported files
 * (PDFs too) about the book. Each item opens in its own window, with the Researcher to talk to.
 * Items marked for the Ghostwriter are given to it as background.
 */
export function ResearchPanel({ manuscriptId }: { manuscriptId: Id }) {
  const notes = useResearchNotes(manuscriptId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const manuscript = useLiveQuery(() => db.manuscripts.get(manuscriptId), [manuscriptId]);
  const ai = useAiSettings();
  const online = useOnline();
  const { navigate } = useApp();
  const [topic, setTopic] = useState("");
  const [researchError, setResearchError] = useState<string | null>(null);
  // A kept or imported item gets its summary card for the Ghostwriter in the background.
  useResearchCards(notes, ai, aiReachable(ai, online));
  const drafts = (notes ?? []).filter((n) => n.status);
  const kept = (notes ?? []).filter((n) => !n.status);

  // A file just added whose window could not open by itself: named in a note and marked in the list.
  const [added, setAdded] = useState<{ id: Id; title: string } | null>(null);

  /** Opens an item's window; for a new item, before it is made (see openResearchWindow). */
  function open(id: Id): Window | null {
    const opened = openResearchWindow(id);
    setError(opened ? null : BLOCKED);
    setAdded(null);
    return opened;
  }

  async function research() {
    if (!ai || !manuscript || !topic.trim()) return;
    setResearchError(null);
    // The report's window opens at once and shows the Researcher at work; the report is a draft until kept.
    const id = newId();
    const opened = open(id);
    try {
      await startResearch(ai, manuscript, topic, id);
      setTopic("");
    } catch (e) {
      opened?.close();
      setResearchError(e instanceof Error ? e.message : "The Researcher could not start.");
    }
  }

  async function addItem(kind: "note" | "link") {
    const id = newId();
    open(id);
    await createResearchNote(manuscriptId, kind, kind === "link" ? "New link" : "New note", "", "", id);
  }

  async function addFile(file: File) {
    setBusy(true);
    setError(null);
    setAdded(null);
    // The window is tried while the file is read. Choosing a file is not a click, so a browser
    // may refuse it; that is not a failure: the item is added and marked, ready to click.
    const id = newId();
    const opened = openResearchWindow(id);
    try {
      const note = await importResearchFile(manuscriptId, file, id);
      if (!opened) setAdded({ id, title: note.title });
    } catch (e) {
      opened?.close();
      setError(e instanceof Error ? e.message : "That file could not be read.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove(note: ResearchNote) {
    if (!window.confirm(`Delete "${note.title || "this research"}"?`)) return;
    await deleteResearchNote(note.id);
  }

  const row = (note: ResearchNote) => {
    const Icon = KIND_ICON[note.kind];
    return (
      <li key={note.id} className={cn("group flex items-center gap-1 rounded-md", added?.id === note.id && "bg-primary/10 ring-1 ring-primary/40")}>
        <button
          onClick={() => open(note.id)}
          title="Open in its own window"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent/50"
        >
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{note.title || "Untitled"}</span>
          {note.status === "researching" ? (
            <Badge variant="warning" className="animate-pulse">Researching</Badge>
          ) : note.status === "draft" ? (
            <Badge variant="warning">{note.error ? "Failed" : "Draft"}</Badge>
          ) : note.format === "pdf" ? (
            <span className="text-[10px] uppercase text-muted-foreground">pdf</span>
          ) : null}
          {note.status ? null : (
            <span
              title={note.shareWithGhostwriter ? "The Ghostwriter can read this" : "Hidden from the Ghostwriter"}
              className={cn("size-2 shrink-0 rounded-full", note.shareWithGhostwriter ? "bg-primary" : "bg-muted-foreground/40")}
            />
          )}
          <ExternalLink className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
        </button>
        {note.status === "researching" ? null : (
          <button
            title="Delete"
            aria-label={`Delete ${note.title || "this research"}`}
            className="rounded p-1 text-muted-foreground opacity-0 hover:text-foreground group-hover:opacity-100 focus:opacity-100"
            onClick={() => void remove(note)}
          >
            <Trash2 className="size-3.5" />
          </button>
        )}
      </li>
    );
  };

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-border" aria-label="Research">
      <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-2">
        <h2 className="font-serif text-sm font-semibold">Research</h2>
        <span className="text-xs text-muted-foreground">{kept.length} items</span>
      </div>
      <div className="flex shrink-0 flex-wrap gap-1 border-b border-border px-3 py-2">
        <Button size="sm" variant="outline" onClick={() => void addItem("note")}>
          <Plus /> Note
        </Button>
        <Button size="sm" variant="outline" onClick={() => void addItem("link")}>
          <LinkIcon /> Link
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
          <FileUp /> {busy ? "Reading..." : "File"}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept={RESEARCH_ACCEPT}
          aria-label="Choose a research file"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void addFile(file);
          }}
        />
      </div>
      <div className="shrink-0 space-y-2 border-b border-border bg-muted/30 px-3 py-3">
        <p className="flex items-center gap-1.5 text-xs font-medium">
          <Sparkles className="size-3.5" /> Researcher
        </p>
        <p className="text-xs text-muted-foreground">
          Name a topic. The Researcher's report opens in its own window, where you can talk it over, then keep it as .md or .pdf, or discard it.
        </p>
        <Textarea
          value={topic}
          rows={2}
          hint="e.g. How did blacksmiths forge swords in 14th-century England?"
          aria-label="What should the Researcher look into?"
          onChange={(e) => setTopic(e.target.value)}
          disabled={!ai}
        />
        {ai === null ? (
          <p className="text-xs text-muted-foreground">
            The Researcher uses your own AI key.{" "}
            <button className="underline" onClick={() => navigate("settings")}>
              Add it in Settings
            </button>
            .
          </p>
        ) : null}
        {!aiReachable(ai, online) ? <p className="text-xs text-muted-foreground">Offline: research needs a connection.</p> : null}
        <Button
          size="sm"
          className="w-full"
          disabled={!ai || !manuscript || !topic.trim() || !aiReachable(ai, online)}
          onClick={() => void research()}
        >
          <Sparkles /> Research this topic
        </Button>
        {researchError ? <p className="text-xs text-destructive">{researchError}</p> : null}
      </div>
      {error ? <p className="px-4 pt-2 text-xs text-destructive">{error}</p> : null}
      {added ? (
        <p className="px-4 pt-2 text-xs text-muted-foreground">
          Added “{added.title}”. Click it below to open it with the Researcher.
        </p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {drafts.length > 0 ? (
          <div className="border-b border-border p-2">
            <p className="px-2 pb-1 text-[11px] uppercase tracking-wide text-muted-foreground">Reports waiting for you</p>
            <ul className="space-y-0.5">{drafts.map(row)}</ul>
          </div>
        ) : null}
        {notes === undefined ? null : kept.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            Keep the facts, places, quotes and links you need while you write. Add a note, a link, or a file (.pdf, .txt, .md, .html, .docx or .epub).
          </p>
        ) : (
          <ul className="space-y-0.5 p-2">{kept.map(row)}</ul>
        )}
      </div>
    </aside>
  );
}

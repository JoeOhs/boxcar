import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { BookOpen, Check, Download, FileText, MessageSquare, PenLine, Plus, Quote, RotateCcw, Send, Sparkles, Trash2, X } from "lucide-react";
import { db, getSetting, type Id, type ResearchNote } from "@/db/schema";
import { aiReachable, useAiSettings } from "@/lib/ai";
import { readPlainText } from "@/lib/documents";
import { useOnline } from "@/lib/hooks";
import { discardResearch, keepResearch, saveResearchToDrive } from "@/lib/research";
import { askResearcher, research } from "@/lib/researcher";
import { deleteResearchNote, patchResearchNote } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const FORMAT_LABEL = { md: "Markdown (.md)", pdf: "PDF (.pdf)" } as const;

/** Markdown text laid out for reading: headings, paragraphs, lists, quotes. The HTML is built from escaped text. */
function Rendered({ text, className }: { text: string; className?: string }) {
  const blocks = readPlainText(text, true);
  return (
    <div className={cn("space-y-3", className)}>
      {blocks.map((block, i) => {
        if (block.type === "heading") {
          const size = block.level === 1 ? "text-2xl" : block.level === 2 ? "text-xl" : "text-lg";
          return (
            <h3 key={i} className={cn("pt-2 font-serif font-semibold", size)}>
              {block.text}
            </h3>
          );
        }
        if (block.type === "break") return <p key={i} className="text-center text-muted-foreground">* * *</p>;
        if (block.type === "quote") {
          return <blockquote key={i} className="border-l-2 border-border pl-3 italic" dangerouslySetInnerHTML={{ __html: block.html }} />;
        }
        return (
          <p
            key={i}
            className={block.list !== undefined ? "-mt-1.5" : undefined}
            style={block.list !== undefined ? { paddingLeft: `${0.75 + block.list * 1.25}rem` } : undefined}
            dangerouslySetInnerHTML={{ __html: block.html }}
          />
        );
      })}
    </div>
  );
}

/**
 * A research item in its own window: the item to read (or edit) on the left, and on the right a
 * conversation with the Researcher about it. Selecting text in the item offers "Ask about this",
 * which puts the passage into the question. A Researcher report arrives here as a draft, to be
 * kept in the research repository (as Markdown or a PDF) or discarded.
 */
export default function ResearchWindow({ id }: { id: Id }) {
  const note = useLiveQuery(async () => (await db.researchNotes.get(id)) ?? null, [id]);
  const manuscript = useLiveQuery(async () => (note ? ((await db.manuscripts.get(note.manuscriptId)) ?? null) : null), [note?.manuscriptId]);
  const theme = useLiveQuery(async () => (await getSetting<string>("theme")) ?? "dark", [], "dark");
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme !== "light");
  }, [theme]);
  useEffect(() => {
    document.title = note ? `${note.title || "Research"} · Research` : "Research";
  }, [note?.title]);

  // A new item's window opens before the item is made (see openResearchWindow), so a missing
  // item is "opening" at first, and only gone if it never appears or once it has been seen.
  const [seen, setSeen] = useState(false);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (note) setSeen(true);
  }, [note]);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), 60000);
    return () => window.clearTimeout(timer);
  }, []);

  if (note === undefined) return null;
  if (note === null) {
    return (
      <div className="flex h-screen items-center justify-center bg-background p-6 text-sm text-muted-foreground">
        {seen || waited ? "This research item is no longer in the repository. You can close this window." : <span className="animate-pulse">Opening…</span>}
      </div>
    );
  }
  return <ResearchDesk key={note.id} note={note} bookTitle={manuscript?.title ?? ""} />;
}

function ResearchDesk({ note, bookTitle }: { note: ResearchNote; bookTitle: string }) {
  const [title, setTitle] = useState(note.title);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.content);
  const [quote, setQuote] = useState("");
  const [picked, setPicked] = useState<{ text: string; top: number; left: number } | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const readRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const askRef = useRef<HTMLTextAreaElement>(null);
  const isDraft = note.status !== undefined;
  const researching = note.status === "researching";

  function changeContent(content: string) {
    setDraft(content);
    void patchResearchNote(note.id, { content });
  }

  /** Text selected in the item, offered as "Ask about this" just under the selection. */
  function pickSelection(_e: ReactMouseEvent) {
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? "";
    const pane = readRef.current;
    if (!selection || !text || !pane || selection.rangeCount === 0 || !pane.contains(selection.anchorNode)) {
      setPicked(null);
      return;
    }
    const box = selection.getRangeAt(0).getBoundingClientRect();
    const frame = pane.getBoundingClientRect();
    setPicked({ text, top: box.bottom - frame.top + pane.scrollTop + 6, left: Math.max(8, box.left - frame.left) });
  }

  function askAbout(text: string) {
    setQuote(text.slice(0, 4000));
    setPicked(null);
    window.getSelection()?.removeAllRanges();
    askRef.current?.focus();
  }

  function askAboutEditSelection() {
    const area = editRef.current;
    if (!area || area.selectionStart === area.selectionEnd) return;
    askAbout(area.value.slice(area.selectionStart, area.selectionEnd));
  }

  /** Adds the Researcher's answer to the end of the item. */
  function addToItem(text: string) {
    const content = `${note.content.trimEnd()}\n\n${text.trim()}\n`;
    changeContent(content);
  }

  async function keep(format: "md" | "pdf") {
    await keepResearch(note.id, format);
    setKept(`Kept in the research repository as ${format === "pdf" ? "a PDF" : "Markdown"}.`);
  }

  async function discard() {
    if (!window.confirm(`Discard "${note.title || "this report"}" and the conversation about it?`)) return;
    await discardResearch(note.id);
    window.close();
  }

  async function remove() {
    if (!window.confirm(`Delete "${note.title || "this research"}" from the repository?`)) return;
    await deleteResearchNote(note.id);
    window.close();
  }

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-5 py-3">
        <BookOpen className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <Input
            value={title}
            aria-label="Title"
            className="h-8 border-0 bg-transparent px-0 font-serif text-lg font-semibold shadow-none focus-visible:ring-0"
            onChange={(e) => {
              setTitle(e.target.value);
              void patchResearchNote(note.id, { title: e.target.value });
            }}
          />
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {bookTitle ? <span>Research for {bookTitle}</span> : null}
            {researching ? <Badge variant="warning">Researching</Badge> : isDraft ? <Badge variant="warning">Draft · not kept yet</Badge> : null}
            {note.kind === "file" && note.fileName ? <span>Imported from {note.fileName}</span> : null}
          </p>
        </div>
        {isDraft ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" disabled={researching || !!note.error} onClick={() => void keep("md")}>
              <Check /> Keep as .md
            </Button>
            <Button size="sm" disabled={researching || !!note.error} onClick={() => void keep("pdf")}>
              <Check /> Keep as .pdf
            </Button>
            <Button size="sm" variant="outline" disabled={researching} onClick={() => void discard()}>
              <Trash2 /> Discard
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={note.shareWithGhostwriter}
                onChange={(e) => void patchResearchNote(note.id, { shareWithGhostwriter: e.target.checked })}
                className="size-4 accent-primary"
              />
              The Ghostwriter can use this
            </label>
            <Select
              aria-label="Keep as"
              className="h-8 w-auto"
              value={note.format ?? "md"}
              onChange={(e) => void patchResearchNote(note.id, { format: e.target.value as "md" | "pdf" })}
            >
              <option value="md">{FORMAT_LABEL.md}</option>
              <option value="pdf">{FORMAT_LABEL.pdf}</option>
            </Select>
            <Button size="sm" variant="outline" onClick={() => saveResearchToDrive(note)}>
              <Download /> Save to your drive
            </Button>
            <Button size="sm" variant="ghost" title="Delete from the repository" aria-label="Delete from the repository" onClick={() => void remove()}>
              <Trash2 />
            </Button>
          </div>
        )}
      </header>
      {kept ? <p className="shrink-0 border-b border-border bg-success/10 px-5 py-1.5 text-xs text-success">{kept}</p> : null}

      <div className="flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-1 flex-col border-r border-border" aria-label="The research">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-5 py-1.5">
            <p className="text-xs text-muted-foreground">
              {editing ? "Editing. Select text and ask about it, or switch back to reading." : "Select any text to ask the Researcher about it."}
            </p>
            <div className="flex gap-1">
              {editing ? (
                <Button size="sm" variant="ghost" onClick={askAboutEditSelection}>
                  <Quote /> Ask about the selection
                </Button>
              ) : null}
              <Button
                size="sm"
                variant={editing ? "default" : "outline"}
                disabled={researching}
                onClick={() => {
                  setDraft(note.content);
                  setEditing((on) => !on);
                  setPicked(null);
                }}
              >
                {editing ? <FileText /> : <PenLine />} {editing ? "Read" : "Edit"}
              </Button>
            </div>
          </div>

          {note.kind === "link" ? (
            <div className="shrink-0 space-y-1 border-b border-border px-5 py-2">
              <Input
                value={note.url}
                hint="https://"
                aria-label="Web address"
                onChange={(e) => void patchResearchNote(note.id, { url: e.target.value })}
              />
              {/^https?:\/\//i.test(note.url.trim()) ? (
                <a href={note.url.trim()} target="_blank" rel="noreferrer" className="text-xs underline">
                  Open the link
                </a>
              ) : null}
            </div>
          ) : null}

          {editing ? (
            <Textarea
              ref={editRef}
              value={draft}
              aria-label="The research text"
              hint="Facts, quotes, places, dates... Markdown headings (#) and lists (-) are shown when you read it."
              className="min-h-0 flex-1 resize-none rounded-none border-0 px-6 py-4 font-mono text-sm shadow-none focus-visible:ring-0"
              onChange={(e) => changeContent(e.target.value)}
            />
          ) : (
            <div ref={readRef} className="relative min-h-0 flex-1 overflow-y-auto px-8 py-6" onMouseUp={pickSelection}>
              {researching ? (
                <p className="animate-pulse text-muted-foreground">
                  The Researcher is looking into “{note.topic}”. The report appears here when it is ready; you can close this window and come back.
                </p>
              ) : note.error ? (
                <div className="space-y-2">
                  <p className="text-destructive">{note.error}</p>
                  <RetryResearch note={note} />
                </div>
              ) : note.content.trim() ? (
                <Rendered text={note.content} className="mx-auto max-w-2xl font-serif text-[15px] leading-relaxed" />
              ) : (
                <p className="text-muted-foreground">Nothing written yet. Press Edit to add the text.</p>
              )}
              {picked ? (
                <Button size="sm" className="absolute z-10 shadow-md" style={{ top: picked.top, left: picked.left }} onMouseDown={(e) => e.preventDefault()} onClick={() => askAbout(picked.text)}>
                  <MessageSquare /> Ask about this
                </Button>
              ) : null}
            </div>
          )}
        </section>

        <ResearcherChat note={note} quote={quote} onClearQuote={() => setQuote("")} askRef={askRef} onAddToItem={addToItem} />
      </div>
    </div>
  );
}

function RetryResearch({ note }: { note: ResearchNote }) {
  const ai = useAiSettings();
  const online = useOnline();
  const manuscript = useLiveQuery(() => db.manuscripts.get(note.manuscriptId), [note.manuscriptId]);
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={!ai || !manuscript || !aiReachable(ai, online)}
      onClick={() => ai && manuscript && void research(ai, manuscript, note.id, note.topic ?? note.title)}
    >
      <RotateCcw /> Try again
    </Button>
  );
}

function ResearcherChat({
  note,
  quote,
  onClearQuote,
  askRef,
  onAddToItem,
}: {
  note: ResearchNote;
  quote: string;
  onClearQuote: () => void;
  askRef: React.RefObject<HTMLTextAreaElement>;
  onAddToItem: (text: string) => void;
}) {
  const ai = useAiSettings();
  const online = useOnline();
  const manuscript = useLiveQuery(() => db.manuscripts.get(note.manuscriptId), [note.manuscriptId]);
  const messages = useLiveQuery(
    async () => (await db.agentMessages.filter((m) => m.researchId === note.id).toArray()).sort((a, b) => a.createdAt - b.createdAt),
    [note.id],
  );
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState<{ text: string; quote: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const endRef = useRef<HTMLDivElement>(null);
  const reachable = aiReachable(ai, online);
  const canAsk = !!ai && !!manuscript && reachable && note.status !== "researching" && !asking;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages?.length, asking]);

  async function send() {
    const text = question.trim();
    if (!text || !canAsk || !ai || !manuscript) return;
    setAsking({ text, quote });
    setError(null);
    setQuestion("");
    onClearQuote();
    try {
      await askResearcher(ai, manuscript, note, text, quote);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The Researcher could not answer.");
      setQuestion(text);
    } finally {
      setAsking(null);
    }
  }

  return (
    <aside className="flex w-[26rem] shrink-0 flex-col" aria-label="Talk with the Researcher">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-4 py-2.5">
        <Sparkles className="size-4" />
        <h2 className="font-serif text-sm font-semibold">Researcher</h2>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm">
        {messages && messages.length === 0 && !asking ? (
          <p className="text-muted-foreground">
            Ask the Researcher about this item: to explain a point, check a fact, or expand a section. Select text on the left to ask about that passage.
          </p>
        ) : null}
        {(messages ?? []).map((m) =>
          m.from === "user" ? (
            <div key={m.id} className="ml-6 space-y-1 rounded-lg bg-primary/10 px-3 py-2">
              {m.quote ? <p className="border-l-2 border-primary/50 pl-2 text-xs italic text-muted-foreground">{m.quote}</p> : null}
              <p className="whitespace-pre-wrap">{m.text}</p>
            </div>
          ) : (
            <div key={m.id} className="space-y-2 rounded-lg border border-border px-3 py-2">
              <Rendered text={m.text} />
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                disabled={added.has(m.id)}
                onClick={() => {
                  onAddToItem(m.text);
                  setAdded((s) => new Set(s).add(m.id));
                }}
              >
                {added.has(m.id) ? <Check /> : <Plus />} {added.has(m.id) ? "Added to the research" : "Add to the research"}
              </Button>
            </div>
          ),
        )}
        {asking ? (
          <>
            <div className="ml-6 space-y-1 rounded-lg bg-primary/10 px-3 py-2">
              {asking.quote ? <p className="border-l-2 border-primary/50 pl-2 text-xs italic text-muted-foreground">{asking.quote}</p> : null}
              <p className="whitespace-pre-wrap">{asking.text}</p>
            </div>
            <p className="animate-pulse text-muted-foreground">The Researcher is thinking…</p>
          </>
        ) : null}
        {error ? <p className="text-destructive">{error}</p> : null}
        <div ref={endRef} />
      </div>
      <div className="shrink-0 space-y-2 border-t border-border p-3">
        {quote ? (
          <div className="flex items-start gap-2 rounded-md bg-muted px-2 py-1.5 text-xs">
            <Quote className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <p className="line-clamp-3 min-w-0 flex-1 italic">{quote}</p>
            <button className="text-muted-foreground hover:text-foreground" title="Don't ask about this passage" aria-label="Don't ask about this passage" onClick={onClearQuote}>
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}
        {ai === null ? <p className="text-xs text-muted-foreground">The Researcher uses your own AI key. Add it in Settings in the main window.</p> : null}
        {ai && !reachable ? <p className="text-xs text-muted-foreground">Offline: the Researcher needs a connection.</p> : null}
        <div className="flex items-end gap-2">
          <Textarea
            ref={askRef}
            rows={2}
            value={question}
            hint={quote ? "What would you like to know about this passage?" : "Ask the Researcher…"}
            aria-label="Ask the Researcher"
            className="min-h-0 resize-none"
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <Button size="sm" aria-label="Send" disabled={!canAsk || !question.trim()} onClick={() => void send()}>
            <Send />
          </Button>
        </div>
      </div>
    </aside>
  );
}

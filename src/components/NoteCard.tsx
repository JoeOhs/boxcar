import { useState } from "react";
import { Bookmark, BookmarkX, Network, StickyNote, Trash2, X } from "lucide-react";
import type { Chapter, CorkNote, Manuscript, UniverseNode } from "@/db/schema";
import { AGENT_LABEL } from "@/lib/ai";
import { chapterLabel, isPart, numberChapters, sortChapters } from "@/lib/chapters";
import { NODE_COLORS, nodeColor, UNIVERSE_KIND_LABEL } from "@/lib/universe";
import { DEFAULT_NOTE_COLOR, NOTE_LIMIT, noteColor, noteToNode, patchNote, placeOfLink, quoteSnippet, setNoteText } from "@/lib/universeNotes";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

/**
 * A note's card, in the Universe's side panel: its text (up to NOTE_LIMIT characters, with a
 * count), colour, tags, the node it is attached to, and its link to a passage of the manuscript.
 */
export function NoteCard({
  note,
  nodes,
  chapters,
  manuscript,
  onClose,
  onDelete,
  onOpenLink,
  onOpenNode,
}: {
  note: CorkNote;
  nodes: UniverseNode[];
  chapters: Chapter[];
  manuscript: Manuscript;
  onClose: () => void;
  onDelete: () => void;
  onOpenLink: () => void;
  onOpenNode: (nodeId: string) => void;
}) {
  const [text, setText] = useState(note.text);
  const [tags, setTags] = useState((note.tags ?? []).join(", "));
  const color = noteColor(note);
  const left = NOTE_LIMIT - text.length;
  const place = note.link ? placeOfLink(chapters, note.link, manuscript.format.trimSize) : null;
  const attached = nodes.find((n) => n.id === note.nodeId);
  const ordered = sortChapters(chapters).filter((c) => c.kind !== "scrap" && !isPart(c));
  const numbers = numberChapters(sortChapters(chapters));

  function saveTags() {
    void patchNote(note.id, { tags: tags.split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean) });
  }

  const swatch = (value: string, label: string) => (
    <button
      key={value}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={color === value}
      onClick={() => void patchNote(note.id, { color: value })}
      className={cn("size-6 rounded-full border-2 transition-transform hover:scale-110", color === value ? "border-foreground" : "border-transparent")}
      style={{ backgroundColor: value }}
    />
  );

  return (
    <aside className="w-[28rem] shrink-0 space-y-5 overflow-y-auto border-l border-border p-5" aria-label="Note card">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <Badge variant="outline" className="gap-1.5">
            <StickyNote className="size-3" style={{ color }} /> Note
            {note.fromRole ? <span className="text-muted-foreground">· from the {AGENT_LABEL[note.fromRole].toLowerCase()}</span> : null}
          </Badge>
          <p className="text-[11px] text-muted-foreground">
            Created {new Date(note.createdAt).toLocaleString()} · Edited {new Date(note.updatedAt).toLocaleString()}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="icon" className="text-destructive" title="Delete note" aria-label="Delete note" onClick={onDelete}>
            <Trash2 />
          </Button>
          <Button variant="ghost" size="icon" title="Close the card" aria-label="Close the card" onClick={onClose}>
            <X />
          </Button>
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor="note-text">Note</Label>
        <Textarea
          id="note-text"
          rows={5}
          value={text}
          hint="One thought: a question, a decision to make, a detail to remember."
          onChange={(e) => {
            const next = e.target.value.slice(0, Math.max(NOTE_LIMIT, note.text.length));
            setText(next);
            void setNoteText(note, next);
          }}
        />
        <p className={cn("text-right text-xs", left < 0 ? "text-destructive" : left <= 20 ? "text-warning" : "text-muted-foreground")}>
          {left >= 0 ? `${left} characters left` : `Over the ${NOTE_LIMIT}-character limit by ${-left}: shorten it to add more.`}
        </p>
      </div>

      <div className="space-y-1">
        <Label className="flex items-center gap-1.5">
          <Bookmark className="size-3.5" /> Link to the manuscript
        </Label>
        {note.link ? (
          <div className="space-y-2 rounded-md border border-border p-2.5">
            {place ? (
              <>
                <p className="text-sm font-medium">
                  {chapterLabel(place.chapter, numbers.get(place.chapter.id), "numbered-with-title")} · about page {place.page}
                </p>
                {note.link.quote ? <p className="text-xs italic text-muted-foreground">“{quoteSnippet(note.link.quote, 140)}”</p> : null}
                {!place.found ? (
                  <p className="text-xs text-warning">The passage has been reworded since: the link opens the chapter at its start.</p>
                ) : null}
              </>
            ) : (
              <p className="text-xs text-destructive">The linked chapter has been deleted.</p>
            )}
            <div className="flex gap-1.5">
              <Button size="sm" disabled={!place} onClick={onOpenLink}>
                <Bookmark /> Open in Write
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void patchNote(note.id, { link: undefined })}>
                <BookmarkX /> Remove the link
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">
              For an exact passage: select it in Write, right-click, and choose Link to a note. Or link a whole chapter here:
            </p>
            <Select
              aria-label="Link to a chapter"
              value=""
              onChange={(e) => e.target.value && void patchNote(note.id, { link: { chapterId: e.target.value, quote: "" } })}
            >
              <option value="">Choose a chapter…</option>
              {ordered.map((c) => (
                <option key={c.id} value={c.id}>
                  {chapterLabel(c, numbers.get(c.id), "numbered-with-title")}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <Label htmlFor="note-node">Attached to</Label>
        <div className="flex gap-1.5">
          <Select id="note-node" value={note.nodeId ?? ""} onChange={(e) => void patchNote(note.id, { nodeId: e.target.value || undefined })}>
            <option value="">No node: floating free</option>
            {nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {(n.name.trim() || "Untitled") + " (" + UNIVERSE_KIND_LABEL[n.kind] + ")"}
              </option>
            ))}
          </Select>
          {attached ? (
            <Button variant="outline" size="icon" title={`Open ${attached.name || "the node"}`} aria-label="Open the node" onClick={() => onOpenNode(attached.id)}>
              <Network />
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">Or Shift-drag from the note to a node in the graph.</p>
      </div>

      <div className="space-y-1">
        <Label>Colour</Label>
        <div className="flex flex-wrap items-center gap-1.5">
          {swatch(DEFAULT_NOTE_COLOR, "Plain")}
          {attached && !NODE_COLORS.includes(nodeColor(attached)) ? swatch(nodeColor(attached), `${attached.name}'s colour`) : null}
          <span className="mx-1 h-5 w-px bg-border" />
          {NODE_COLORS.filter((c) => c !== DEFAULT_NOTE_COLOR).map((c) => swatch(c, `Colour ${c}`))}
        </div>
        <p className="text-xs text-muted-foreground">Match a kind's colour (Characters teal, Locations green…) to file the note with it.</p>
      </div>

      <div className="space-y-1">
        <Label htmlFor="note-tags">Tags</Label>
        <Input
          id="note-tags"
          value={tags}
          hint="lifespan, timeline, decide"
          onChange={(e) => setTags(e.target.value)}
          onBlur={saveTags}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              saveTags();
            }
          }}
        />
      </div>

      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          void noteToNode(note).then(onOpenNode);
        }}
      >
        <Network /> Make it a node
      </Button>
    </aside>
  );
}

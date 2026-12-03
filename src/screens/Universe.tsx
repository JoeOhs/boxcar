import { useEffect, useRef, useState } from "react";
import { BookOpen, CircleHelp, Image as ImageIcon, Link2, Network, Palette, Plus, Search, Sparkles, StickyNote, Trash2, Upload, X } from "lucide-react";
import type { CorkNote, Manuscript, UniverseField, UniverseNode, UniverseNodeKind } from "@/db/schema";
import { aiReachable, useAiSettings } from "@/lib/ai";
import { genreById, genreContext } from "@/lib/genres";
import { useChapters, useOnline, useOutlineItems } from "@/lib/hooks";
import { chapterLabel, numberChapters } from "@/lib/chapters";
import { htmlToText } from "@/lib/text";
import { generateCoverImage, useImageAiSettings } from "@/lib/imageAi";
import { outlineToText } from "@/lib/outline";
import {
  addAlias,
  findMentions,
  KIND_COLOR,
  mentionNames,
  NODE_COLORS,
  removeAlias,
  createUniverseNode,
  deleteUniverseNode,
  newField,
  nodeArtworkPrompt,
  nodeColor,
  patchUniverseNode,
  tagStyle,
  UNIVERSE_KIND_LABEL,
  UNIVERSE_KIND_PLURAL,
  UNIVERSE_KINDS,
  universeToText,
  useUniverseNodes,
  outlineFromUniverse,
  characterFields,
} from "@/lib/universe";
import { cn } from "@/lib/utils";
import { useApp } from "@/state/AppState";
import { AgentChat } from "@/components/AgentChat";
import { NoteCard } from "@/components/NoteCard";
import { createNote, deleteNote, patchNote, placeBoardNotes, placeOfLink, useUniverseNotes } from "@/lib/universeNotes";
import { UniverseGraph } from "@/components/UniverseGraph";
import { NoManuscript } from "@/components/NoManuscript";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Outline } from "@/screens/Outline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

/** The tags on one node, typed as a comma-separated list and saved when the field loses focus. */
function TagsField({ node }: { node: UniverseNode }) {
  const [text, setText] = useState(node.tags.join(", "));
  function save() {
    const tags = text
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    void patchUniverseNode(node.id, { tags });
  }
  return (
    <div className="space-y-1">
      <Label htmlFor="u-tags">Tags</Label>
      <Input
        id="u-tags"
        value={text}
        hint="magic, weapons, family"
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            save();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <p className="text-xs text-muted-foreground">Tags group related nodes, such as "magic" or "family". The search above the graph finds nodes by tag.</p>
      {node.tags.length > 0 ? (
        <div className="flex flex-wrap gap-1 pt-1">
          {node.tags.map((tag) => (
            <span key={tag} className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={tagStyle(tag)}>
              {tag}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function FieldsEditor({ node }: { node: UniverseNode }) {
  function change(fields: UniverseField[]) {
    void patchUniverseNode(node.id, { fields });
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>Details</Label>
        <Button size="sm" variant="ghost" onClick={() => change([...node.fields, newField()])}>
          <Plus /> Add detail
        </Button>
      </div>
      {node.fields.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Add any detail this node needs. A character starts with personality, clothing, handicaps and more; any other node
          can have its own.
        </p>
      ) : null}
      <div className="space-y-2">
        {node.fields.map((field) => (
          <div key={field.id} className="grid grid-cols-[11rem_1fr_auto] gap-2">
            <Input
              value={field.label}
              aria-label="Detail name"
              hint="e.g. Clothing preferences"
              onChange={(e) => change(node.fields.map((f) => (f.id === field.id ? { ...f, label: e.target.value } : f)))}
            />
            <Input
              value={field.value}
              aria-label={"Detail: " + (field.label || "detail")}
              onChange={(e) => change(node.fields.map((f) => (f.id === field.id ? { ...f, value: e.target.value } : f)))}
            />
            <Button
              size="icon"
              variant="ghost"
              title="Remove this detail"
              onClick={() => change(node.fields.filter((f) => f.id !== field.id))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A stored artwork blob as a URL the browser can show. The URL is released when the picture changes or leaves. */
function useArtworkUrl(blob: Blob | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);
  return url;
}

/**
 * The node's artistic rendering: a space kept beside a character or location,
 * filled either by uploading a picture or by painting one with the author's
 * image AI (a portrait for a character, a landscape for a location).
 */
function NodeArtwork({ node, manuscript }: { node: UniverseNode; manuscript: Manuscript }) {
  const { navigate } = useApp();
  const imageAi = useImageAiSettings();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = useArtworkUrl(node.image);
  const isCharacter = node.kind === "character";

  async function upload(file: File | undefined) {
    if (!file) return;
    await patchUniverseNode(node.id, { image: file });
  }

  async function paint() {
    if (!imageAi || busy) return;
    setBusy(true);
    setError(null);
    try {
      const image = await generateCoverImage(imageAi, nodeArtworkPrompt(node, manuscript.title));
      await patchUniverseNode(node.id, { image });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The picture could not be made.");
    } finally {
      setBusy(false);
    }
  }

  async function removeImage() {
    if (!window.confirm("Remove this picture from the node?")) return;
    await patchUniverseNode(node.id, { image: undefined });
  }

  return (
    <div className="space-y-2">
      <Label className="flex items-center gap-1.5">
        <ImageIcon className="size-3.5" /> {isCharacter ? "Character art" : "Location art"}
      </Label>
      <div
        className={cn(
          "relative flex items-center justify-center overflow-hidden rounded-md border border-dashed border-border bg-muted/40",
          isCharacter ? "aspect-[3/4]" : "aspect-[16/10]",
        )}
      >
        {url ? (
          <img src={url} alt={`${isCharacter ? "Portrait" : "Landscape"} of ${node.name.trim() || "this node"}`} className="size-full object-cover" />
        ) : (
          <div className="flex flex-col items-center gap-2 p-3 text-center">
            <ImageIcon className="size-6 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">
              {isCharacter ? "Space for an artistic rendering of this character." : "Space for an artistic landscape of this location."}
            </p>
          </div>
        )}
        {busy ? (
          <div className="absolute inset-0 flex items-center justify-center bg-background/70 text-xs text-muted-foreground">Painting...</div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button asChild size="sm" variant="outline" className={cn(busy && "pointer-events-none opacity-50")}>
          <label className="cursor-pointer">
            <Upload /> {node.image ? "Replace" : "Upload"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!imageAi || busy || !online}
          title={imageAi ? `Paint ${isCharacter ? "a portrait" : "a landscape"} with your image AI` : "Add an image AI key in Settings first"}
          onClick={() => void paint()}
        >
          <Sparkles /> {busy ? "Painting..." : node.image ? "Paint again" : "Paint with AI"}
        </Button>
        {node.image ? (
          <Button size="icon" variant="ghost" title="Remove the picture" onClick={() => void removeImage()}>
            <Trash2 />
          </Button>
        ) : null}
      </div>
      {imageAi === null ? (
        <p className="text-xs text-muted-foreground">
          Painting uses your image AI key.{" "}
          <button className="underline" onClick={() => navigate("settings")}>
            Add it in Settings
          </button>
          .
        </p>
      ) : null}
      {imageAi && !online ? <p className="text-xs text-muted-foreground">Offline: painting needs a connection. Uploading works offline.</p> : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function NodeEditor({ node, nodes, manuscript }: { node: UniverseNode; nodes: UniverseNode[]; manuscript: Manuscript }) {
  const others = nodes.filter((other) => other.id !== node.id);
  function toggleLink(id: string) {
    const links = node.links.includes(id) ? node.links.filter((link) => link !== id) : [...node.links, id];
    void patchUniverseNode(node.id, { links });
  }
  const hasArtwork = node.kind === "character" || node.kind === "location";
  const identity = (
    <>
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
        <div className="space-y-1">
          <Label htmlFor="u-name">Name</Label>
          <Input
            id="u-name"
            value={node.name}
            hint={UNIVERSE_KIND_LABEL[node.kind] + " name"}
            onChange={(e) => void patchUniverseNode(node.id, { name: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="u-kind">Kind</Label>
          <Select
            id="u-kind"
            value={node.kind}
            onChange={(e) => {
              const kind = e.target.value as UniverseNodeKind;
              const fields = kind === "character" && node.fields.length === 0 ? characterFields() : node.fields;
              void patchUniverseNode(node.id, { kind, fields });
            }}
          >
            {UNIVERSE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {UNIVERSE_KIND_LABEL[kind]}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="u-summary">What this is</Label>
        <Textarea
          id="u-summary"
          rows={hasArtwork ? 6 : 4}
          value={node.summary}
          hint="What it is, why it matters to the book, and anything the reader should understand."
          onChange={(e) => void patchUniverseNode(node.id, { summary: e.target.value })}
        />
      </div>
    </>
  );
  return (
    <div className="max-w-3xl space-y-5">
      {hasArtwork ? (
        <div className="space-y-4">
          <div className="space-y-3">{identity}</div>
          <div className={node.kind === "character" ? "max-w-[11rem]" : "max-w-[20rem]"}>
            <NodeArtwork key={node.id} node={node} manuscript={manuscript} />
          </div>
        </div>
      ) : (
        identity
      )}
      <ColorField node={node} />
      <AliasesField node={node} />
      <TagsField key={node.id + ":" + node.tags.join(",")} node={node} />
      <Appearances node={node} manuscript={manuscript} />
      <FieldsEditor node={node} />
      <div className="space-y-2">
        <Label className="flex items-center gap-1.5">
          <Link2 className="size-3.5" /> Connects to
        </Label>
        {others.length === 0 ? (
          <p className="text-xs text-muted-foreground">Make another node first, then connect it here.</p>
        ) : (
          <div className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-border p-2 sm:grid-cols-2">
            {others.map((other) => (
              <label key={other.id} className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-accent/50">
                <input
                  type="checkbox"
                  className="size-3.5 accent-primary"
                  checked={node.links.includes(other.id)}
                  onChange={() => toggleLink(other.id)}
                />
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: nodeColor(other) ?? "var(--muted-foreground)" }} />
                <span className="min-w-0 truncate">
                  {other.name.trim() || "Untitled"} <span className="text-xs text-muted-foreground">({UNIVERSE_KIND_LABEL[other.kind]})</span>
                </span>
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** The colour swatches on a node's card: its kind's colour first, then the others. */
function ColorField({ node }: { node: UniverseNode }) {
  const current = nodeColor(node);
  const swatch = (color: string | undefined, label: string) => {
    const shown = color ?? KIND_COLOR[node.kind];
    const on = color === undefined ? node.color === undefined : node.color === color;
    return (
      <button
        key={label}
        type="button"
        title={label}
        aria-label={label}
        aria-pressed={on}
        onClick={() => void patchUniverseNode(node.id, { color })}
        className={cn("size-6 rounded-full border-2 transition-transform hover:scale-110", on ? "border-foreground" : "border-transparent")}
        style={{ backgroundColor: shown }}
      />
    );
  };
  return (
    <div className="space-y-1">
      <Label className="flex items-center gap-1.5">
        <Palette className="size-3.5" /> Colour
      </Label>
      <div className="flex flex-wrap items-center gap-1.5">
        {swatch(undefined, `${UNIVERSE_KIND_LABEL[node.kind]} colour (the kind's own)`)}
        <span className="mx-1 h-5 w-px bg-border" />
        {NODE_COLORS.filter((c) => c !== KIND_COLOR[node.kind]).map((c) => swatch(c, `Colour ${c}`))}
      </div>
      <p className="text-xs text-muted-foreground">
        The node's dot in the graph and the mark on its words in your writing. {node.color ? "" : "Now its kind's colour."}
        <span className="sr-only">{current}</span>
      </p>
    </div>
  );
}

/** The other words for a node in the manuscript, added here or by right-clicking a word in Write. */
function AliasesField({ node }: { node: UniverseNode }) {
  const [text, setText] = useState("");
  function add() {
    const word = text.trim();
    if (!word) return;
    void addAlias(node, word);
    setText("");
  }
  return (
    <div className="space-y-1">
      <Label htmlFor="u-alias">Also called in the text</Label>
      <div className="flex flex-wrap gap-1">
        {(node.aliases ?? []).map((alias) => (
          <span key={alias} className="flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs">
            {alias}
            <button className="text-muted-foreground hover:text-foreground" aria-label={`Remove ${alias}`} onClick={() => void removeAlias(node, alias)}>
              <X className="size-3" />
            </button>
          </span>
        ))}
      </div>
      <Input
        id="u-alias"
        value={text}
        hint="e.g. a nickname, a title, a short form"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
      />
      <p className="text-xs text-muted-foreground">Its name and these words mean this node wherever they appear in the book.</p>
    </div>
  );
}

/** The chapters the node is mentioned in (by name or alias), each one a way into Write. */
function Appearances({ node, manuscript }: { node: UniverseNode; manuscript: Manuscript }) {
  const chapters = useChapters(manuscript.id);
  const { setChapterId, navigate } = useApp();
  const numbers = numberChapters(chapters ?? []);
  const found = (chapters ?? [])
    .filter((c) => c.kind !== "scrap" && !c.isPart)
    .map((c) => ({ chapter: c, count: findMentions(htmlToText(c.content), [node]).length }))
    .filter((x) => x.count > 0);
  return (
    <div className="space-y-1">
      <Label className="flex items-center gap-1.5">
        <BookOpen className="size-3.5" /> Appears in
      </Label>
      {mentionNames(node).length === 0 ? (
        <p className="text-xs text-muted-foreground">Give it a name to find where it appears.</p>
      ) : found.length === 0 ? (
        <p className="text-xs text-muted-foreground">Not mentioned in the manuscript yet.</p>
      ) : (
        <ul className="space-y-0.5">
          {found.map(({ chapter, count }) => (
            <li key={chapter.id}>
              <button
                className="flex w-full items-center justify-between gap-2 rounded px-1 py-0.5 text-left text-sm hover:bg-accent/50"
                title="Open this chapter in Write"
                onClick={() => {
                  setChapterId(chapter.id);
                  navigate("write");
                }}
              >
                <span className="min-w-0 truncate">{chapterLabel(chapter, numbers.get(chapter.id), "numbered-with-title")}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {count} {count === 1 ? "mention" : "mentions"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The "?" in the graph's top right corner: how to use, edit and grow the Universe, in a bubble. */
function UniverseHelp({ genreGuide }: { genreGuide: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  const section = (title: string, lines: string[]) => (
    <div className="space-y-1">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
      <ul className="list-disc space-y-0.5 pl-4">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
  return (
    <div ref={ref} className="absolute right-3 top-3 z-20 flex flex-col items-end">
      <Button
        size="icon"
        variant="outline"
        className="rounded-full bg-card shadow-sm"
        aria-label="How the Universe works"
        aria-expanded={open}
        title="How the Universe works"
        onClick={() => setOpen((o) => !o)}
      >
        <CircleHelp />
      </Button>
      {open ? (
        <div role="dialog" aria-label="How the Universe works" className="mt-2 w-80 space-y-3 rounded-lg border border-border bg-card p-4 text-sm shadow-lg">
          <p className="font-serif text-base font-semibold">How the Universe works</p>
          <p className="text-muted-foreground">Every character, place and idea in your book is a node. Connect them to build a web.</p>
          {section("Add", [
            "Pick a kind and press New node.",
            "A Relic is an object that matters and keeps coming back (the gun he calls Iron, her grimoire), not every spoon in a scene.",
            "Or, in Write, right-click a word and choose New node from it.",
          ])}
          {section("Edit", [
            "Click a node to open its card on the right.",
            "Change its name, details, colour and art there. The trash icon deletes it.",
          ])}
          {section("Connect", [
            "Shift-drag from one node to another.",
            "Or tick nodes under Connects to on the card.",
            "In Write, right-click a word and link it to a node: it then counts everywhere it appears.",
          ])}
          {section("Notes", [
            "New note adds one (on the selected node, if one is selected). Drag it anywhere; click it to edit.",
            "Up to 280 characters each, with a colour and tags. Shift-drag from a note to a node to attach it.",
            "In Write, select a passage, right-click and choose Link to a note: the note gets a bookmark that opens it.",
          ])}
          {section("Move around", [
            "Drag the background to pan, scroll to zoom, drag a node to move it.",
            "Search finds a node; the chips at the bottom show or hide each kind.",
          ])}
          {genreGuide ? <p className="border-t border-border pt-2 text-xs text-muted-foreground">Genre guide: {genreGuide}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function UniverseBody({ manuscript, initialSelectedId = null }: { manuscript: Manuscript; initialSelectedId?: string | null }) {
  const nodes = useUniverseNodes(manuscript.id);
  const outlineItems = useOutlineItems(manuscript.id);
  const ai = useAiSettings();
  const online = useOnline();
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  const [focusId, setFocusId] = useState<string | null>(initialSelectedId);
  const [newKind, setNewKind] = useState<UniverseNodeKind>("character");
  const [hiddenKinds, setHiddenKinds] = useState<Set<UniverseNodeKind>>(new Set());
  const [search, setSearch] = useState("");
  const [showOutliner, setShowOutliner] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const notes = useUniverseNotes(manuscript.id);
  const chapters = useChapters(manuscript.id);
  const { setChapterId, setJumpTo, navigate } = useApp();
  // A note opened from Write (the id given is a note's) is selected as a note.
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(true);
  useEffect(() => {
    if (initialSelectedId && notes?.some((n) => n.id === initialSelectedId)) {
      setSelectedNoteId(initialSelectedId);
      setSelectedId(null);
    }
  }, [initialSelectedId, notes === undefined]);
  // Notes from the old Cork board get a place in the graph the first time they are shown.
  useEffect(() => {
    if (notes?.some((n) => !n.inGraph)) void placeBoardNotes(notes);
  }, [notes]);
  const selectedNote = notes?.find((n) => n.id === selectedNoteId);

  function selectNode(id: string | null) {
    setSelectedId(id);
    if (id) setSelectedNoteId(null);
  }

  function selectNote(id: string) {
    setSelectedNoteId(id);
    setSelectedId(null);
  }

  /** A new note beside the selected node (attached to it), or on its own near the middle. */
  async function addNote() {
    const near = selectedId ? nodes?.find((n) => n.id === selectedId) : undefined;
    const created = await createNote(manuscript.id, {
      x: Math.round(Math.random() * 120 - 60) + 80,
      y: Math.round(Math.random() * 120 - 60) - 40,
      nodeId: near?.id,
      color: near ? nodeColor(near) : undefined,
    });
    setShowNotes(true);
    selectNote(created.id);
  }

  async function removeNote(id: string) {
    if (!window.confirm("Delete this note?")) return;
    await deleteNote(id);
    setSelectedNoteId(null);
  }

  /** Opens a note's linked passage in Write: the chapter, scrolled to the passage, selected. */
  function openLink(note: CorkNote) {
    if (!note.link) return;
    setJumpTo({ chapterId: note.link.chapterId, quote: note.link.quote });
    setChapterId(note.link.chapterId);
    navigate("write");
  }

  const selected = nodes?.find((node) => node.id === selectedId);
  const genre = genreById(manuscript.genre);
  const shown = (nodes ?? []).filter((node) => !hiddenKinds.has(node.kind));
  const query = search.trim().toLowerCase();
  const matches = query
    ? (nodes ?? []).filter((node) => [node.name, ...(node.aliases ?? []), ...node.tags].some((t) => t.toLowerCase().includes(query))).slice(0, 8)
    : [];

  async function add() {
    const created = await createUniverseNode(manuscript.id, newKind);
    setHiddenKinds((h) => {
      const next = new Set(h);
      next.delete(newKind);
      return next;
    });
    setSelectedId(created.id);
  }

  async function remove(node: UniverseNode) {
    if (!window.confirm(`Delete "${node.name.trim() || "this node"}" from the Universe? Its links are removed too.`)) return;
    await deleteUniverseNode(node.id);
    setSelectedId(null);
  }

  async function connect(from: string, to: string) {
    const node = nodes?.find((n) => n.id === from);
    if (!node || node.links.includes(to)) return;
    await patchUniverseNode(from, { links: [...node.links, to] });
  }

  function pick(id: string) {
    setSelectedId(id);
    setFocusId(id);
    setSearch("");
  }

  async function buildOutline() {
    if (!ai || !nodes) return;
    setBusy(true);
    setNotice(null);
    try {
      const count = await outlineFromUniverse(ai, manuscript, nodes);
      setNotice({
        ok: true,
        text: `The Outliner added ${count} ${count === 1 ? "item" : "items"} to the outline. Open the Outline tab to read it.`,
      });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : "The Outliner could not build an outline." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader
        title="Universe"
        description={`The second brain of ${manuscript.title}: characters, places, situations and things, connected into a web.`}
        actions={
          <>
            <Button variant="outline" size="sm" disabled={!nodes || nodes.length === 0 || busy || !ai || !aiReachable(ai, online)} onClick={() => void buildOutline()}>
              <Sparkles /> {busy ? "Building..." : "Generate outline from Universe"}
            </Button>
            <Button variant={showOutliner ? "secondary" : "outline"} size="sm" aria-pressed={showOutliner} onClick={() => setShowOutliner((open) => !open)}>
              <Sparkles /> Outliner
            </Button>
          </>
        }
      />
      {notice ? (
        <div className={cn("border-b border-border px-6 py-1.5 text-xs", notice.ok ? "bg-muted text-muted-foreground" : "text-destructive")}>
          {notice.text}
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1">
        <section className="relative min-w-0 flex-1 overflow-hidden bg-muted/20" aria-label="Universe graph">
          {(nodes && nodes.length > 0) || (notes && notes.length > 0) ? (
            <UniverseGraph
              manuscriptId={manuscript.id}
              nodes={shown}
              notes={showNotes ? (notes ?? []) : []}
              selectedId={selectedId}
              selectedNoteId={selectedNoteId}
              focusId={focusId}
              onSelect={selectNode}
              onConnect={(from, to) => void connect(from, to)}
              onSelectNote={selectNote}
              onMoveNote={(id, x, y) => void patchNote(id, { x, y })}
              onAttachNote={(noteId, nodeId) => void patchNote(noteId, { nodeId })}
              placeOf={(note) => (note.link ? placeOfLink(chapters ?? [], note.link, manuscript.format.trimSize) : null)}
              onOpenLink={openLink}
            />
          ) : null}

          <div className="absolute left-3 top-3 flex w-72 flex-col gap-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                aria-label="Find a node"
                hint="Find a node by name or tag"
                className="bg-card pl-8 shadow-sm"
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && matches[0]) pick(matches[0].id);
                  if (e.key === "Escape") setSearch("");
                }}
              />
              {matches.length > 0 ? (
                <ul className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-md border border-border bg-card py-1 shadow-md">
                  {matches.map((node) => (
                    <li key={node.id}>
                      <button className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent" onClick={() => pick(node.id)}>
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: nodeColor(node) }} />
                        <span className="min-w-0 flex-1 truncate">{node.name.trim() || "Untitled"}</span>
                        <span className="text-xs text-muted-foreground">{UNIVERSE_KIND_LABEL[node.kind]}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <div className="flex gap-1.5">
              <Select aria-label="Kind of new node" className="bg-card shadow-sm" value={newKind} onChange={(e) => setNewKind(e.target.value as UniverseNodeKind)}>
                {UNIVERSE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {UNIVERSE_KIND_LABEL[kind]}
                  </option>
                ))}
              </Select>
              <Button className="shrink-0 shadow-sm" onClick={() => void add()}>
                <Plus /> New node
              </Button>
            </div>
            <Button
              variant="outline"
              className="justify-start bg-card shadow-sm"
              title={selected ? `A new note attached to ${selected.name || "the selected node"}` : "A new note floating in the Universe"}
              onClick={() => void addNote()}
            >
              <StickyNote /> New note{selected ? ` on ${selected.name.trim() || "this node"}` : ""}
            </Button>
          </div>

          <div className="absolute bottom-3 left-3 flex max-w-[60%] flex-wrap gap-1" aria-label="Show or hide kinds">
            {UNIVERSE_KINDS.map((kind) => {
              const count = (nodes ?? []).filter((n) => n.kind === kind).length;
              const hidden = hiddenKinds.has(kind);
              return (
                <button
                  key={kind}
                  aria-pressed={!hidden}
                  title={hidden ? `Show ${UNIVERSE_KIND_PLURAL[kind].toLowerCase()}` : `Hide ${UNIVERSE_KIND_PLURAL[kind].toLowerCase()}`}
                  onClick={() =>
                    setHiddenKinds((h) => {
                      const next = new Set(h);
                      if (hidden) next.delete(kind);
                      else next.add(kind);
                      return next;
                    })
                  }
                  className={cn(
                    "flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-0.5 text-xs shadow-sm",
                    hidden && "opacity-45",
                  )}
                >
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: KIND_COLOR[kind] }} />
                  {UNIVERSE_KIND_PLURAL[kind]} <span className="text-muted-foreground">{count}</span>
                </button>
              );
            })}
            <button
              aria-pressed={showNotes}
              title={showNotes ? "Hide notes" : "Show notes"}
              onClick={() => setShowNotes((s) => !s)}
              className={cn("flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-0.5 text-xs shadow-sm", !showNotes && "opacity-45")}
            >
              <StickyNote className="size-3" /> Notes <span className="text-muted-foreground">{notes?.length ?? 0}</span>
            </button>
          </div>
          {/* Lets clicks through, so the search, the kind and New node above it still work. */}
          {nodes && nodes.length === 0 && notes && notes.length === 0 ? (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <Network className="size-8" />
              <p className="font-medium text-foreground">The Universe is empty.</p>
            </div>
          ) : null}

          <UniverseHelp genreGuide={genre ? genreContext(genre) : ""} />
        </section>

        {selected ? (
          <aside className="w-[28rem] shrink-0 overflow-y-auto border-l border-border p-5" aria-label="Node card">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="space-y-1">
                <Badge variant="outline" className="gap-1.5">
                  <span className="size-2 rounded-full" style={{ backgroundColor: nodeColor(selected) }} />
                  {UNIVERSE_KIND_LABEL[selected.kind]}
                </Badge>
                <p className="text-[11px] text-muted-foreground">
                  Created {new Date(selected.createdAt).toLocaleString()} · Edited {new Date(selected.updatedAt).toLocaleString()}
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button variant="ghost" size="icon" className="text-destructive" title="Delete node" aria-label="Delete node" onClick={() => void remove(selected)}>
                  <Trash2 />
                </Button>
                <Button variant="ghost" size="icon" title="Close the card" aria-label="Close the card" onClick={() => setSelectedId(null)}>
                  <X />
                </Button>
              </div>
            </div>
            <NodeEditor key={selected.id} node={selected} nodes={nodes ?? []} manuscript={manuscript} />
          </aside>
        ) : selectedNote ? (
          <NoteCard
            key={selectedNote.id}
            note={selectedNote}
            nodes={nodes ?? []}
            chapters={chapters ?? []}
            manuscript={manuscript}
            onClose={() => setSelectedNoteId(null)}
            onDelete={() => void removeNote(selectedNote.id)}
            onOpenLink={() => openLink(selectedNote)}
            onOpenNode={(id) => {
              selectNode(id);
              setFocusId(id);
            }}
          />
        ) : null}

        {showOutliner ? (
          <aside className="w-80 shrink-0 border-l border-border">
            <AgentChat
              manuscriptId={manuscript.id}
              role="outliner"
              getContext={() =>
                [
                  "Title: " + manuscript.title,
                  genreContext(genre),
                  manuscript.description ? "Description: " + manuscript.description : "",
                  nodes && nodes.length > 0 ? "THE UNIVERSE:\n" + universeToText(nodes) : "The Universe is empty.",
                  "THE OUTLINE SO FAR:\n" + outlineToText(outlineItems ?? []),
                  selected ? "Selected Universe node: " + UNIVERSE_KIND_LABEL[selected.kind] + " " + selected.name : "",
                ]
                  .filter(Boolean)
                  .join("\n\n")
              }
              quickPrompts={[
                { label: "Suggest an outline", prompt: "Using my Universe, suggest an outline for the book: acts, chapters and scenes, in order." },
                { label: "What is missing?", prompt: "Read my Universe and tell me what a reader would need that I have not built yet." },
              ]}
            />
          </aside>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The Universe screen. Its first tab is the graph of nodes and notes (the notes replaced the
 * Cork board); the second keeps the outline workshop, which the Outliner can fill from the Universe.
 */
export function Universe() {
  const { manuscript, universeFocus, setUniverseFocus } = useApp();
  const [tab, setTab] = useState<"universe" | "outline">("universe");
  /** A node or note to open when the Universe tab shows, e.g. one opened from Write. */
  const [openNodeId, setOpenNodeId] = useState<string | null>(universeFocus);
  useEffect(() => {
    if (!universeFocus) return;
    setOpenNodeId(universeFocus);
    setTab("universe");
    setUniverseFocus(null);
  }, [universeFocus]);
  if (!manuscript) return <NoManuscript />;
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-4 py-1.5">
        <Button size="sm" variant={tab === "universe" ? "secondary" : "ghost"} aria-pressed={tab === "universe"} onClick={() => setTab("universe")}>
          Universe
        </Button>
        <Button size="sm" variant={tab === "outline" ? "secondary" : "ghost"} aria-pressed={tab === "outline"} onClick={() => setTab("outline")}>
          Outline
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {tab === "universe" ? (
          <UniverseBody key={manuscript.id + (openNodeId ?? "")} manuscript={manuscript} initialSelectedId={openNodeId} />
        ) : (
          <Outline />
        )}
      </div>
    </div>
  );
}

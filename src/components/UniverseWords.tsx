import { useEffect, useRef, useState, type RefObject } from "react";
import { Bookmark, ChevronRight, Link2, Network, Plus, Search, Unlink } from "lucide-react";
import type { CorkNote, Id, UniverseNode, UniverseNodeKind } from "@/db/schema";
import { createNote, noteColor, patchNote } from "@/lib/universeNotes";
import {
  addAlias,
  createUniverseNode,
  mentionFinder,
  nodeColor,
  removeAlias,
  UNIVERSE_KIND_LABEL,
  UNIVERSE_KINDS,
  KIND_COLOR,
} from "@/lib/universe";
import { cn } from "@/lib/utils";
import { useApp } from "@/state/AppState";

/**
 * The manuscript's words and the Universe. Words that mean a node (its name or an alias) are
 * marked in the writing in the node's colour, and right-clicking a word offers to make it a new
 * node of a kind, link it to an existing node, or open the node it already means.
 *
 * The marks use the browser's CSS Custom Highlight API: they colour the words on screen without
 * touching the text, so nothing is added to the chapter, and exports are unchanged.
 */

/** Text nodes inside the writing area's editors. */
function textNodes(root: HTMLElement): Text[] {
  const out: Text[] = [];
  for (const editor of root.querySelectorAll<HTMLElement>("[contenteditable=true]")) {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  }
  return out;
}

const STYLE_ID = "universe-marks";
const markName = (color: string) => `universe-${color.replace(/[^a-z0-9]/gi, "")}`;

/** Marks every mention of a node in the writing area in the node's colour, and keeps the marks up to date as the author types. */
export function useUniverseMarks(root: RefObject<HTMLElement>, nodes: UniverseNode[] | undefined): void {
  useEffect(() => {
    const area = root.current;
    const registry = typeof CSS !== "undefined" && "highlights" in CSS ? CSS.highlights : null;
    if (!area || !registry || typeof Highlight === "undefined") return;
    const used = new Set<string>();
    const find = mentionFinder((nodes ?? []).filter((n) => n.name.trim() || n.aliases?.length));

    function mark() {
      const byColor = new Map<string, Range[]>();
      for (const text of textNodes(area!)) {
        for (const m of find(text.data)) {
          const range = document.createRange();
          range.setStart(text, m.start);
          range.setEnd(text, m.end);
          const color = nodeColor(m.node);
          byColor.set(color, [...(byColor.get(color) ?? []), range]);
        }
      }
      for (const name of used) if (![...byColor.keys()].some((c) => markName(c) === name)) registry!.delete(name);
      used.clear();
      let css = "";
      for (const [color, ranges] of byColor) {
        const name = markName(color);
        registry!.set(name, new Highlight(...ranges));
        used.add(name);
        css += `::highlight(${name}){background-color:${color}2e;text-decoration:underline 2px ${color};text-underline-offset:3px;}\n`;
      }
      let style = document.getElementById(STYLE_ID);
      if (!style) {
        style = document.createElement("style");
        style.id = STYLE_ID;
        document.head.appendChild(style);
      }
      style.textContent = css;
    }

    mark();
    let timer = 0;
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(mark, 250);
    });
    observer.observe(area, { characterData: true, childList: true, subtree: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      for (const name of used) registry.delete(name);
    };
  }, [root, nodes]);
}

/**
 * Finds a quoted passage in the writing area's editors, the way a note's link was made: within
 * one paragraph's text. When the passage was reworded, the start of it (its first 40 characters)
 * is tried. Returns its range, or null.
 */
export function findPassage(root: HTMLElement, quote: string): Range | null {
  const nodes = textNodes(root);
  for (const wanted of [quote.trim(), quote.trim().slice(0, 40)]) {
    if (!wanted) continue;
    for (const text of nodes) {
      const at = text.data.indexOf(wanted);
      if (at >= 0) {
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + wanted.length);
        return range;
      }
    }
  }
  return null;
}

/**
 * The passage a note's link should point at: the words right-clicked or selected, widened to
 * their sentence when they are too short to find again (a single name appears many times).
 */
export function passageFor(target: WordTarget): string {
  const text = target.text.trim();
  if (text.length >= 24) return text;
  const container = target.range.startContainer;
  if (!(container instanceof Text)) return text;
  const data = container.data;
  let start = target.range.startOffset;
  let end = target.range.endContainer === container ? target.range.endOffset : data.length;
  while (start > 0 && !/[.!?]/.test(data[start - 1])) start--;
  while (end < data.length && !/[.!?]/.test(data[end - 1] ?? "")) end++;
  const sentence = data.slice(start, end).trim();
  return sentence.length > 160 ? sentence.slice(0, 160) : sentence || text;
}

/** What was right-clicked: the words, where they are, and the node they already mean, if any. */
export interface WordTarget {
  text: string;
  range: Range;
  node?: UniverseNode;
  x: number;
  y: number;
}

/** The word (or mention, or selection) at a right-click in the writing area; null when there is none. */
export function wordAt(root: HTMLElement, x: number, y: number, nodes: UniverseNode[]): WordTarget | null {
  const selection = window.getSelection();
  const selected = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
  const find = mentionFinder(nodes);
  // A selection the right-click falls on: those words, as the author chose them.
  if (selected && !selected.collapsed && root.contains(selected.commonAncestorContainer)) {
    const box = selected.getBoundingClientRect();
    const text = selected.toString().trim();
    if (text && text.length <= 60 && !/\n/.test(text) && x >= box.left - 4 && x <= box.right + 4 && y >= box.top - 4 && y <= box.bottom + 4) {
      const node = find(text).find((m) => m.start === 0 && m.end === text.length)?.node;
      return { text, range: selected.cloneRange(), node, x, y };
    }
  }
  // Otherwise the word under the pointer: a whole mention if it is part of one ("São Salvador"), or the word itself.
  const caret = document.caretRangeFromPoint?.(x, y);
  const textNode = caret?.startContainer;
  if (!caret || !(textNode instanceof Text) || !root.contains(textNode) || !textNode.parentElement?.closest("[contenteditable=true]")) return null;
  const at = caret.startOffset;
  const data = textNode.data;
  const mention = find(data).find((m) => m.start <= at && at <= m.end);
  let start = mention?.start ?? at;
  let end = mention?.end ?? at;
  if (!mention) {
    const letter = /[\p{L}\p{N}'’-]/u;
    while (start > 0 && letter.test(data[start - 1])) start--;
    while (end < data.length && letter.test(data[end])) end++;
    while (start < end && /['’-]/.test(data[start])) start++;
    while (end > start && /['’-]/.test(data[end - 1])) end--;
  }
  if (end <= start) return null;
  const range = document.createRange();
  range.setStart(textNode, start);
  range.setEnd(textNode, end);
  return { text: data.slice(start, end), range, node: mention?.node, x, y };
}

/**
 * The right-click menu on a word in the writing: open or unlink the node it means, make it a new
 * node of a kind, link it to an existing node, or look it up in the dictionary.
 */
export function UniverseWordMenu({
  manuscriptId,
  target,
  nodes,
  notes = [],
  chapterId,
  onLookUp,
  onClose,
  onDone,
}: {
  manuscriptId: Id;
  target: WordTarget;
  nodes: UniverseNode[];
  /** The book's notes, any of which can be linked to this passage. */
  notes?: CorkNote[];
  /** The chapter the words are in, for a note's link. */
  chapterId?: Id;
  /** Opens the dictionary for the word, when it is a single word. */
  onLookUp?: () => void;
  onClose: () => void;
  /** Says what happened, e.g. "Added “Clara” to the Universe as a Character". */
  onDone: (message: string, nodeId: Id) => void;
}) {
  const { navigate, setUniverseFocus } = useApp();
  const [mode, setMode] = useState<"menu" | "new" | "link" | "note">("menu");
  const [query, setQuery] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  const word = target.text;
  const linked = target.node;
  const isName = linked ? linked.name.trim().toLowerCase() === word.toLowerCase() : false;

  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);

  function open(node: UniverseNode) {
    setUniverseFocus(node.id);
    navigate("universe");
    onClose();
  }

  async function create(kind: UniverseNodeKind) {
    const node = await createUniverseNode(manuscriptId, kind, word);
    onDone(`Added “${word}” to the Universe as a ${UNIVERSE_KIND_LABEL[kind]}.`, node.id);
    onClose();
  }

  async function link(node: UniverseNode) {
    await addAlias(node, word);
    onDone(`“${word}” now means ${node.name.trim() || "Untitled"} wherever it appears.`, node.id);
    onClose();
  }

  /** Links a note to this passage: a new one (attached to the node the words mean, if any), or one the author picks. */
  async function linkNote(note: CorkNote | null) {
    if (!chapterId) return;
    const link = { chapterId, quote: passageFor(target) };
    if (note) {
      await patchNote(note.id, { link });
      onDone("The note now links to this passage.", note.id);
    } else {
      const created = await createNote(manuscriptId, { link, nodeId: linked?.id, color: linked ? nodeColor(linked) : undefined, x: 0, y: 0 });
      onDone("A new note links to this passage. Open it to write it.", created.id);
    }
    onClose();
  }

  async function unlink(node: UniverseNode) {
    await removeAlias(node, word);
    onClose();
  }

  const q = query.trim().toLowerCase();
  const choices = nodes
    .filter((n) => n.id !== linked?.id && (!q || n.name.toLowerCase().includes(q) || (n.aliases ?? []).some((a) => a.toLowerCase().includes(q))))
    .slice(0, 8);
  const left = Math.min(target.x, window.innerWidth - 270);
  const top = Math.min(target.y, window.innerHeight - 340);
  const item = "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent";

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Universe options for ${word}`}
      className="fixed z-50 w-64 rounded-lg border border-border bg-card p-1 text-card-foreground shadow-lg"
      style={{ left, top }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      <div className="border-b border-border px-2 pb-1.5 pt-1">
        <p className="truncate font-serif text-sm font-semibold">“{word}”</p>
        {linked ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-2 rounded-full" style={{ backgroundColor: nodeColor(linked) }} />
            {linked.name.trim() || "Untitled"} · {UNIVERSE_KIND_LABEL[linked.kind]}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">Not in the Universe yet.</p>
        )}
      </div>

      {mode === "menu" ? (
        <div className="pt-1">
          {linked ? (
            <>
              <button role="menuitem" className={item} onClick={() => open(linked)}>
                <Network className="size-4" /> Open in the Universe
              </button>
              {!isName ? (
                <button role="menuitem" className={item} onClick={() => void unlink(linked)}>
                  <Unlink className="size-4" /> Stop linking “{word}”
                </button>
              ) : null}
            </>
          ) : null}
          <button role="menuitem" className={item} onClick={() => setMode("new")}>
            <Plus className="size-4" /> <span className="flex-1">New node from “{word}”</span> <ChevronRight className="size-3.5" />
          </button>
          <button role="menuitem" className={item} disabled={nodes.length === 0} onClick={() => setMode("link")}>
            <Link2 className="size-4" /> <span className="flex-1">{linked ? "Link to a different node" : "Link to an existing node"}</span>
            <ChevronRight className="size-3.5" />
          </button>
          {chapterId ? (
            <button role="menuitem" className={item} onClick={() => setMode("note")}>
              <Bookmark className="size-4" /> <span className="flex-1">Link to a note</span> <ChevronRight className="size-3.5" />
            </button>
          ) : null}
          {onLookUp ? (
            <button
              role="menuitem"
              className={item}
              onClick={() => {
                onLookUp();
                onClose();
              }}
            >
              <Search className="size-4" /> Look up in the dictionary
            </button>
          ) : null}
        </div>
      ) : mode === "note" ? (
        <div className="space-y-1 pt-1">
          <button role="menuitem" className={item} onClick={() => void linkNote(null)}>
            <Plus className="size-4" /> A new note, linked here
          </button>
          {notes.length > 0 ? (
            <>
              <p className="px-2 pt-1 text-[11px] uppercase tracking-wide text-muted-foreground">Or link a note you have</p>
              <input
                value={query}
                aria-label="Find a note to link"
                placeholder="Find a note…"
                className="w-full rounded border border-input bg-background px-2 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onChange={(e) => setQuery(e.target.value)}
              />
              {notes
                .filter((n) => !q || n.text.toLowerCase().includes(q) || (n.tags ?? []).some((t) => t.toLowerCase().includes(q)))
                .slice(-6)
                .reverse()
                .map((n) => (
                  <button key={n.id} role="menuitem" className={cn(item, "py-1")} onClick={() => void linkNote(n)}>
                    <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: noteColor(n) }} />
                    <span className="min-w-0 flex-1 truncate">{n.text.trim() || "Empty note"}</span>
                  </button>
                ))}
            </>
          ) : null}
        </div>
      ) : mode === "new" ? (
        <div className="pt-1">
          <p className="px-2 pb-1 text-[11px] uppercase tracking-wide text-muted-foreground">A new node, of the kind…</p>
          {UNIVERSE_KINDS.map((kind) => (
            <button key={kind} role="menuitem" className={item} onClick={() => void create(kind)}>
              <span className="size-2.5 rounded-full" style={{ backgroundColor: KIND_COLOR[kind] }} /> {UNIVERSE_KIND_LABEL[kind]}
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-1 pt-1">
          <input
            autoFocus
            value={query}
            aria-label="Find a node to link to"
            placeholder="Find a node…"
            className="w-full rounded border border-input bg-background px-2 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && choices[0]) void link(choices[0]);
            }}
          />
          {choices.length === 0 ? <p className="px-2 py-1 text-xs text-muted-foreground">No node matches.</p> : null}
          {choices.map((node) => (
            <button key={node.id} role="menuitem" className={cn(item, "py-1")} onClick={() => void link(node)}>
              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: nodeColor(node) }} />
              <span className="min-w-0 flex-1 truncate">{node.name.trim() || "Untitled"}</span>
              <span className="text-xs text-muted-foreground">{UNIVERSE_KIND_LABEL[node.kind]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

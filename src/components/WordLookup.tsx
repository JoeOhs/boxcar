import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Network, Search, X } from "lucide-react";
import type { Id } from "@/db/schema";
import { isSingleWord, lookupWord, type WordLookup as Lookup } from "@/lib/lookup";
import { useUniverseNodes } from "@/lib/universe";
import { useApp } from "@/state/AppState";
import { Button } from "@/components/ui/button";
import { findPassage, UniverseWordMenu, useUniverseMarks, wordAt, type WordTarget } from "@/components/UniverseWords";
import { useUniverseNotes } from "@/lib/universeNotes";

interface Picked {
  word: string;
  x: number;
  y: number;
  /** True while the word is scrolled out of the writing block's view. */
  hidden: boolean;
}

/**
 * Wraps the writing area. Select one word in the text and a "Look up" button appears
 * beside it; it opens the dictionary, thesaurus and spelling for that word. A synonym or
 * suggestion clicked in the card replaces the selected word in the text.
 * The button and the card stay pinned to the word while the writing block scrolls, and
 * hide while the word is out of view.
 */
export function WordLookupArea({
  children,
  className,
  manuscriptId,
  chapterId,
}: {
  children: ReactNode;
  className?: string;
  manuscriptId?: Id;
  /** The chapter open in the writing area: a passage linked to a note is in it. */
  chapterId?: Id;
}) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [open, setOpen] = useState(false);
  // The selected word's place in the text, kept so the card can follow it on scroll.
  const rangeRef = useRef<Range | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const hasPick = picked !== null;
  // The book's Universe: its nodes' words are marked in the writing, and a right-click links words to nodes.
  const nodes = useUniverseNodes(manuscriptId ?? "");
  useUniverseMarks(areaRef, manuscriptId ? nodes : undefined);
  const notes = useUniverseNotes(manuscriptId ?? "");
  const { navigate, setUniverseFocus, jumpTo, setJumpTo } = useApp();
  const [menu, setMenu] = useState<WordTarget | null>(null);
  // What a right-click menu action did, with the node or note to open.
  const [notice, setNotice] = useState<{ text: string; nodeId: Id } | null>(null);

  // A note's link opened this chapter: find the passage once the text is there, scroll to it and select it.
  useEffect(() => {
    if (!jumpTo || jumpTo.chapterId !== chapterId) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      const area = areaRef.current;
      tries++;
      const range = area && jumpTo.quote.trim() ? findPassage(area, jumpTo.quote) : null;
      if (!range && jumpTo.quote.trim() && tries < 20) return;
      window.clearInterval(timer);
      setJumpTo(null);
      if (!range) {
        area?.scrollTo({ top: 0 });
        return;
      }
      const editor = range.startContainer.parentElement?.closest<HTMLElement>("[contenteditable=true]");
      editor?.focus();
      range.startContainer.parentElement?.scrollIntoView({ block: "center" });
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }, 150);
    return () => window.clearInterval(timer);
  }, [jumpTo, chapterId]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** A right-click on a word opens the Universe menu for it (the word is selected, so it is clear which). */
  function openMenu(e: ReactMouseEvent) {
    if (!manuscriptId || !areaRef.current) return;
    const target = wordAt(areaRef.current, e.clientX, e.clientY, nodes ?? []);
    if (!target) return;
    e.preventDefault();
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(target.range);
    rangeRef.current = null;
    setPicked(null);
    setOpen(false);
    setMenu(target);
  }

  /** Measures where the selected word is on screen now, and whether the writing block shows it. */
  function place(word: string, range: Range): Picked {
    const box = range.getBoundingClientRect();
    const view = areaRef.current?.getBoundingClientRect();
    const hidden = view ? box.bottom < view.top || box.top > view.bottom : false;
    return { word, x: box.left, y: box.bottom, hidden };
  }

  function follow() {
    const range = rangeRef.current;
    if (range) setPicked((p) => (p ? place(p.word, range) : p));
  }

  useEffect(() => {
    if (!hasPick) return;
    window.addEventListener("resize", follow);
    return () => window.removeEventListener("resize", follow);
  }, [hasPick]);

  function readSelection() {
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? "";
    if (!selection || selection.rangeCount === 0 || !isSingleWord(text)) {
      // Selecting something else (or typing) closes the card; the next word needs its own "Look up".
      rangeRef.current = null;
      setPicked(null);
      setOpen(false);
      return;
    }
    const range = selection.getRangeAt(0).cloneRange();
    rangeRef.current = range;
    setPicked(place(text, range));
  }

  return (
    <div
      ref={areaRef}
      className={className}
      // A right-click's mouse-up is the menu's, not a selection to look up.
      onMouseUp={(e) => e.button !== 2 && readSelection()}
      onKeyUp={readSelection}
      onScroll={follow}
      onContextMenu={openMenu}
    >
      {children}
      {menu && manuscriptId ? (
        <UniverseWordMenu
          manuscriptId={manuscriptId}
          target={menu}
          nodes={nodes ?? []}
          notes={notes ?? []}
          chapterId={chapterId}
          onLookUp={
            isSingleWord(menu.text)
              ? () => {
                  rangeRef.current = menu.range;
                  setPicked(place(menu.text, menu.range));
                  setOpen(true);
                }
              : undefined
          }
          onClose={() => setMenu(null)}
          onDone={(text, nodeId) => setNotice({ text, nodeId })}
        />
      ) : null}
      {notice ? (
        <div role="status" className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-border bg-card px-4 py-2 text-sm shadow-lg">
          <Network className="size-4 shrink-0 text-muted-foreground" />
          <span>{notice.text}</span>
          <Button
            size="sm"
            variant="outline"
            className="h-7"
            onClick={() => {
              setUniverseFocus(notice.nodeId);
              navigate("universe");
            }}
          >
            Open
          </Button>
        </div>
      ) : null}
      {picked && !open && !picked.hidden ? (
        <Button
          size="sm"
          variant="secondary"
          className="fixed z-50 shadow-md"
          style={{ left: Math.max(8, Math.min(picked.x, window.innerWidth - 220)), top: picked.y + 6 }}
          // Keeps the text selection while the button is pressed.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setOpen(true)}
        >
          <Search /> Look up &ldquo;{picked.word}&rdquo;
        </Button>
      ) : null}
      {picked && open ? (
        <LookupCard
          key={picked.word}
          word={picked.word}
          anchor={{ x: picked.x, y: picked.y }}
          hidden={picked.hidden}
          onClose={() => {
            rangeRef.current = null;
            setOpen(false);
            setPicked(null);
          }}
        />
      ) : null}
    </div>
  );
}

function LookupCard({
  word,
  anchor,
  hidden,
  onClose,
}: {
  word: string;
  anchor: { x: number; y: number };
  hidden: boolean;
  onClose: () => void;
}) {
  const [result, setResult] = useState<Lookup | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    lookupWord(word)
      .then((r) => active && setResult(r))
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : "The lookup failed."));
    return () => {
      active = false;
    };
  }, [word]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** Puts a replacement in place of the selected word, if the selection is still that word. */
  function replace(text: string) {
    const selection = window.getSelection();
    if (selection && selection.toString().trim().toLowerCase() === word.toLowerCase()) {
      document.execCommand("insertText", false, text);
    }
    onClose();
  }

  const left = Math.max(8, Math.min(anchor.x, window.innerWidth - 336));
  // Always just below the word, so the card moves with it; it is hidden, not moved, once the word leaves view.
  const top = anchor.y + 6;

  return (
    <div
      role="dialog"
      aria-label={`Dictionary and thesaurus for ${word}`}
      onMouseUp={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
      // Hidden, not closed, while the word is scrolled away: the lookup is still there when it comes back.
      style={{ left, top, maxHeight: "70vh", visibility: hidden ? "hidden" : undefined }}
      className="fixed z-50 flex w-80 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-lg"
    >
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate font-serif text-base font-semibold">{result?.word ?? word}</h2>
          {result?.base ? <p className="text-xs text-muted-foreground">form of “{result.base}”</p> : null}
        </div>
        <Button size="icon" variant="ghost" className="size-7 shrink-0" title="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3 text-sm">
        {error ? <p className="text-destructive">{error}</p> : null}
        {!error && !result ? <p className="text-muted-foreground">Looking up...</p> : null}
        {result ? (
          <>
            <section className="space-y-2">
              <h3 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Dictionary</h3>
              {result.found ? (
                result.meanings.map((m, i) => (
                  <div key={`${m.partOfSpeech}-${i}`} className="space-y-1">
                    <p className="text-xs italic text-muted-foreground">{m.partOfSpeech}</p>
                    <ol className="list-decimal space-y-1 pl-5">
                      {m.definitions.map((d, j) => (
                        <li key={j}>{d}</li>
                      ))}
                    </ol>
                  </div>
                ))
              ) : (
                <p className="text-muted-foreground">Not found in the dictionary.</p>
              )}
            </section>

            {!result.found && result.spellingSuggestions.length > 0 ? (
              <section className="space-y-2">
                <h3 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Spelling</h3>
                <p className="text-xs text-muted-foreground">Did you mean? Click a word to put it in place of the selected word.</p>
                <WordChips words={result.spellingSuggestions} onPick={replace} />
              </section>
            ) : null}

            <section className="space-y-2">
              <h3 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Thesaurus</h3>
              {result.synonyms.length > 0 ? (
                <>
                  <p className="text-xs text-muted-foreground">Synonyms</p>
                  <WordChips words={result.synonyms} onPick={replace} />
                </>
              ) : (
                <p className="text-muted-foreground">No synonyms found.</p>
              )}
              {result.antonyms.length > 0 ? (
                <>
                  <p className="pt-1 text-xs text-muted-foreground">Opposites</p>
                  <WordChips words={result.antonyms} onPick={replace} />
                </>
              ) : null}
            </section>
            <p className="text-[10px] text-muted-foreground">
              {result.source === "offline" ? "From WordNet, built into Boxcar: works offline." : "From dictionaryapi.dev and Datamuse (online)."}
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}

function WordChips({ words, onPick }: { words: string[]; onPick: (word: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {words.map((w) => (
        <button
          key={w}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(w)}
          className="rounded-full border border-border px-2 py-0.5 text-xs hover:bg-accent"
        >
          {w}
        </button>
      ))}
    </div>
  );
}

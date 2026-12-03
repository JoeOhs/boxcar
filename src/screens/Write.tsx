import { useCallback, useEffect, useRef, useState, type DragEvent as ReactDragEvent, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Ghost,
  GripVertical,
  Headphones,
  Layers,
  Plus,
  Trash2,
} from "lucide-react";
import { deleteChapter, type Chapter, type ChapterKind, type Id, type Manuscript } from "@/db/schema";
import { CHAPTER_KIND_LABEL, canMoveChapter, chapterLabel, groupByPart, isPart, numberChapters } from "@/lib/chapters";
import { MANUSCRIPT_PHASE_LABEL, manuscriptPhase } from "@/lib/editing";
import { useChapters } from "@/lib/hooks";
import { moveSceneNextTo, newScene, parseScenes, sceneWords, serializeScenes, type Scene } from "@/lib/scenes";
import {
  createChapter,
  ensureScrapChapter,
  moveChapter,
  moveChapterTo,
  movePartTo,
  moveSceneToChapter,
  saveChapter,
} from "@/lib/store";
import { clearRecoveryCopy, saveRecoveryCopy } from "@/lib/draftRecovery";
import { htmlSpeech } from "@/lib/narration";
import { escapeHtml, textToParagraphs } from "@/lib/text";
import { cn } from "@/lib/utils";
import { useApp } from "@/state/AppState";
import { EditableHtml, EditorToolbar } from "@/components/RichEditor";
import { Ghostwriter } from "@/components/Ghostwriter";
import { settleFlagIfDone } from "@/lib/ghostCorrections";
import { applyProblem, applySuggestion } from "@/lib/suggestions";
import { Narrator } from "@/components/Narrator";
import { NoManuscript } from "@/components/NoManuscript";
import { ResearchPanel } from "@/components/ResearchPanel";
import { ScreenHeader } from "@/components/ScreenHeader";
import { WordLookupArea } from "@/components/WordLookup";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

const KINDS: ChapterKind[] = ["front", "chapter", "back", "scrap"];
const SCENE_DRAG_TYPE = "application/x-boxcar-scene";
/** A scene dropped on this target goes into the Scrap bin, which is made if it does not exist yet. */
const SCRAP_TARGET = "__scrap__";

interface DragState {
  id: Id;
  overId: Id | null;
  after: boolean;
}

/**
 * The state of the chapter being written: its title and its scenes. It is
 * the one place that saves the chapter, so typing, adding, removing and
 * dragging scenes (in the menu or in the writing block) can never overwrite
 * each other. Changes are written to the database shortly after each edit.
 */
function useChapterDraft(chapter: Chapter) {
  const [initial] = useState(() => parseScenes(chapter.content));
  const [title, setTitle] = useState(chapter.title);
  const [scenes, setScenes] = useState<Scene[]>(initial);
  const [selectedId, setSelectedId] = useState<Id>(initial[0].id);
  const [saved, setSaved] = useState(true);
  const [drag, setDrag] = useState<DragState | null>(null);
  // Bumped for a scene whose text was changed from outside its own text field (the Ghostwriter), so the field reloads it.
  const [revs, setRevs] = useState<Record<Id, number>>({});
  const latest = useRef({ title: chapter.title, scenes: initial });
  const timer = useRef<number | undefined>(undefined);
  const chapterId = chapter.id;

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const { title: t, scenes: s } = latest.current;
    return saveChapter(chapterId, { title: t, content: serializeScenes(s) }).then(() => {
      // Safely in the database: any copy made while the window was closing is no longer needed.
      clearRecoveryCopy(chapterId);
      setSaved(true);
    });
  }, [chapterId]);

  const commit = useCallback(
    (nextScenes: Scene[], nextTitle: string = latest.current.title) => {
      latest.current = { title: nextTitle, scenes: nextScenes };
      setScenes(nextScenes);
      setTitle(nextTitle);
      setSaved(false);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), 600);
    },
    [flush],
  );

  useEffect(() => {
    const onLeave = () => {
      if (timer.current === undefined) return;
      // The database save below is asynchronous and the closing page may not wait for it,
      // so keep a synchronous copy first; the next start restores it if needed.
      const { title: t, scenes: s } = latest.current;
      saveRecoveryCopy(chapterId, t, serializeScenes(s));
      void flush();
    };
    window.addEventListener("beforeunload", onLeave);
    window.addEventListener("pagehide", onLeave);
    return () => {
      window.removeEventListener("beforeunload", onLeave);
      window.removeEventListener("pagehide", onLeave);
      // Leaving the chapter (or the screen) must never lose the last keystrokes.
      if (timer.current !== undefined) void flush();
    };
  }, [flush, chapterId]);

  const focusScene = useCallback((id: Id) => {
    window.setTimeout(() => {
      const card = document.getElementById(`scene-${id}`);
      card?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      card?.querySelector<HTMLElement>("[contenteditable]")?.focus();
    }, 0);
  }, []);

  const select = useCallback(
    (id: Id, focus: boolean) => {
      setSelectedId(id);
      if (focus) focusScene(id);
    },
    [focusScene],
  );

  const move = useCallback(
    (id: Id, targetId: Id, after: boolean) => {
      const next = moveSceneNextTo(latest.current.scenes, id, targetId, after);
      if (next !== latest.current.scenes) commit(next);
    },
    [commit],
  );

  return {
    title,
    scenes,
    selectedId,
    revs,
    saved,
    flush,
    words: scenes.reduce((sum, s) => sum + sceneWords(s), 0),
    drag,
    setTitle: (value: string) => commit(latest.current.scenes, value),
    editScene: (id: Id, html: string) =>
      commit(latest.current.scenes.map((s) => (s.id === id ? { ...s, html } : s))),
    /** Adds text from the Ghostwriter to the end of a scene, one paragraph per line. */
    appendToScene: (id: Id, text: string) => {
      const paragraphs = textToParagraphs(text)
        .map((p) => `<p>${escapeHtml(p)}</p>`)
        .join("");
      if (!paragraphs) return;
      commit(latest.current.scenes.map((s) => (s.id === id ? { ...s, html: s.html + paragraphs } : s)));
      setRevs((r) => ({ ...r, [id]: (r[id] ?? 0) + 1 }));
    },
    renameScene: (id: Id, value: string) =>
      commit(latest.current.scenes.map((s) => (s.id === id ? { ...s, title: value } : s))),
    addScene: (afterId?: Id) => {
      const created = newScene();
      const all = latest.current.scenes;
      const at = afterId ? all.findIndex((s) => s.id === afterId) + 1 : all.length;
      commit([...all.slice(0, at), created, ...all.slice(at)]);
      select(created.id, true);
    },
    removeScene: (id: Id) => {
      const all = latest.current.scenes;
      const target = all.find((s) => s.id === id);
      if (!target || all.length < 2) return;
      if (sceneWords(target) > 0 && !window.confirm(`Delete "${target.title || "this scene"}" and its text?`)) return;
      const index = all.indexOf(target);
      commit(all.filter((s) => s.id !== id));
      if (selectedId === id) setSelectedId(all[index === 0 ? 1 : index - 1].id);
    },
    select,
    dnd: {
      start: (id: Id) => setDrag({ id, overId: null, after: false }),
      over: (overId: Id, after: boolean) =>
        setDrag((d) => (d && !(d.overId === overId && d.after === after) ? { ...d, overId, after } : d)),
      drop: () => {
        if (drag?.overId) move(drag.id, drag.overId, drag.after);
        setDrag(null);
      },
      end: () => setDrag(null),
    },
  };
}

type ChapterDraft = ReturnType<typeof useChapterDraft>;

/** Drag-and-drop wiring shared by the scene rows in the menu and the scene cards in the writing block. */
function dropTargetProps(draft: ChapterDraft, id: Id) {
  return {
    onDragOver: (e: ReactDragEvent<HTMLElement>) => {
      if (!draft.drag) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const box = e.currentTarget.getBoundingClientRect();
      draft.dnd.over(id, e.clientY > box.top + box.height / 2);
    },
    onDrop: (e: ReactDragEvent<HTMLElement>) => {
      if (!draft.drag) return;
      e.preventDefault();
      draft.dnd.drop();
    },
  };
}

function dragSourceProps(draft: ChapterDraft, id: Id, imageOf?: () => HTMLElement | null) {
  return {
    draggable: true,
    onDragStart: (e: ReactDragEvent<HTMLElement>) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData(SCENE_DRAG_TYPE, id);
      const image = imageOf?.();
      if (image) e.dataTransfer.setDragImage(image, 16, 16);
      // Changing the page inside dragstart can cancel the drag in some browsers.
      window.setTimeout(() => draft.dnd.start(id), 0);
    },
    onDragEnd: () => draft.dnd.end(),
  };
}

function dropMark(draft: ChapterDraft, id: Id): string {
  const { drag } = draft;
  if (!drag || drag.id === id || drag.overId !== id) return "";
  return drag.after ? "shadow-[0_2px_0_0_var(--color-primary)]" : "shadow-[0_-2px_0_0_var(--color-primary)]";
}

/** The scenes of the open chapter, listed in the left menu. Drag a row to reorder. */
function SceneMenu({ draft }: { draft: ChapterDraft }) {
  return (
    <div className="mb-1 ml-3 space-y-0.5 border-l border-border pl-2" aria-label="Scenes of this chapter">
      {draft.scenes.map((s, i) => (
        <div
          key={s.id}
          role="button"
          tabIndex={0}
          onClick={() => draft.select(s.id, true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") draft.select(s.id, true);
          }}
          {...dragSourceProps(draft, s.id)}
          {...dropTargetProps(draft, s.id)}
          className={cn(
            "flex cursor-grab items-center gap-1.5 rounded px-1.5 py-1 text-xs transition-colors",
            s.id === draft.selectedId ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent/50",
            draft.drag?.id === s.id && "opacity-40",
            dropMark(draft, s.id),
          )}
        >
          <GripVertical className="size-3 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{s.title || `Scene ${i + 1}`}</span>
          <span className="shrink-0 text-[10px]">{sceneWords(s).toLocaleString()}</span>
        </div>
      ))}
      <button
        onClick={() => draft.addScene()}
        className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-accent/50"
      >
        <Plus className="size-3" /> Add scene
      </button>
    </div>
  );
}

function SceneCard({
  draft,
  scene,
  index,
  chapters,
  onMoveScene,
}: {
  draft: ChapterDraft;
  scene: Scene;
  index: number;
  chapters: Chapter[];
  onMoveScene: (sceneId: Id, targetChapterId: Id) => void;
}) {
  const selected = scene.id === draft.selectedId;
  const onlyScene = draft.scenes.length < 2;
  return (
    <div
      id={`scene-${scene.id}`}
      {...dropTargetProps(draft, scene.id)}
      className={cn(
        "rounded-lg border bg-card transition-shadow",
        selected ? "border-ring ring-2 ring-ring/40" : "border-border",
        draft.drag?.id === scene.id && "opacity-40",
        dropMark(draft, scene.id),
      )}
    >
      <div className="flex items-center gap-2 border-b border-border px-2 py-1">
        <span
          {...dragSourceProps(draft, scene.id, () => document.getElementById(`scene-${scene.id}`))}
          title="Drag to move this scene"
          aria-label="Drag to move this scene"
          className="cursor-grab rounded p-1 text-muted-foreground hover:bg-accent"
        >
          <GripVertical className="size-4" />
        </span>
        <Input
          value={scene.title}
          hint={`Scene ${index + 1}`}
          aria-label="Scene name"
          onFocus={() => draft.select(scene.id, false)}
          onChange={(e) => draft.renameScene(scene.id, e.target.value)}
          className="h-7 border-0 bg-transparent px-1 text-sm font-medium shadow-none focus-visible:ring-0"
        />
        <span className="shrink-0 text-xs text-muted-foreground">{sceneWords(scene).toLocaleString()} words</span>
        <Select
          className="h-7 w-40 shrink-0"
          value=""
          aria-label="Move this scene to another chapter or the Scrap bin"
          title="Move this scene to another chapter or the Scrap bin"
          onChange={(e) => {
            const target = e.target.value;
            if (target) onMoveScene(scene.id, target);
            e.target.value = "";
          }}
        >
          <option value="">Move to...</option>
          {KINDS.map((kind) => {
            const group = chapters.filter((chapter) => chapter.kind === kind);
            if (group.length === 0) return null;
            return (
              <optgroup key={kind} label={CHAPTER_KIND_LABEL[kind]}>
                {group.map((chapter) => (
                  <option key={chapter.id} value={chapter.id}>
                    {chapter.title || "Untitled"}
                  </option>
                ))}
              </optgroup>
            );
          })}
          <option value={SCRAP_TARGET}>Scrap bin</option>
        </Select>
        <Button
          size="icon"
          variant="ghost"
          className="size-7"
          title="Add a scene below this one"
          onClick={() => draft.addScene(scene.id)}
        >
          <Plus />
        </Button>
        {/* A disabled button shows no tooltip, so the reason sits on a wrapper around it. */}
        <span title={onlyScene ? "A chapter keeps at least one scene, so its only scene cannot be deleted" : undefined}>
          <Button
            size="icon"
            variant="ghost"
            className="size-7 disabled:text-muted-foreground disabled:opacity-30"
            title="Delete this scene"
            aria-label={onlyScene ? "Delete this scene (not available: a chapter keeps at least one scene)" : "Delete this scene"}
            disabled={onlyScene}
            onClick={() => draft.removeScene(scene.id)}
          >
            <Trash2 />
          </Button>
        </span>
      </div>
      <EditableHtml
        initialHtml={scene.html}
        onChange={(html) => draft.editScene(scene.id, html)}
        onFocus={() => draft.select(scene.id, false)}
        className="px-6 py-4"
      />
    </div>
  );
}

interface ChapterDrop {
  kind: ChapterKind;
  beforeId: Id | null;
}

interface MenuProps {
  chapters: Chapter[];
  currentId: Id | undefined;
  numbers: Map<Id, number>;
  onSelect: (id: Id) => void;
  onAdd: (kind: ChapterKind) => void;
  /** Adds a part divider to the chapters section. */
  onAddPart: () => void;
  /** Moves a chapter to a section and a position; the Scrap bin is just another section. */
  onMoveChapter: (id: Id, kind: ChapterKind, beforeId: Id | null) => void;
  /**
   * The parts the author has folded away. Kept by the Write screen, not the menu: the menu is
   * rebuilt each time another chapter opens, and opening one must not unfold the others.
   */
  folded: ReadonlySet<Id>;
  onToggleFold: (id: Id) => void;
  /** Shown under the open chapter. */
  sceneList?: ReactNode;
}

/**
 * The left menu: front matter, chapters, back matter and the Scrap bin, with the open
 * chapter's scenes beneath it. When the book has parts, each part's chapters are
 * nested under it and can be folded away.
 */
function ChapterMenu({
  chapters,
  currentId,
  numbers,
  onSelect,
  onAdd,
  onAddPart,
  onMoveChapter,
  folded,
  onToggleFold: toggleFold,
  sceneList,
}: MenuProps) {
  const [dragging, setDragging] = useState<Id | null>(null);
  const [over, setOver] = useState<ChapterDrop | null>(null);
  const draggingPart = chapters.some((c) => c.id === dragging && isPart(c));

  function finish(kind: ChapterKind, beforeId: Id | null) {
    if (dragging) onMoveChapter(dragging, kind, beforeId);
    setDragging(null);
    setOver(null);
  }

  /** Drag-and-drop wiring for one row; `beforeOf` says which row a drop on it lands in front of. */
  function rowDrag(c: Chapter, kind: ChapterKind, beforeOf: (lowerHalf: boolean) => Id | null) {
    return {
      draggable: true,
      onDragStart: (e: ReactDragEvent<HTMLElement>) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("application/x-boxcar-chapter", c.id);
        window.setTimeout(() => setDragging(c.id), 0);
      },
      onDragEnd: () => {
        setDragging(null);
        setOver(null);
      },
      onDragOver: (e: ReactDragEvent<HTMLElement>) => {
        if (!dragging || dragging === c.id) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        const box = e.currentTarget.getBoundingClientRect();
        const beforeId = beforeOf(e.clientY > box.top + box.height / 2);
        if (over?.beforeId !== beforeId || over.kind !== kind) setOver({ kind, beforeId });
      },
      onDrop: (e: ReactDragEvent<HTMLElement>) => {
        if (!dragging || !over) return;
        e.preventDefault();
        e.stopPropagation();
        finish(over.kind, over.beforeId);
      },
    };
  }

  function chapterRow(c: Chapter, kind: ChapterKind) {
    return (
      <div
        key={c.id}
        {...rowDrag(c, kind, () => c.id)}
        className={cn(
          "rounded-md",
          dragging === c.id && "opacity-40",
          over?.beforeId === c.id && "shadow-[0_-2px_0_0_var(--color-primary)]",
        )}
      >
        <button
          onClick={() => onSelect(c.id)}
          title="Drag to move this chapter to another section"
          className={cn(
            "flex w-full cursor-grab items-baseline justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
            c.id === currentId ? "bg-accent font-medium" : "hover:bg-accent/50",
          )}
        >
          <span className="min-w-0 truncate">
            {numbers.has(c.id) ? `${numbers.get(c.id)}. ` : ""}
            {c.title || "Untitled"}
          </span>
          <span className="shrink-0 text-[11px] text-muted-foreground">{c.wordCount.toLocaleString()}</span>
        </button>
        {c.id === currentId ? sceneList : null}
      </div>
    );
  }

  function partRow(part: Chapter, members: Chapter[], section: Chapter[]) {
    const isFolded = folded.has(part.id) && !members.some((c) => c.id === currentId);
    const words = part.wordCount + members.reduce((sum, c) => sum + c.wordCount, 0);
    const parts = section.filter(isPart);
    const nextPart = parts[parts.indexOf(part) + 1]?.id ?? null;
    // The upper half of a part drops in front of it (the end of the part before); the lower
    // half drops at the start of this part. A dragged part always lands after this whole part.
    const beforeOf = (lowerHalf: boolean) =>
      !lowerHalf ? part.id : draggingPart ? nextPart : (members[0]?.id ?? nextPart);
    return (
      <div key={part.id} className="pt-1">
        <div
          {...rowDrag(part, "chapter", beforeOf)}
          className={cn(
            "flex items-center gap-0.5 rounded-md",
            dragging === part.id && "opacity-40",
            over?.beforeId === part.id && "shadow-[0_-2px_0_0_var(--color-primary)]",
          )}
        >
          <button
            onClick={() => toggleFold(part.id)}
            className="rounded p-0.5 text-muted-foreground hover:bg-accent/50"
            aria-label={isFolded ? "Show this part's chapters" : "Hide this part's chapters"}
            aria-expanded={!isFolded}
          >
            {isFolded ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </button>
          <button
            onClick={() => onSelect(part.id)}
            title="A part. Drag to move it with its chapters"
            className={cn(
              "flex min-w-0 flex-1 cursor-grab items-baseline justify-between gap-2 rounded-md px-1.5 py-1.5 text-left text-xs font-semibold uppercase tracking-wide transition-colors",
              part.id === currentId ? "bg-accent" : "hover:bg-accent/50",
            )}
          >
            <span className="min-w-0 truncate">{chapterLabel(part, numbers.get(part.id), "numbered-with-title")}</span>
            <span className="shrink-0 text-[11px] font-normal normal-case tracking-normal text-muted-foreground">
              {words.toLocaleString()}
            </span>
          </button>
        </div>
        {isFolded ? null : (
          <div className="ml-2 border-l border-border pl-1.5" aria-label={`Chapters in ${part.title || "this part"}`}>
            {members.map((c) => chapterRow(c, "chapter"))}
            {members.length === 0 ? <p className="px-2 py-1 text-xs text-muted-foreground">No chapters yet. Drag one here.</p> : null}
          </div>
        )}
      </div>
    );
  }

  return (
    <aside className="w-64 shrink-0 space-y-4 overflow-y-auto border-r border-border p-3">
      {KINDS.map((kind) => {
        const group = chapters
          .filter((c) => c.kind === kind)
          .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
        const sectionHovered = over?.kind === kind && over.beforeId === null;
        const hasParts = kind === "chapter" && group.some(isPart);
        return (
          <div
            key={kind}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (!sectionHovered) setOver({ kind, beforeId: null });
            }}
            onDrop={(e) => {
              if (!dragging) return;
              e.preventDefault();
              finish(kind, null);
            }}
            className={cn("rounded-md transition-colors", sectionHovered && "bg-accent/60")}
          >
            <div className="mb-1 flex items-center justify-between px-2">
              <h2 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{CHAPTER_KIND_LABEL[kind]}</h2>
              {kind === "scrap" ? null : (
                <div className="flex items-center">
                  {kind === "chapter" ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-6"
                      title="Add a part (optional): the chapters after it belong to it"
                      aria-label="Add a part"
                      onClick={onAddPart}
                    >
                      <Layers />
                    </Button>
                  ) : null}
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-6"
                    title={kind === "chapter" ? "Add a chapter" : `Add to ${CHAPTER_KIND_LABEL[kind].toLowerCase()}`}
                    aria-label={kind === "chapter" ? "Add a chapter" : `Add to ${CHAPTER_KIND_LABEL[kind].toLowerCase()}`}
                    onClick={() => onAdd(kind)}
                  >
                    <Plus />
                  </Button>
                </div>
              )}
            </div>
            {hasParts
              ? groupByPart(group).map((g) =>
                  g.part ? partRow(g.part, g.chapters, group) : g.chapters.map((c) => chapterRow(c, kind)),
                )
              : group.map((c) => chapterRow(c, kind))}
            {group.length === 0 ? (
              <p className="px-2 text-xs text-muted-foreground">
                {kind === "scrap" ? "Move a chapter or scene here." : "None yet"}
              </p>
            ) : null}
          </div>
        );
      })}
    </aside>
  );
}

/** The open chapter: its menu entry with scenes, and the writing block made of scenes. */
function ChapterDesk({
  chapter,
  manuscript,
  menu,
  ghostwriterOpen,
  researchOpen,
  listenOpen,
  onCloseListen,
  onMoveScene,
  onReload,
  onDelete,
  canMoveUp,
  canMoveDown,
  onMove,
}: {
  chapter: Chapter;
  manuscript: Manuscript;
  menu: Omit<MenuProps, "sceneList">;
  ghostwriterOpen: boolean;
  researchOpen: boolean;
  listenOpen: boolean;
  onCloseListen: () => void;
  onMoveScene: (sceneId: Id, targetChapterId: Id) => void;
  /** Reloads the chapter from the database, after a correction changed it. */
  onReload: () => void;
  /** Asks whether to delete this chapter permanently or send it to the Scrap bin. */
  onDelete: () => void;
  /** False at the top (or bottom) of the section, where the arrow has nowhere to go. */
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** Moves the chapter one place in its section (a part moves past a whole part). */
  onMove: (direction: "up" | "down") => void;
}) {
  const draft = useChapterDraft(chapter);
  const { setFlusher, pushedNote, setPushedNote, ghostRequest, setGhostRequest, setChapterId } = useApp();
  const part = isPart(chapter);
  // A part's page is one block of text; a part made from a chapter that had several scenes keeps showing them.
  const partPage = part && draft.scenes.length === 1;
  const number = menu.numbers.get(chapter.id);
  const noun = part ? "part" : "chapter";
  const eyebrow =
    chapter.kind === "chapter" ? `${part ? "Part" : "Chapter"} ${number ?? ""}`.trim() : CHAPTER_KIND_LABEL[chapter.kind];
  const selectedScene = draft.scenes.find((scene) => scene.id === draft.selectedId) ?? draft.scenes[0];
  // The chapter as it is on the page now (including unsaved typing), read aloud by the listening bar.
  const spoken = [draft.title.trim(), ...htmlSpeech(draft.scenes.map((s) => s.html).join(""))].filter(Boolean);
  // The author's scenes, mirrored live into the Ghostwriter's writing space.
  const mirroredScenes = draft.scenes.map((scene) => ({ id: scene.id, title: scene.title, html: scene.html }));

  // Bringing another book to the workspace saves the open chapter through this.
  useEffect(() => {
    setFlusher(draft.flush);
    return () => setFlusher(null);
  }, [draft.flush, setFlusher]);

  return (
    <>
      <ChapterMenu {...menu} sceneList={partPage ? undefined : <SceneMenu draft={draft} />} />
      <section className="min-w-0 flex-1">
        <div className="flex h-full min-h-0 flex-col">
          {pushedNote && pushedNote.chapterId === chapter.id ? (
            <div className="flex shrink-0 items-start gap-3 border-b border-border bg-warning/10 px-6 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Pushed from the developmental report</p>
                <p className="whitespace-pre-wrap">{pushedNote.text}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setPushedNote(null)}>
                Done
              </Button>
            </div>
          ) : null}
          {listenOpen ? <Narrator paragraphs={spoken} language={manuscript.language} onClose={onCloseListen} /> : null}
          <EditorToolbar />
          <WordLookupArea className="min-h-0 flex-1 overflow-y-auto" manuscriptId={manuscript.id} chapterId={chapter.id}>
            <div className="mx-auto max-w-2xl space-y-4 px-6 py-6">
              <header className={cn("pb-2", partPage && "pt-8 text-center")}>
                <p className="text-[11px] font-medium uppercase tracking-widest text-muted-foreground">{eyebrow}</p>
                <div className="flex items-center gap-1">
                  <Input
                    value={draft.title}
                    aria-label={`${part ? "Part" : chapter.kind === "chapter" ? "Chapter" : "Section"} title`}
                    hint={
                      part
                        ? "Part title, e.g. The Return"
                        : chapter.kind === "front"
                          ? "Title, e.g. Dedication or Foreword"
                          : chapter.kind === "back"
                            ? "Title, e.g. Acknowledgements or About the Author"
                            : "Chapter title"
                    }
                    className={cn(
                      "h-12 border-0 bg-transparent px-0 font-serif text-3xl font-semibold shadow-none focus-visible:ring-0",
                      partPage && "text-center",
                    )}
                    onChange={(e) => draft.setTitle(e.target.value)}
                  />
                  {chapter.kind === "chapter" ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="shrink-0 text-muted-foreground"
                      title={part ? "Turn this part back into a chapter" : "Turn this chapter into a part: the chapters after it will belong to it"}
                      aria-label={part ? "Turn into a chapter" : "Turn into a part"}
                      onClick={() => void draft.flush().then(() => saveChapter(chapter.id, { isPart: !part }))}
                    >
                      <Layers />
                    </Button>
                  ) : null}
                  <Button
                    size="icon"
                    variant="ghost"
                    className="shrink-0 text-muted-foreground disabled:opacity-30"
                    title={part ? "Move this part, with its chapters, before the part above" : "Move earlier in this section"}
                    aria-label={part ? "Move this part up" : "Move this chapter up"}
                    disabled={!canMoveUp}
                    onClick={() => onMove("up")}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="shrink-0 text-muted-foreground disabled:opacity-30"
                    title={part ? "Move this part, with its chapters, after the part below" : "Move later in this section"}
                    aria-label={part ? "Move this part down" : "Move this chapter down"}
                    disabled={!canMoveDown}
                    onClick={() => onMove("down")}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="shrink-0 text-muted-foreground hover:text-destructive"
                    title={`Delete ${noun}`}
                    aria-label={`Delete ${noun}`}
                    onClick={onDelete}
                  >
                    <Trash2 />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {partPage ? "" : `${draft.scenes.length} ${draft.scenes.length === 1 ? "scene" : "scenes"} · `}
                  {draft.words.toLocaleString()} words · {draft.saved ? "Saved" : "Saving..."}
                </p>
              </header>
              {partPage ? (
                <div className="rounded-lg border border-dashed border-border">
                  <p className="border-b border-dashed border-border px-6 py-2 text-xs text-muted-foreground">
                    The part's opening page (optional): an epigraph or a few lines of introduction, shown before its first chapter.
                  </p>
                  <EditableHtml
                    key={`${draft.scenes[0].id}:${draft.revs[draft.scenes[0].id] ?? 0}`}
                    initialHtml={draft.scenes[0].html}
                    onChange={(html) => draft.editScene(draft.scenes[0].id, html)}
                    onFocus={() => draft.select(draft.scenes[0].id, false)}
                    className="px-6 py-4"
                  />
                </div>
              ) : (
                <>
                  {draft.scenes.map((s, i) => (
                    <SceneCard
                      key={`${s.id}:${draft.revs[s.id] ?? 0}`}
                      draft={draft}
                      scene={s}
                      index={i}
                      chapters={menu.chapters}
                      // Save the draft first: a pending save after the move would write the moved scene back here.
                      onMoveScene={(sceneId, target) => void draft.flush().then(() => onMoveScene(sceneId, target))}
                    />
                  ))}
                  <Button variant="outline" className="w-full border-dashed" onClick={() => draft.addScene()}>
                    <Plus /> Add scene
                  </Button>
                </>
              )}
            </div>
          </WordLookupArea>
        </div>
      </section>
      {researchOpen ? <ResearchPanel manuscriptId={manuscript.id} /> : null}
      {ghostwriterOpen ? (
        <Ghostwriter
          manuscript={manuscript}
          chapterId={chapter.id}
          chapterTitle={draft.title}
          scenes={mirroredScenes}
          selectedSceneId={selectedScene?.id}
          onAppend={(sceneId, text) => {
            const target = sceneId && draft.scenes.some((scene) => scene.id === sceneId) ? sceneId : selectedScene.id;
            draft.appendToScene(target, text);
          }}
          request={ghostRequest?.mode === "passage" && ghostRequest.chapterId === chapter.id ? ghostRequest : null}
          onRequestTaken={() => setGhostRequest(null)}
          walk={
            ghostRequest?.mode === "corrections"
              ? {
                  flagId: ghostRequest.flagId,
                  onShowChapter: setChapterId,
                  // Save the typing first, change the chapter in the database, then reload it on the page.
                  onApply: async (correction) => {
                    await draft.flush();
                    const problem = applyProblem(await applySuggestion(correction));
                    if (problem) return problem;
                    await settleFlagIfDone(correction);
                    onReload();
                    return null;
                  },
                  onClose: () => setGhostRequest(null),
                }
              : null
          }
        />
      ) : null}
    </>
  );
}

/**
 * Asks what Delete should do with a chapter: send it to the Scrap bin, where it is kept out
 * of the book and can be dragged back, or delete it for good. A chapter already in the
 * Scrap bin can only be deleted for good.
 */
function DeleteChapterDialog({
  chapter,
  onCancel,
  onScrap,
  onDeleteForever,
}: {
  chapter: Chapter;
  onCancel: () => void;
  onScrap: () => void;
  onDeleteForever: () => void;
}) {
  const part = isPart(chapter);
  const inScrap = chapter.kind === "scrap";
  const name = chapter.title.trim() || "Untitled";
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onCancel}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-chapter-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-5 shadow-lg"
      >
        <h2 id="delete-chapter-title" className="font-serif text-lg font-semibold">
          Delete {part ? "part" : "chapter"} "{name}"?
        </h2>
        <div className="space-y-2 text-sm text-muted-foreground">
          {inScrap ? null : (
            <p>
              <span className="font-medium text-foreground">Send to Scrap bin</span> takes it out of the book but keeps
              every word; drag it back from the Scrap bin whenever you want it.
            </p>
          )}
          <p>
            <span className="font-medium text-foreground">Delete permanently</span> erases its text and saved revisions.
            This cannot be undone.
          </p>
          {part ? <p>Either way its chapters stay in the book and join the part before it.</p> : null}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onDeleteForever}>
            Delete permanently
          </Button>
          {inScrap ? null : (
            <Button autoFocus onClick={onScrap}>
              Send to Scrap bin
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function WriteBody({ manuscript }: { manuscript: Manuscript }) {
  const { chapterId, setChapterId, ghostRequest } = useApp();
  // A flag sent from the Edit screen opens the Ghostwriter beside the chapter.
  const [ghostwriterOpen, setGhostwriterOpen] = useState(() => ghostRequest !== null);
  useEffect(() => {
    if (ghostRequest) setGhostwriterOpen(true);
  }, [ghostRequest]);
  const [researchOpen, setResearchOpen] = useState(false);
  const [listenOpen, setListenOpen] = useState(false);
  // The chapter whose Delete was pressed: the dialog asks what to do with it.
  const [deleting, setDeleting] = useState<Chapter | null>(null);
  // Bumped after a scene has been moved between chapters, so the open chapter reloads its scenes.
  const [reload, setReload] = useState(0);
  // Folded parts in the chapter menu; lives here so opening a chapter leaves the other folds alone.
  const [folded, setFolded] = useState<ReadonlySet<Id>>(() => new Set());
  const chapters = useChapters(manuscript.id);
  const current = chapters?.find((c) => c.id === chapterId) ?? chapters?.[0];
  const numbers = numberChapters(chapters ?? []);
  const total = (chapters ?? []).reduce((sum, c) => sum + c.wordCount, 0);

  async function add(kind: ChapterKind) {
    // A new section starts untitled, so the author names it (Dedication, Foreword, Acknowledgements...).
    // Only the scrap bin has a fixed name.
    const created = await createChapter(manuscript.id, kind, kind === "scrap" ? "Scrap bin" : "");
    // A new chapter joins the end of the part being written in, not the end of the book.
    if (kind === "chapter" && current?.kind === "chapter") {
      const groups = groupByPart(chapters ?? []);
      const at = groups.findIndex((g) => g.part?.id === current.id || g.chapters.some((c) => c.id === current.id));
      const nextPart = groups[at + 1]?.part;
      if (nextPart) await moveChapterTo(created.id, "chapter", nextPart.id);
    }
    setChapterId(created.id);
  }

  async function addPart() {
    const created = await createChapter(manuscript.id, "chapter", "", "", { isPart: true });
    setChapterId(created.id);
  }

  /** Puts the chapter in the Scrap bin, out of the book but kept, and stays on it there. */
  async function scrap(chapter: Chapter) {
    setDeleting(null);
    await moveChapterTo(chapter.id, "scrap", null);
  }

  async function deleteForever(chapter: Chapter) {
    setDeleting(null);
    await deleteChapter(chapter.id);
    setChapterId(null);
  }

  async function moveChapterAction(id: Id, kind: ChapterKind, beforeId: Id | null) {
    const moving = chapters?.find((c) => c.id === id);
    if (moving && isPart(moving)) {
      // A part only lives among the chapters, and takes its chapters with it.
      if (kind === "chapter") await movePartTo(id, beforeId);
      return;
    }
    await moveChapterTo(id, kind, beforeId);
  }

  async function moveSceneAction(sceneId: Id, target: string) {
    if (!current) return;
    const to = target === SCRAP_TARGET ? (await ensureScrapChapter(manuscript.id)).id : target;
    if (to === current.id) return;
    await moveSceneToChapter(current.id, sceneId, to);
    setReload((value) => value + 1);
  }

  const menu = {
    chapters: chapters ?? [],
    currentId: current?.id,
    numbers,
    onSelect: setChapterId,
    onAdd: (kind: ChapterKind) => void add(kind),
    onAddPart: () => void addPart(),
    onMoveChapter: (id: Id, kind: ChapterKind, beforeId: Id | null) => void moveChapterAction(id, kind, beforeId),
    folded,
    onToggleFold: (id: Id) =>
      setFolded((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
  };

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader
        title="Write"
        description={`${manuscript.title}: ${total.toLocaleString()} words${manuscript.targetWordCount ? ` of ${manuscript.targetWordCount.toLocaleString()}` : ""}`}
        meta={
          <Badge
            variant="outline"
            className="shrink-0"
            title="Worked out from the editing passes. Finish the developmental pass to reach Revision, and every pass to reach Finalized."
          >
            Manuscript status: {MANUSCRIPT_PHASE_LABEL[manuscriptPhase(manuscript)]}
          </Badge>
        }
        actions={
          <>
            <Button
              variant={researchOpen ? "default" : "outline"}
              size="sm"
              aria-pressed={researchOpen}
              title={researchOpen ? "Close the research" : "Open the research repository and the Researcher"}
              onClick={() => setResearchOpen((open) => !open)}
            >
              <BookOpen /> Research
            </Button>
            <Button
              variant={listenOpen ? "default" : "outline"}
              size="sm"
              aria-pressed={listenOpen}
              title={listenOpen ? "Close the listening bar" : "Listen to the chapter to preview it"}
              onClick={() => setListenOpen((open) => !open)}
            >
              <Headphones /> Listen
            </Button>
            <Button
              variant={ghostwriterOpen ? "default" : "outline"}
              size="sm"
              aria-pressed={ghostwriterOpen}
              title={ghostwriterOpen ? "Close the Ghostwriter" : "Open the Ghostwriter's writing space beside yours"}
              onClick={() => setGhostwriterOpen((open) => !open)}
            >
              <Ghost /> Ghostwriter
            </Button>
          </>
        }
      />
      {deleting ? (
        <DeleteChapterDialog
          chapter={deleting}
          onCancel={() => setDeleting(null)}
          onScrap={() => void scrap(deleting)}
          onDeleteForever={() => void deleteForever(deleting)}
        />
      ) : null}
      <div className="flex min-h-0 flex-1">
        {chapters === undefined ? null : current ? (
          <ChapterDesk
            key={`${current.id}:${reload}`}
            chapter={current}
            manuscript={manuscript}
            menu={menu}
            ghostwriterOpen={ghostwriterOpen}
            researchOpen={researchOpen}
            listenOpen={listenOpen}
            onCloseListen={() => setListenOpen(false)}
            onMoveScene={(sceneId, target) => void moveSceneAction(sceneId, target)}
            onReload={() => setReload((value) => value + 1)}
            onDelete={() => setDeleting(current)}
            canMoveUp={canMoveChapter(chapters, current, "up")}
            canMoveDown={canMoveChapter(chapters, current, "down")}
            onMove={(direction) => void moveChapter(current.id, direction)}
          />
        ) : (
          <>
            <ChapterMenu {...menu} />
            <section className="min-w-0 flex-1">
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                <h2 className="font-serif text-xl font-semibold">Nothing written yet</h2>
                <p className="max-w-sm text-sm text-muted-foreground">
                  Add your first chapter, or open an item in the Universe's Outline and choose Start writing this.
                </p>
                <Button onClick={() => void add("chapter")}>
                  <Plus /> Add first chapter
                </Button>
              </div>
            </section>
            {researchOpen ? <ResearchPanel manuscriptId={manuscript.id} /> : null}
            {ghostwriterOpen ? (
              <Ghostwriter
                manuscript={manuscript}
                chapterId={null}
                chapterTitle=""
                scenes={[]}
                onAppend={() => undefined}
              />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

export function Write() {
  const { manuscript } = useApp();
  if (!manuscript) return <NoManuscript />;
  return <WriteBody key={manuscript.id} manuscript={manuscript} />;
}

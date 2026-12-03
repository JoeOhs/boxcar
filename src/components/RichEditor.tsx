import { useLayoutEffect, useRef, type ClipboardEvent, type ReactNode } from "react";
import { Bold, Heading2, Italic, List, ListOrdered, Minus, Quote, Redo2, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

function Tool({ label, command, value, children }: { label: string; command: string; value?: string; children: ReactNode }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      title={label}
      aria-label={label}
      // Keep the text selection while the toolbar is used.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => document.execCommand(command, false, value)}
    >
      {children}
    </Button>
  );
}

/** Formatting buttons (bold, italic, headings, quotes, lists, scene breaks). They act on the text field that has focus. */
export function EditorToolbar() {
  return (
    <div className="flex shrink-0 items-center gap-0.5 border-b border-border px-4 py-1.5">
      <Tool label="Bold" command="bold"><Bold /></Tool>
      <Tool label="Italic" command="italic"><Italic /></Tool>
      <Tool label="Heading" command="formatBlock" value="h2"><Heading2 /></Tool>
      <Tool label="Quote" command="formatBlock" value="blockquote"><Quote /></Tool>
      <Tool label="Normal paragraph" command="formatBlock" value="p"><span className="text-xs font-semibold">P</span></Tool>
      <Tool label="Bulleted list" command="insertUnorderedList"><List /></Tool>
      <Tool label="Numbered list" command="insertOrderedList"><ListOrdered /></Tool>
      <Tool label="Scene break" command="insertHorizontalRule"><Minus /></Tool>
      <div className="mx-1 h-5 w-px bg-border" />
      <Tool label="Undo" command="undo"><Undo2 /></Tool>
      <Tool label="Redo" command="redo"><Redo2 /></Tool>
    </div>
  );
}

interface Props {
  /** The text the field starts with. Give it a `key` to switch documents. */
  initialHtml: string;
  onChange: (html: string) => void;
  onFocus?: () => void;
  className?: string;
}

const INLINE = new Set(["B", "STRONG", "I", "EM", "U", "S", "SPAN", "A", "BR", "SUB", "SUP", "CODE", "MARK", "SMALL"]);

/**
 * Wraps text that sits directly in the editor, outside any paragraph, into paragraphs: one for
 * each run of loose text and inline formatting. The browser leaves the first words typed into an
 * empty editor loose (it only starts paragraphs on Enter), and a loose run has no paragraph style
 * and runs into the paragraph after it. The caret stays where it was. Returns true if it changed anything.
 */
export function wrapLooseText(root: HTMLElement): boolean {
  const selection = root.ownerDocument.getSelection();
  const keep = selection && selection.rangeCount > 0 && root.contains(selection.anchorNode)
    ? { anchor: selection.anchorNode!, anchorOffset: selection.anchorOffset, focus: selection.focusNode!, focusOffset: selection.focusOffset }
    : null;
  let changed = false;
  let run: Node[] = [];
  const flush = () => {
    if (run.some((n) => (n.textContent ?? "").trim())) {
      const p = root.ownerDocument.createElement("p");
      root.insertBefore(p, run[0]);
      for (const n of run) p.appendChild(n);
      changed = true;
    }
    run = [];
  };
  for (const node of Array.from(root.childNodes)) {
    const loose = node.nodeType === Node.TEXT_NODE || (node instanceof HTMLElement && INLINE.has(node.tagName));
    if (loose) run.push(node);
    else flush();
  }
  flush();
  if (changed && keep && root.contains(keep.anchor) && root.contains(keep.focus)) {
    selection!.setBaseAndExtent(keep.anchor, keep.anchorOffset, keep.focus, keep.focusOffset);
  }
  return changed;
}

/** One editable block of manuscript text. */
export function EditableHtml({ initialHtml, onChange, onFocus, className }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (ref.current) {
      ref.current.innerHTML = initialHtml;
      // Text saved outside a paragraph (before this was fixed) is put back into one.
      wrapLooseText(ref.current);
    }
    document.execCommand("defaultParagraphSeparator", false, "p");
    // Runs once per document: the parent re-mounts this component with a new key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** An empty editor gets an empty paragraph to type into, so the first words are a paragraph too. */
  function startParagraph() {
    const root = ref.current;
    if (!root || root.textContent?.trim() || root.querySelector("p, h1, h2, h3, blockquote, ul, ol, hr")) return;
    root.innerHTML = "<p><br></p>";
    const range = document.createRange();
    range.setStart(root.firstChild!, 0);
    range.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  /** Leaving an editor still empty takes the empty paragraph away again, so the "Start writing..." hint shows. */
  function endEmpty() {
    const root = ref.current;
    if (root && !root.textContent?.trim() && /^(<p><br><\/p>)?$/.test(root.innerHTML)) root.innerHTML = "";
  }

  function handlePaste(e: ClipboardEvent<HTMLDivElement>) {
    // Paste as plain text so pasted fonts and colours never leak into the book.
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain");
    document.execCommand("insertText", false, text);
  }

  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      data-hint="Start writing..."
      onInput={(e) => {
        wrapLooseText(e.currentTarget);
        onChange(e.currentTarget.innerHTML);
      }}
      onFocus={() => {
        startParagraph();
        onFocus?.();
      }}
      onBlur={endEmpty}
      onPaste={handlePaste}
      className={cn("editor-surface prose-manuscript min-h-24", className)}
    />
  );
}

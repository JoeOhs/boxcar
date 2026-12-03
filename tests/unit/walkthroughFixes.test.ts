import { describe, expect, it } from "vitest";
import { wrapLooseText } from "@/components/RichEditor";
import { genreById } from "@/lib/genres";
import { goalFollowsGenre, goalWordCount } from "@/lib/store";

// Two defects found by walking through PR #1's test plan as a new author (2026-12-03).

describe("a new book's word-count goal", () => {
  it("a short story or novella keeps its type's goal; only a full-length book takes its genre's", () => {
    const literary = genreById("literary");
    expect(goalWordCount(literary, "short-story")).toBe(5000);
    expect(goalWordCount(literary, "novella")).toBe(30000);
    expect(goalWordCount(literary, "novel")).toBe(literary!.targetWords);
    expect(goalWordCount(literary, "series")).toBe(literary!.targetWords);
    expect(goalWordCount(undefined, "novel")).toBeGreaterThan(0);
    expect([goalFollowsGenre(literary, "short-story"), goalFollowsGenre(literary, "novel"), goalFollowsGenre(undefined, "novel")]).toEqual([false, true, false]);
  });
});

describe("the first words typed into an empty scene", () => {
  it("text left outside any paragraph is wrapped into one, with its inline formatting, and the caret kept", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    root.innerHTML = "The tide came in at <b>midnight</b>.<p>She filled the cup.</p>";
    const text = root.firstChild as Text;
    getSelection()!.setBaseAndExtent(text, 5, text, 5);
    expect(wrapLooseText(root)).toBe(true);
    expect(root.innerHTML).toBe("<p>The tide came in at <b>midnight</b>.</p><p>She filled the cup.</p>");
    expect([getSelection()!.anchorNode, getSelection()!.anchorOffset]).toEqual([text, 5]);
    expect(wrapLooseText(root)).toBe(false);
    root.remove();
  });

  it("each loose run between paragraphs becomes its own paragraph; blank space alone is left be", () => {
    const root = document.createElement("div");
    root.innerHTML = "one<p>two</p>three<hr>   ";
    wrapLooseText(root);
    expect(root.innerHTML).toBe("<p>one</p><p>two</p><p>three</p><hr>   ");
  });
});

import type { ResearchNote } from "@/db/schema";

/**
 * Choosing what the Ghostwriter reads from the research. Sending every item whole would cost
 * too much, and cutting each one short hid most of it. Instead every kept item is split into
 * passages, and for each request the passages that share the most telling words with it
 * (names, places, dates, terms) are sent, up to a fixed budget, after a short summary card of
 * every item. Any passage of any item can reach the Ghostwriter when it bears on the request.
 * The scoring runs on this computer, with no AI and no connection.
 */

/** Most text sent from the research with one request, cards and passages together, in characters. */
export const RESEARCH_BUDGET = 12000;
/** Most of that taken by the summary cards, so the passages always keep most of the room. */
const CARDS_BUDGET = 3500;
/** About how long a passage is, in characters. */
const PASSAGE_SIZE = 1000;
/** Most passages from any one item, so one long file cannot fill the whole budget. */
const PASSAGES_PER_ITEM = 6;
/** The longest a card is shown, in characters. */
export const CARD_LIMIT = 400;

export interface Passage {
  noteId: string;
  /** The item's title, then the heading the passage sits under, e.g. "Muay Thai camps · Daily life". */
  label: string;
  /** The heading it sits under ("" for none). Scored with the text; the item's title is not, as every passage of an item shares it. */
  heading: string;
  text: string;
}

export interface ResearchUse {
  noteId: string;
  title: string;
  passages: number;
}

// Common English words that say nothing about what a passage is about.
const STOP = new Set(
  (
    "the and for are but not you all any can had her was one our out has him his how its may new now old see two way who did " +
    "get got let say she too use that with have this will your from they know want been good much some time very when come here " +
    "just like long make many more only over such take than them well were what into also back after first even most other " +
    "these think where which while about could their there would should because before being between through during without " +
    "write writing chapter scene story book please words word about again around might still those every then them each"
  ).split(" "),
);

/** The words of a text that can match: lower case, accents set aside, common words left out, plurals made singular. */
export function words(text: string): string[] {
  const out: string[] = [];
  const plain = text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  for (const raw of plain.split(/[^\p{L}\p{N}]+/u)) {
    let w = raw.replace(/'s$/, "");
    if (/^\d+$/.test(w) ? w.length < 2 : w.length < 3) continue;
    if (STOP.has(w)) continue;
    if (w.length > 4 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`;
    else if (w.length > 4 && /(ss|x|ch|sh)es$/.test(w)) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    out.push(w);
  }
  return out;
}

/** Splits a long paragraph at sentence ends into pieces of about PASSAGE_SIZE. */
function splitLong(paragraph: string): string[] {
  if (paragraph.length <= PASSAGE_SIZE * 1.6) return [paragraph];
  const sentences = paragraph.match(/[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g) ?? [paragraph];
  const pieces: string[] = [];
  let piece = "";
  for (const s of sentences) {
    if (piece && piece.length + s.length > PASSAGE_SIZE) {
      pieces.push(piece.trim());
      piece = "";
    }
    piece += s;
  }
  if (piece.trim()) pieces.push(piece.trim());
  return pieces;
}

/** A research item cut into passages along its headings and paragraphs, each labelled with the heading it sits under. */
export function passagesOf(note: ResearchNote): Passage[] {
  const passages: Passage[] = [];
  const title = note.title || "Untitled research";
  let heading = "";
  let run: string[] = [];
  const flush = () => {
    const text = run.join("\n\n").trim();
    run = [];
    if (text) passages.push({ noteId: note.id, label: heading ? `${title} · ${heading}` : title, heading, text });
  };
  for (const block of note.content.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    const lines = block.trim().split("\n");
    const headingLine = /^#{1,6}\s+(.*)$/.exec(lines[0] ?? "");
    if (headingLine) {
      flush();
      heading = headingLine[1].replace(/#+\s*$/, "").trim();
      lines.shift();
    }
    for (const piece of splitLong(lines.join("\n").trim())) {
      if (!piece) continue;
      if (run.length > 0 && run.join("\n\n").length + piece.length > PASSAGE_SIZE) flush();
      run.push(piece);
    }
  }
  flush();
  return passages;
}

/**
 * Scores passages against a request with BM25, the usual measure in search engines: a word
 * counts for more the rarer it is across the research, and repeating it in one passage helps
 * less each time. Returns the passages that share at least one word with the request, best first.
 */
export function rankPassages(passages: Passage[], query: string): Passage[] {
  const asked = new Map<string, number>();
  for (const w of words(query)) asked.set(w, Math.min(3, (asked.get(w) ?? 0) + 1));
  if (asked.size === 0 || passages.length === 0) return [];

  // The item's title would match every one of its passages alike, so it is left out of the score.
  const docs = passages.map((p) => words(`${p.heading} ${p.text}`));
  const average = docs.reduce((sum, d) => sum + d.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) if (asked.has(w)) df.set(w, (df.get(w) ?? 0) + 1);

  const k1 = 1.2;
  const b = 0.75;
  const scored = docs.map((d, i) => {
    const tf = new Map<string, number>();
    for (const w of d) if (asked.has(w)) tf.set(w, (tf.get(w) ?? 0) + 1);
    let score = 0;
    for (const [w, weight] of asked) {
      const f = tf.get(w);
      if (!f) continue;
      const n = df.get(w) ?? 0;
      const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
      score += weight * idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.length) / average)));
    }
    return { passage: passages[i], score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((x, y) => y.score - x.score)
    .map((s) => s.passage);
}

/** The card shown for an item: its summary card if it has one, otherwise the start of its text. */
function cardOf(note: ResearchNote): string {
  const card = note.card?.text.trim() || note.content.trim().replace(/^#+\s+.*\n+/, "").replace(/\s+/g, " ");
  return card.length > CARD_LIMIT ? `${card.slice(0, CARD_LIMIT - 1).trimEnd()}…` : card;
}

/**
 * The research the Ghostwriter reads with one request: a card for every kept item the author
 * has shared with it, then the passages that bear most on the request, until the budget is
 * spent. `query` is what the request is about (the author's prompt, a flag, the scene so far).
 * Returns the text and what was used, so the answer can say which research it read.
 */
export function researchFor(notes: ResearchNote[], query: string, budget = RESEARCH_BUDGET): { text: string; used: ResearchUse[] } {
  const shared = notes.filter((n) => !n.status && n.shareWithGhostwriter && n.content.trim());
  if (shared.length === 0) return { text: "", used: [] };

  const cards: string[] = [];
  let cardRoom = Math.min(CARDS_BUDGET, budget / 2);
  for (const note of shared) {
    const line = `- [${note.kind}] ${note.title || "Untitled"}${note.url ? ` (${note.url})` : ""}: ${cardOf(note)}`;
    // Past the cards' share, an item is still named, so the Ghostwriter knows it exists.
    const fitted = line.length <= cardRoom ? line : `- [${note.kind}] ${note.title || "Untitled"}`;
    cards.push(fitted);
    cardRoom -= fitted.length;
  }

  let room = budget - cards.join("\n").length;
  const taken: Passage[] = [];
  const perItem = new Map<string, number>();
  for (const passage of rankPassages(shared.flatMap(passagesOf), query)) {
    if ((perItem.get(passage.noteId) ?? 0) >= PASSAGES_PER_ITEM) continue;
    const size = passage.label.length + passage.text.length + 4;
    if (size > room) continue;
    taken.push(passage);
    perItem.set(passage.noteId, (perItem.get(passage.noteId) ?? 0) + 1);
    room -= size;
  }

  const parts = [
    "Research the author keeps for this book. Use it as background; do not quote it unless asked.",
    `WHAT EACH RESEARCH ITEM COVERS:\n${cards.join("\n")}`,
  ];
  if (taken.length > 0) {
    parts.push(`PASSAGES FROM THE RESEARCH THAT BEAR ON THIS REQUEST:\n\n${taken.map((p) => `[${p.label}]\n${p.text}`).join("\n\n")}`);
  }
  const used = shared.map((n) => ({ noteId: n.id, title: n.title || "Untitled", passages: perItem.get(n.id) ?? 0 }));
  return { text: parts.join("\n\n"), used };
}

/** What the Ghostwriter read, in words: "Used research: Muay Thai camps (2 passages) · summaries of 3 items". */
export function describeUse(used: ResearchUse[]): string {
  if (used.length === 0) return "";
  const read = used.filter((u) => u.passages > 0).map((u) => `${u.title} (${u.passages} ${u.passages === 1 ? "passage" : "passages"})`);
  const cards = `${used.length === 1 ? "the summary of 1 item" : `summaries of ${used.length} items`}`;
  return read.length > 0 ? `Used research: ${read.join(", ")} · ${cards}` : `Used research: ${cards} (no passage matched this request)`;
}

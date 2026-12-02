// Builds the offline dictionary and thesaurus (public/dictionary/wordnet.json) from WordNet 3.1,
// which the wordnet-db development package ships as Princeton's original data files. Run by the
// Vite config before the dev server or a build starts, and only when the file is missing or older
// than this script. The app loads the file the first time a word is looked up.
//
// The file holds, for every word, its meanings (WordNet "synsets") in order of how common they are.
// Each meaning has its part of speech, a definition (WordNet's gloss without its example sentences),
// the words that share it (synonyms), its opposites, and, for adjectives, the meanings it is
// "similar to" (WordNet's way of grouping adjective synonyms).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DICTIONARY_FILE = path.join(root, "public", "dictionary", "wordnet.json");
const SOURCE = path.join(root, "node_modules", "wordnet-db", "dict");
const POS_FILES = [
  ["noun", "n"],
  ["verb", "v"],
  ["adj", "a"],
  ["adv", "r"],
];

/** WordNet writes spaces as underscores and marks some adjectives with (a), (p) or (ip). */
function lemma(raw) {
  return raw.replace(/\((?:a|p|ip)\)$/, "").replace(/_/g, " ").toLowerCase();
}

/** The definition part of a gloss: everything before its quoted example sentences. */
function definition(gloss) {
  const cut = gloss.search(/;\s*"/);
  return (cut === -1 ? gloss : gloss.slice(0, cut)).replace(/^"|"$/g, "").trim();
}

function* lines(file) {
  for (const line of fs.readFileSync(file, "latin1").split("\n")) {
    // License text at the top of every file starts with two spaces.
    if (line && !line.startsWith("  ")) yield line;
  }
}

export function buildDictionary(source = SOURCE) {
  // 1. Every synset, keyed by part of speech and byte offset (how WordNet's pointers name them).
  const synsets = [];
  const byOffset = new Map();
  for (const [file, pos] of POS_FILES) {
    for (const line of lines(path.join(source, `data.${file}`))) {
      const [head, gloss = ""] = line.split(" | ");
      const f = head.trim().split(" ");
      const offset = f[0];
      const type = f[2];
      const wordCount = parseInt(f[3], 16);
      const members = [];
      for (let i = 0; i < wordCount; i++) members.push(lemma(f[4 + i * 2]));
      let at = 4 + wordCount * 2;
      const pointerCount = parseInt(f[at], 10);
      at++;
      const pointers = [];
      for (let i = 0; i < pointerCount; i++, at += 4) {
        const [symbol, target, targetPos, sourceTarget] = f.slice(at, at + 4);
        if (symbol === "!" || symbol === "&") pointers.push({ symbol, target, targetPos: targetPos === "s" ? "a" : targetPos, sourceTarget });
      }
      const id = synsets.length;
      synsets.push({ pos: type === "s" ? "a" : type, members, definition: definition(gloss), pointers });
      byOffset.set(`${pos}:${offset}`, id);
    }
  }

  // 2. Every word, with its meanings in WordNet's order (most common first) and how often it was seen in WordNet's tagged texts.
  const senses = new Map();
  const counts = new Map();
  for (const [file, pos] of POS_FILES) {
    for (const line of lines(path.join(source, `index.${file}`))) {
      const f = line.trim().split(" ");
      const word = lemma(f[0]);
      const pointerCount = parseInt(f[3], 10);
      const senseCount = parseInt(f[4 + pointerCount], 10);
      const tagged = parseInt(f[5 + pointerCount], 10);
      const offsets = f.slice(6 + pointerCount, 6 + pointerCount + senseCount);
      const list = senses.get(word) ?? [];
      for (const offset of offsets) {
        const id = byOffset.get(`${pos}:${offset}`);
        if (id !== undefined) list.push(id);
      }
      senses.set(word, list);
      counts.set(word, (counts.get(word) ?? 0) + (Number.isFinite(tagged) ? tagged : 0));
    }
  }

  const words = [...senses.keys()].sort();
  const index = new Map(words.map((w, i) => [w, i]));
  const wordId = (w) => index.get(w) ?? -1;

  // 3. Compact rows: [part of speech, definition, member word ids, opposites as [from member (0 = all), word id], similar synset ids].
  const rows = synsets.map((s) => {
    const opposites = [];
    const similar = [];
    for (const p of s.pointers) {
      const target = byOffset.get(`${p.targetPos}:${p.target}`);
      if (target === undefined) continue;
      if (p.symbol === "&") similar.push(target);
      else {
        const from = parseInt(p.sourceTarget.slice(0, 2), 16);
        const to = parseInt(p.sourceTarget.slice(2), 16);
        const targetWords = to === 0 ? synsets[target].members : [synsets[target].members[to - 1]];
        for (const w of targetWords) if (wordId(w) >= 0) opposites.push([from, wordId(w)]);
      }
    }
    return [s.pos, s.definition, s.members.map(wordId).filter((i) => i >= 0), opposites, similar];
  });

  return {
    version: 1,
    source: "WordNet 3.1, Princeton University (wordnet-db)",
    words,
    counts: words.map((w) => counts.get(w) ?? 0),
    senses: words.map((w) => senses.get(w)),
    synsets: rows,
  };
}

/** Writes the dictionary file if it is missing or older than this script. Returns true when it was written. */
export function ensureDictionary({ force = false } = {}) {
  const script = fileURLToPath(import.meta.url);
  if (!force && fs.existsSync(DICTIONARY_FILE) && fs.statSync(DICTIONARY_FILE).mtimeMs >= fs.statSync(script).mtimeMs) return false;
  if (!fs.existsSync(SOURCE)) throw new Error("The WordNet data (the wordnet-db development package) is missing. Run npm install.");
  const data = buildDictionary();
  fs.mkdirSync(path.dirname(DICTIONARY_FILE), { recursive: true });
  fs.writeFileSync(DICTIONARY_FILE, JSON.stringify(data));
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ensureDictionary({ force: true });
  const size = fs.statSync(DICTIONARY_FILE).size;
  console.log(`Wrote ${path.relative(root, DICTIONARY_FILE)} (${(size / 1e6).toFixed(1)} MB)`);
}

import { IRREGULAR, IRREGULAR_POS } from "./irregularWords";

/**
 * The offline dictionary and thesaurus: WordNet 3.1, made into public/dictionary/wordnet.json by
 * scripts/build-dictionary.mjs. It is loaded the first time a word is looked up, then kept in
 * memory, and works with no connection. WordNet lists base forms only ("run", not "running"),
 * so an inflected word is traced back to its base form first.
 */

/** [part of speech, definition, member word ids, opposites as [from member (1-based, 0 = all), word id], similar synset ids]. */
type SynsetRow = [string, string, number[], [number, number][], number[]];

export interface DictionaryData {
  version: number;
  words: string[];
  /** How often each word was seen in WordNet's tagged texts: a rough measure of how common it is. */
  counts: number[];
  /** Each word's meanings, as synset ids, most common first. */
  senses: number[][];
  synsets: SynsetRow[];
}

export interface DictionaryEntry {
  /** The dictionary word the looked-up word was traced to ("run" for "running"). */
  word: string;
  meanings: { partOfSpeech: string; definitions: string[] }[];
  synonyms: string[];
  antonyms: string[];
}

const POS_NAME: Record<string, string> = { n: "noun", v: "verb", a: "adjective", r: "adverb" };
/** Most definitions shown per part of speech. */
const DEFINITIONS_PER_POS = 4;

export class Dictionary {
  private readonly index: Map<string, number>;

  constructor(private readonly data: DictionaryData) {
    this.index = new Map(data.words.map((w, i) => [w, i]));
  }

  has(word: string): boolean {
    return this.index.has(word);
  }

  /** The dictionary words a form can come from, most likely first: the word itself, an irregular form's base, then regular endings undone. */
  baseForms(word: string): string[] {
    const w = word.toLowerCase().replace(/’/g, "'");
    const out: string[] = [];
    const add = (candidate: string) => {
      if (candidate.length > 1 && this.index.has(candidate) && !out.includes(candidate)) out.push(candidate);
    };
    add(w);
    for (const base of IRREGULAR.get(w) ?? []) add(base);
    add(w.replace(/'s$|s'$/, ""));
    // WordNet's own rules for regular endings, by part of speech.
    const rules: [string, string][] = [
      ["ies", "y"], ["ses", "s"], ["xes", "x"], ["zes", "z"], ["ches", "ch"], ["shes", "sh"], ["men", "man"], ["s", ""],
      ["es", "e"], ["es", ""], ["ed", "e"], ["ed", ""], ["ing", "e"], ["ing", ""], ["ied", "y"], ["ying", "ie"],
      ["er", ""], ["est", ""], ["er", "e"], ["est", "e"], ["ier", "y"], ["iest", "y"], ["ily", "y"], ["ly", ""],
    ];
    for (const [ending, replacement] of rules) {
      if (!w.endsWith(ending) || w.length <= ending.length + 1) continue;
      const stem = w.slice(0, -ending.length);
      add(stem + replacement);
      // A doubled last consonant: "running" → "runn" → "run", "bigger" → "big".
      if (replacement === "" && /([b-df-hj-np-tv-z])\1$/.test(stem)) add(stem.slice(0, -1));
    }
    return out;
  }

  /**
   * A word's dictionary entry, traced to its base form; null when WordNet doesn't have it.
   * A word that is in WordNet but also an inflection of another ("running": a noun and an
   * adjective, and a form of the verb "run") also gets that word's other parts of speech.
   */
  lookup(word: string): DictionaryEntry | null {
    const bases = this.baseForms(word);
    if (bases.length === 0) return null;
    const { words, senses, synsets } = this.data;
    const byPos = new Map<string, string[]>();
    const synonyms: string[] = [];
    const antonyms: string[] = [];
    const addTo = (list: string[], w: string) => {
      if (!bases.includes(w) && !list.includes(w)) list.push(w);
    };

    // A form says which part of speech it is: "ran" and "walked" are verbs, "biggest" an adjective. Those meanings lead.
    const w = word.toLowerCase();
    const prefer =
      bases[0] === w ? undefined : (IRREGULAR_POS.get(w) ?? (/(ed|ing)$/.test(w) ? "v" : /(er|est)$/.test(w) ? "a" : undefined));
    const ordered = (list: number[]) => (prefer ? [...list].sort((x, y) => Number(synsets[y][0] === prefer) - Number(synsets[x][0] === prefer)) : list);

    bases.slice(0, 2).forEach((base, n) => {
      const id = this.index.get(base)!;
      const before = new Set(byPos.keys());
      for (const sid of ordered(senses[id])) {
        const [pos, definition, members, opposites, similar] = synsets[sid];
        const name = POS_NAME[pos] ?? pos;
        // The second word only adds the parts of speech the first doesn't have.
        if (n > 0 && before.has(name)) continue;
        const defs = byPos.get(name) ?? [];
        if (defs.length < DEFINITIONS_PER_POS && definition) defs.push(definition);
        byPos.set(name, defs);
        for (const m of members) addTo(synonyms, words[m]);
        // An adjective's near-synonyms are the meanings it is "similar to".
        for (const s of similar) for (const m of synsets[s][2]) addTo(synonyms, words[m]);
        const position = members.indexOf(id) + 1;
        for (const [from, target] of opposites) if (from === 0 || from === position) addTo(antonyms, words[target]);
      }
    });
    return {
      word: bases[0],
      meanings: [...byPos].map(([partOfSpeech, definitions]) => ({ partOfSpeech, definitions })),
      synonyms,
      antonyms,
    };
  }

  /**
   * Real words close to a misspelling: at most two letters added, removed, changed or swapped,
   * closest first, then the most common. Single words only.
   */
  suggestions(word: string, limit = 8): string[] {
    const w = word.toLowerCase();
    const found: { word: string; distance: number; count: number }[] = [];
    this.data.words.forEach((candidate, i) => {
      if (Math.abs(candidate.length - w.length) > 2 || candidate === w || /[\s.]/.test(candidate)) return;
      const distance = editDistance(w, candidate, 2);
      if (distance <= 2) found.push({ word: candidate, distance, count: this.data.counts[i] + (candidate[0] === w[0] ? 0.5 : 0) });
    });
    return found
      .sort((a, b) => a.distance - b.distance || b.count - a.count || a.word.localeCompare(b.word))
      .slice(0, limit)
      .map((f) => f.word);
  }
}

/** Letters added, removed, changed or two side by side swapped (Damerau–Levenshtein); stops early past `max`. */
export function editDistance(a: string, b: string, max: number): number {
  const rows: number[][] = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(rows[i - 1][j] + 1, row[j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, rows[i - 2][j - 2] + 1);
      row.push(d);
      best = Math.min(best, d);
    }
    if (best > max) return max + 1;
    rows.push(row);
  }
  return rows[a.length][b.length];
}

let loading: Promise<Dictionary> | null = null;

/** The offline dictionary, loaded once (the first lookup fetches it from the app's own files). */
export function loadDictionary(url = `${import.meta.env.BASE_URL}dictionary/wordnet.json`): Promise<Dictionary> {
  loading ??= fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error(`The dictionary file answered ${response.status}.`);
      return response.json() as Promise<DictionaryData>;
    })
    .then((data) => new Dictionary(data))
    .catch((e: unknown) => {
      loading = null;
      throw e;
    });
  return loading;
}

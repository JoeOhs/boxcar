import { loadDictionary, type Dictionary } from "./dictionary";

/**
 * Dictionary, thesaurus and spelling for one word the author has selected. The words come from
 * the offline dictionary (WordNet, bundled with the app: src/lib/dictionary.ts), so a lookup works
 * with no connection. Only a word WordNet doesn't have (a newer or rarer word) is asked of the free
 * online services, dictionaryapi.dev for definitions and Datamuse for synonyms, when there is a
 * connection; otherwise the offline spelling suggestions are given.
 */

export interface WordMeaning {
  partOfSpeech: string;
  definitions: string[];
}

export interface WordLookup {
  word: string;
  /** The dictionary word it was traced to, when different ("run" for "ran"). */
  base?: string;
  /** True when the dictionary has the word. When false, the spelling suggestions are the useful part. */
  found: boolean;
  meanings: WordMeaning[];
  synonyms: string[];
  antonyms: string[];
  spellingSuggestions: string[];
  /** Where the answer came from: the bundled dictionary, or the online services. */
  source: "offline" | "online";
}

const DICTIONARY_URL = "https://api.dictionaryapi.dev/api/v2/entries/en/";
const DATAMUSE_WORDS_URL = "https://api.datamuse.com/words";

/** A single word: letters, with an apostrophe or hyphen allowed inside it. */
export function isSingleWord(text: string): boolean {
  return /^\p{L}[\p{L}'’-]{0,39}$/u.test(text.trim());
}

interface DictionaryEntry {
  meanings?: { partOfSpeech?: string; definitions?: { definition?: string }[] }[];
}

interface DatamuseWord {
  word?: string;
}

/** A GET that returns null for "not found" and throws for anything else. */
async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The lookup service answered ${response.status}.`);
  return response.json();
}

function wordsFrom(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return (list as DatamuseWord[]).map((item) => item.word ?? "").filter(Boolean);
}

/** Asks the online services about a word. Throws when they can't be reached. */
async function lookupOnline(word: string): Promise<WordLookup> {
  const encoded = encodeURIComponent(word);
  const [dictionary, synonyms, antonyms] = await Promise.all([
    getJson(DICTIONARY_URL + encoded),
    getJson(`${DATAMUSE_WORDS_URL}?rel_syn=${encoded}&max=20`),
    getJson(`${DATAMUSE_WORDS_URL}?rel_ant=${encoded}&max=12`),
  ]);
  const entries = Array.isArray(dictionary) ? (dictionary as DictionaryEntry[]) : [];
  return {
    word,
    found: entries.length > 0,
    meanings: entries.flatMap((entry) =>
      (entry.meanings ?? []).map((m) => ({
        partOfSpeech: m.partOfSpeech ?? "",
        definitions: (m.definitions ?? []).map((d) => d.definition ?? "").filter(Boolean).slice(0, 4),
      })),
    ),
    synonyms: wordsFrom(synonyms).slice(0, 20),
    antonyms: wordsFrom(antonyms).slice(0, 12),
    spellingSuggestions: [],
    source: "online",
  };
}

export async function lookupWord(selected: string, online = navigator.onLine): Promise<WordLookup> {
  const word = selected.trim().toLowerCase();
  if (!isSingleWord(word)) throw new Error("Select a single word to look it up.");

  let dictionary: Dictionary | null = null;
  try {
    dictionary = await loadDictionary();
  } catch {
    // The online services can still answer; said below if they can't.
  }

  const entry = dictionary?.lookup(word);
  if (entry) {
    return {
      word,
      ...(entry.word !== word.replace(/’/g, "'") ? { base: entry.word } : {}),
      found: true,
      meanings: entry.meanings,
      synonyms: entry.synonyms.slice(0, 20),
      antonyms: entry.antonyms.slice(0, 12),
      spellingSuggestions: [],
      source: "offline",
    };
  }

  // Not in WordNet: the online services may know a newer or rarer word.
  if (online) {
    try {
      const answer = await lookupOnline(word);
      if (answer.found || !dictionary) return answer;
    } catch {
      if (!dictionary) throw new Error("The dictionary could not be loaded, and the online dictionary didn't answer. Try again.");
    }
  }
  if (!dictionary) throw new Error("The dictionary could not be loaded. Restart Boxcar and try again.");
  return {
    word,
    found: false,
    meanings: [],
    synonyms: [],
    antonyms: [],
    spellingSuggestions: dictionary.suggestions(word),
    source: "offline",
  };
}

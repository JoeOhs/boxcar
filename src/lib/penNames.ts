import type { Genre } from "./genres";
import { WELL_KNOWN_AUTHORS } from "./wellKnownAuthors";

/**
 * The pen name workshop's ideas and checks. Everything here runs on this computer with no AI and
 * no connection. It follows how authors usually choose a pen name: start from the reason for one,
 * build it from names that mean something to you (or from a style that suits the genre), keep a
 * shortlist, and check each name before deciding: easy to say and spell, readable on a small cover,
 * not a well-known author's name, and free when searched for.
 */

// ---------------------------------------------------------------------------
// Why a pen name
// ---------------------------------------------------------------------------

export type PenNameReason = "privacy" | "genre" | "neutral" | "simplify" | "taken";

export const PEN_NAME_REASONS: { id: PenNameReason; label: string; tip: string }[] = [
  { id: "privacy", label: "Keep my writing private", tip: "Choose a name not close to your own, and keep it consistent everywhere you publish." },
  { id: "genre", label: "Separate my genres", tip: "One pen name per genre or brand, so each set of readers knows what they are getting." },
  { id: "neutral", label: "A gender-neutral name", tip: "Initials or a name used by anyone let the book speak first. Suggestions lean that way." },
  { id: "simplify", label: "My name is hard to spell or say", tip: "Short, familiar names are easiest to remember and to search for. Suggestions lean that way." },
  { id: "taken", label: "Another author has my name", tip: "Keep part of your name and change the rest, or use initials, so readers don't confuse you." },
];

// ---------------------------------------------------------------------------
// Genre-styled names
// ---------------------------------------------------------------------------

export type NameStyle = "epic" | "dark" | "sleek" | "punchy" | "romantic" | "classic" | "cozy" | "youthful" | "plain" | "professional";

/** How a style writes a name: weights for "First Last", "F. M. Last", "First M. Last" and "F. Last". */
interface Patterns {
  full: number;
  initials: number;
  middle: number;
  initial: number;
}

interface Style {
  label: string;
  first: string[];
  last: string[];
  patterns: Patterns;
}

const words = (text: string) => text.trim().split(/\s+/);

const STYLES: Record<NameStyle, Style> = {
  epic: {
    label: "epic and lyrical, as fantasy readers expect",
    first: words("Elara Corin Thessaly Rowan Isolde Caspian Maren Lysander Ondine Averil Tamsin Brannoc Seren Aldric Briallen Cael Elowen Fenwick Gwyneth Halden Ilsa Jory Kestrel Lorcan Morwen Niamh Oriel Peregrine Rhosyn Talwyn"),
    last: words("Ashgrove Vale Thornwood Draycott Ravensmere Holloway Stormcrest Eldane Moorwick Fairholt Blackthorn Wyndham Larkspire Greymantle Silverbirch Hawkridge Embervale Oakhaven Frostwyn Duskmere Brightwater Cindral Starling Wolfsbane Highmoor Rookwood Ellsworth Merrowind Tallowmere Westerly"),
    patterns: { full: 6, initials: 3, middle: 1, initial: 1 },
  },
  dark: {
    label: "dark and spare, as horror readers expect",
    first: words("Silas Morgan Ezra Lilith Damien Agnes Malcolm Vera Jonah Hester Cyrus Opal Lucian Ione Victor Delphine Ambrose Mercy Gideon Rhea Thaddeus Wynn Ida Cain Isadora Ezekiel Constance Absalom Esme Barnaby"),
    last: words("Graves Blackwood Crane Hollis Mortimer Vane Ashcroft Grimsby Hallow Thorne Drury Locke Mercer Rook Sallow Winter Coldwell Blackburn Gaunt Hale Ravel Shrike Wick Marrow Pike Knell Dunmore Creel Haskell Pall"),
    patterns: { full: 6, initials: 3, middle: 2, initial: 1 },
  },
  sleek: {
    label: "clean and modern, as science fiction readers expect",
    first: words("Jax Nova Orin Kira Zane Lyra Cade Mira Rhys Talia Dex Yara Kai Sora Leon Ines Ash Vega Ren Juno Theo Aria Quinn Zara Milo Nyx Elio Cyra Idris Lena"),
    last: words("Voss Kade Sterling Ryker Halcyon Orion Vance Kepler Strand Lux Mercer Rho Calder Sable Corvin Drake Hale Arden Pryce Stellan Vire Cross Archer Nash Kestrel Lowe Ward Rourke Sayer Keel"),
    patterns: { full: 6, initials: 2, middle: 2, initial: 2 },
  },
  punchy: {
    label: "short and punchy, as thriller readers expect",
    first: words("Jack Cole Nate Kate Ben Tess Max Sam Luke Jess Ryan Cass Mark Dana Grant Blake Reid Kara Drew Paige Shane Lane Mason Erin Troy Cara Scott Wade Kyle Brooke"),
    last: words("Stone Cross Hunter Kane Black Steele Ward Blake Fox Shaw Reed Knox Hart Pike Wolfe Burke Riggs Slade Vance Cole Hayes Rourke Mercer Gage Bishop Drake Locke Payne Booth Quinn"),
    patterns: { full: 7, initials: 3, middle: 3, initial: 1 },
  },
  romantic: {
    label: "warm and flowing, as romance readers expect",
    first: words("Ava Lily Grace Juliet Clara Rose Stella Eliza Amelia Daisy Hazel Isla Nora Violet Willow Emma Sophie Olivia Ruby Jasmine Celeste Annabel Elise Margot Penelope Scarlett Vivian Holly Audrey Cecily"),
    last: words("Bell Sinclair Hart Monroe Rivers Lane Ellis Hollis Bennett Carlisle Delaney Fairchild Hayworth Kingsley Lovell Marlowe Prescott Quinn Rowe Summers Whitley Ashford Beaumont Darcy Everly Harlow Keaton Langley Mayfield Wilder"),
    patterns: { full: 9, initials: 1, middle: 2, initial: 0 },
  },
  classic: {
    label: "classic and literary",
    first: words("Harriet Edmund Clara Augustine Eleanor Thomas Violet Ambrose Beatrice Julian Cecilia Frederick Louisa Arthur Margaret Henry Theodora Walter Adelaide Edward Florence Rupert Winifred Leonard Constance Hugh Imogen Laurence Philippa Oliver"),
    last: words("Hartley Pemberton Whitcombe Ashdown Fairweather Lockwood Greaves Penrose Wrenfield Gale Ainsworth Brampton Carrington Dalton Ellery Farrow Gresham Holloway Ingram Kendal Lindqvist Merriman Norwood Osgood Radcliffe Stanhope Thackeray Underwood Waverley Yardley"),
    patterns: { full: 6, initials: 2, middle: 3, initial: 1 },
  },
  cozy: {
    label: "friendly and traditional, as mystery readers expect",
    first: words("Agatha Miles Dorothy Hugh Mabel Felix Winnie Percy Beatrix Archie Maisie Rupert Hattie Basil Flora Cecil Ivy Bertram Nell Lionel Rosie Monty Dottie Alfie Edie Clive Poppy Ernest Tilly Gus"),
    last: words("Marsh Pennywhistle Finch Crumb Bramble Hawthorne Plum Tibbs Merriweather Puddifoot Larkin Cobb Foxglove Wren Ashby Kettle Honeycutt Bunting Garland Peabody Thistle Wainwright Quill Ambry Dobbs Pickering Hollyhock Sparrow Tumble Fennimore"),
    patterns: { full: 6, initials: 3, middle: 2, initial: 1 },
  },
  youthful: {
    label: "bright and easy to say, as young readers expect",
    first: words("Max Zoe Leo Mia Finn Ruby Jake Lucy Sam Ella Noah Maya Ollie Tara Charlie Izzy Ben Nina Theo Lola Jamie Poppy Alex Kit Riley Sadie Toby Ivy Milo Jess"),
    last: words("Parker Brooks Hayes Rivers Lane Cooper Wells Taylor Bailey Fox Gray Adams Morgan Reed Hart Jensen Ryder Woods Cole Banks Ellis Price Sparks Holt Archer Day Fisher Lake West Wilde"),
    patterns: { full: 8, initials: 2, middle: 1, initial: 1 },
  },
  plain: {
    label: "plain and trustworthy, as non-fiction readers expect",
    first: words("Daniel Sarah Michael Laura David Emma Andrew Rachel Mark Hannah Peter Claire James Anna Robert Kate Thomas Helen Paul Susan John Ruth Simon Alice Richard Jane Martin Fiona Stephen Lucy"),
    last: words("Ross Bennett Carter Hughes Mitchell Dawson Reid Foster Grant Porter Shaw Turner Hayes Morgan Collins Walsh Fraser Palmer Sullivan Webb Barker Lawson Holmes Ward Clarke Boyd Harper Lambert Ellis Murray"),
    patterns: { full: 7, initials: 1, middle: 3, initial: 0 },
  },
  professional: {
    label: "confident and professional, as business and self-help readers expect",
    first: words("Jordan Alex Morgan Taylor Cameron Dana Jamie Casey Avery Reese Blake Parker Elliot Sydney Logan Kendall Shawn Robin Drew Leigh Marcus Natalie Adrian Vanessa Brandon Monica Gregory Allison Tyler Lauren"),
    last: words("Sterling Brooks Hayes Grant Bishop Chandler Lawson Mercer Pierce Whitman Ashford Banks Carver Donovan Ellison Fletcher Garrison Holt Kendrick Lyons Maddox Nolan Pryor Reeves Sutton Thornton Vaughn Wallace Bradford Langston"),
    patterns: { full: 7, initials: 1, middle: 3, initial: 1 },
  },
};

const STYLE_BY_GENRE: Record<string, NameStyle> = {
  fantasy: "epic",
  horror: "dark",
  scifi: "sleek",
  thriller: "punchy",
  romance: "romantic",
  historical: "classic",
  literary: "classic",
  mystery: "cozy",
  ya: "youthful",
  middlegrade: "youthful",
  selfhelp: "professional",
  business: "professional",
  howto: "professional",
  memoir: "plain",
  biography: "plain",
  history: "plain",
  science: "plain",
  cookbook: "plain",
  travel: "plain",
  essays: "plain",
};

/** First names anyone can carry, for "a gender-neutral name". */
const NEUTRAL_FIRST = words("Alex Jordan Morgan Riley Casey Quinn Avery Rowan Sage Reese Emerson Ellis Hayden Sydney Taylor Jamie Robin Blake Drew Shay Kit Remy Jules Sasha Marlowe Sloane Finley Arden Lane Rory");

/** The style of names that suits a genre. With no genre chosen, names are modern ("sleek"). */
export function nameStyleFor(genre: Genre | undefined): NameStyle {
  if (!genre) return "sleek";
  return STYLE_BY_GENRE[genre.id] ?? (genre.category === "nonfiction" ? "plain" : "sleek");
}

/** What a genre's names sound like, for the workshop to say ("short and punchy, as thriller readers expect"). */
export function nameStyleLabel(genre: Genre | undefined): string {
  return STYLES[nameStyleFor(genre)].label;
}

function pick<T>(list: T[], random: () => number): T {
  return list[Math.floor(random() * list.length)];
}

function weighted(patterns: Patterns, random: () => number): keyof Patterns {
  const entries = Object.entries(patterns) as [keyof Patterns, number][];
  let roll = random() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [pattern, weight] of entries) {
    roll -= weight;
    if (roll < 0) return pattern;
  }
  return "full";
}

/** Writes a name in a pattern: "Elara Vale", "E. M. Vale", "Elara M. Vale" or "E. Vale". */
function compose(first: string, middle: string, last: string, pattern: keyof Patterns): string {
  if (pattern === "initials") return `${first[0]}. ${middle[0]}. ${last}`;
  if (pattern === "middle") return `${first} ${middle[0]}. ${last}`;
  if (pattern === "initial") return `${first[0]}. ${last}`;
  return `${first} ${last}`;
}

/**
 * Pen names in the style that suits a genre, in the patterns its readers know. The reasons for a
 * pen name steer them: "gender-neutral" uses names anyone can carry and more initials; "hard to
 * spell or say" and "another author has my name" keep to the shorter, easier names. `avoid` holds
 * names already shown, so "Shuffle" gives new ones.
 */
export function generatePenNames(
  genre: Genre | undefined,
  count = 5,
  avoid: string[] = [],
  reasons: PenNameReason[] = [],
  random: () => number = Math.random,
): string[] {
  const style = STYLES[nameStyleFor(genre)];
  const neutral = reasons.includes("neutral");
  const easy = reasons.includes("simplify") || reasons.includes("taken");
  const short = (list: string[]) => (easy ? list.filter((w) => w.length <= 6) : list);
  const firsts = short(neutral ? NEUTRAL_FIRST : style.first);
  const lasts = short(style.last);
  const patterns = neutral ? { ...style.patterns, initials: style.patterns.initials + 3, initial: style.patterns.initial + 2 } : style.patterns;
  const taken = new Set(avoid.map((name) => name.toLowerCase()));
  const names: string[] = [];
  for (let attempt = 0; attempt < 600 && names.length < count; attempt++) {
    const name = compose(pick(firsts, random), pick(style.first, random), pick(lasts, random), weighted(patterns, random));
    const key = name.toLowerCase();
    if (taken.has(key) || isWellKnownAuthor(name)) continue;
    taken.add(key);
    names.push(name);
  }
  return names;
}

// ---------------------------------------------------------------------------
// Names from the author's own
// ---------------------------------------------------------------------------

const titleCase = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

/** The letters of a text, without accents, lower case. */
function letters(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
}

function fitsIn(word: string, pool: Map<string, number>): boolean {
  const need = new Map<string, number>();
  for (const ch of letters(word)) need.set(ch, (need.get(ch) ?? 0) + 1);
  for (const [ch, n] of need) if ((pool.get(ch) ?? 0) < n) return false;
  return true;
}

export interface PersonalIdea {
  name: string;
  /** How it was made, e.g. "Rose + Marlowe" or "initials of Ana Maria + Costa". */
  how: string;
}

/**
 * Pen names built from words that mean something to the author: their own middle name, a
 * grandparent's name, a family name, a place. It pairs them ("Rose Marlowe"), makes initials of
 * them ("A. M. Costa"), and finds names from the style lists that can be spelled with their
 * letters ("hidden in your names"). Nothing leaves this computer.
 */
export function namesFromPersonal(personal: string[], count = 8, avoid: string[] = [], random: () => number = Math.random): PersonalIdea[] {
  const parts = [...new Set(personal.flatMap((p) => p.trim().split(/\s+/)).filter((w) => letters(w).length >= 2).map(titleCase))];
  const ideas: PersonalIdea[] = [];
  const taken = new Set(avoid.map((n) => n.toLowerCase()));
  const add = (name: string, how: string) => {
    const key = name.toLowerCase();
    if (taken.has(key) || isWellKnownAuthor(name)) return;
    taken.add(key);
    ideas.push({ name, how });
  };

  // A pair that is already a name the author typed ("Maria Costa" from "Ana Maria Costa") would hand their own name back.
  const typedPairs = new Set(
    personal.flatMap((p) => {
      const w = p.trim().split(/\s+/).map(titleCase);
      return w.slice(1).map((b, i) => `${w[i]} ${b}`);
    }),
  );
  const pairs: [string, string][] = [];
  for (const a of parts) for (const b of parts) if (a !== b && !typedPairs.has(`${a} ${b}`)) pairs.push([a, b]);
  // Shuffled, so each "Suggest again" brings different pairings.
  for (let i = pairs.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
  }
  for (const [a, b] of pairs) {
    if (ideas.length >= Math.ceil(count / 2)) break;
    add(`${a} ${b}`, `${a} + ${b}`);
  }
  for (const [a, b] of pairs) {
    if (ideas.length >= Math.ceil((count * 3) / 4)) break;
    const third = parts.find((p) => p !== a && p !== b);
    if (third) add(`${a[0]}. ${third[0]}. ${b}`, `initials of ${a} and ${third}, with ${b}`);
    else add(`${a[0]}. ${b}`, `initial of ${a}, with ${b}`);
  }

  // Names from the style lists that can be spelled with the author's letters.
  const pool = new Map<string, number>();
  for (const ch of letters(parts.join(""))) pool.set(ch, (pool.get(ch) ?? 0) + 1);
  if (pool.size > 0) {
    const allFirst = [...new Set(Object.values(STYLES).flatMap((s) => s.first))];
    const allLast = [...new Set(Object.values(STYLES).flatMap((s) => s.last))];
    const firsts = allFirst.filter((w) => w.length >= 3 && fitsIn(w, pool));
    const hidden: string[] = [];
    for (const f of firsts) {
      const rest = new Map(pool);
      for (const ch of letters(f)) rest.set(ch, rest.get(ch)! - 1);
      for (const l of allLast) if (l.length >= 3 && fitsIn(l, rest)) hidden.push(`${f} ${l}`);
    }
    // Longest first: they use more of the author's letters.
    hidden.sort((x, y) => letters(y).length - letters(x).length || (random() < 0.5 ? -1 : 1));
    for (const name of hidden.slice(0, 40).sort(() => random() - 0.5)) {
      if (ideas.length >= count) break;
      add(name, "hidden in the letters of your names");
    }
  }
  return ideas.slice(0, count);
}

// ---------------------------------------------------------------------------
// Checks before choosing
// ---------------------------------------------------------------------------

export interface NameCheck {
  level: "ok" | "note" | "warn";
  text: string;
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const kept = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = kept;
    }
  }
  return row[b.length];
}

const plainName = (name: string) => letters(name.replace(/\b([A-Za-z])\.\s*/g, "$1"));

/** A name as it sounds, roughly: "Stephen" and "Steven", "Katherine" and "Kathryn" come out alike. */
const soundOf = (name: string) =>
  plainName(name)
    .replace(/ph/g, "f")
    .replace(/v/g, "f")
    .replace(/ck|c|q/g, "k")
    .replace(/y/g, "i")
    .replace(/z/g, "s")
    .replace(/(.)\1+/g, "$1");

/** The well-known author a name matches or nearly matches (one letter off), if any. */
export function wellKnownMatch(name: string): string | undefined {
  const key = plainName(name);
  if (key.length < 4) return undefined;
  return WELL_KNOWN_AUTHORS.find((author) => {
    const other = plainName(author);
    return other === key || (key.length > 6 && editDistance(soundOf(author), soundOf(name)) <= 1);
  });
}

export function isWellKnownAuthor(name: string): boolean {
  return wellKnownMatch(name) !== undefined;
}

/**
 * Checks a pen name the way authors do before settling on one: not a well-known author's name,
 * not used by another of their own workspaces, short enough to print large on a small cover,
 * and easy to say, spell and search for. The search for other people with the name is the
 * author's own, through the search links.
 */
export function checkPenName(name: string, otherWorkspaceNames: string[] = []): NameCheck[] {
  const checks: NameCheck[] = [];
  const clean = name.trim();
  const match = wellKnownMatch(clean);
  checks.push(
    match
      ? { level: "warn", text: `Matches the well-known author ${match}. Readers could confuse you, and it may not be allowed.` }
      : { level: "ok", text: "Not the name of a well-known author on Boxcar's list. Search for it too: the list can't hold every author." },
  );
  if (otherWorkspaceNames.some((n) => n.trim().toLowerCase() === clean.toLowerCase())) {
    checks.push({ level: "warn", text: "Another of your workspaces already uses this name." });
  }
  const length = clean.replace(/\s+/g, "").length;
  checks.push(
    length <= 14
      ? { level: "ok", text: "Short: it prints large and clear on a cover, even as a small thumbnail." }
      : length <= 20
        ? { level: "note", text: "Medium length: check the thumbnail below to see it still reads." }
        : { level: "warn", text: "Long: it will print small on a thumbnail. Initials can shorten it." },
  );
  const hard: string[] = [];
  if (/[bcdfghjklmnpqrstvwxz]{4,}/i.test(letters(clean))) hard.push("a run of consonants that is hard to say");
  if (/[^\u0000-\u007f]/.test(clean)) hard.push("accented letters, which many people won't type when searching");
  if (/q(?!u)/i.test(clean)) hard.push("a q without a u");
  if (/(.)\1\1/i.test(letters(clean))) hard.push("three of the same letter in a row");
  if (/[xz].*[xz]/i.test(letters(clean))) hard.push("several x's or z's");
  checks.push(
    hard.length === 0
      ? { level: "ok", text: "Easy to say and spell after hearing it once." }
      : { level: "note", text: `Harder to spell or search: ${hard.join("; ")}.` },
  );
  return checks;
}

/** A social media handle from a name: "Laura M. Carter" gives "lauramcarter". */
export function handleFor(name: string): string {
  return letters(name);
}

/**
 * Searches for a name that the author runs themselves, in their browser: the web, Amazon books,
 * Goodreads, the social networks and the .com domain. Nothing is looked up until a link is clicked.
 */
export function searchLinks(name: string): { label: string; url: string }[] {
  const quoted = encodeURIComponent(`"${name.trim()}"`);
  const plain = encodeURIComponent(name.trim());
  const handle = handleFor(name);
  return [
    { label: "Web", url: `https://www.google.com/search?q=${quoted}+author` },
    { label: "Amazon books", url: `https://www.amazon.com/s?k=${plain}&i=stripbooks` },
    { label: "Goodreads", url: `https://www.goodreads.com/search?q=${plain}` },
    { label: `Instagram @${handle}`, url: `https://www.instagram.com/${handle}/` },
    { label: `X @${handle}`, url: `https://x.com/${handle}` },
    { label: `TikTok @${handle}`, url: `https://www.tiktok.com/@${handle}` },
    { label: `${handle}.com`, url: `https://www.whois.com/whois/${handle}.com` },
  ];
}

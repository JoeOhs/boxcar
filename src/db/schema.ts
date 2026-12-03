import Dexie, { type Table } from "dexie";

/**
 * Boxcar local database (IndexedDB via Dexie).
 *
 * Ownership chain: Workspace (pen name) -> Manuscript -> Chapter / OutlineItem.
 * IndexedDB does not enforce foreign keys, so the delete helpers at the bottom
 * of this file remove child rows by hand.
 */

export type Id = string;
/** Milliseconds since epoch (Date.now()). */
export type Timestamp = number;

export const newId = (): Id => crypto.randomUUID();

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

/** One author / pen name. Every manuscript lives in exactly one workspace. */
export interface Workspace {
  id: Id;
  /** The pen name shown on the title page and in the epub author field. */
  name: string;
  bio: string;
  /** The pen name workshop for this workspace: the reasons for a pen name, the names that mean something to the author, and the shortlist. */
  penNameWorkshop?: PenNameWorkshop;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** One name kept on the pen name shortlist, with the author's note on it. */
export interface ShortlistedName {
  name: string;
  note: string;
  addedAt: Timestamp;
}

export interface PenNameWorkshop {
  /** Why the author wants a pen name (ids from PEN_NAME_REASONS in src/lib/penNames.ts). */
  reasons: string[];
  /** Names and places that mean something to the author, to build pen names from. They stay on this computer. */
  personal: string[];
  shortlist: ShortlistedName[];
}

export type ManuscriptStatus = "outlining" | "drafting" | "editing" | "formatting" | "ready";

/**
 * What kind of book a manuscript is. A "series" is a container: it groups its
 * books (each a manuscript with `seriesId`) and holds no text of its own.
 */
export type ManuscriptType = "short-story" | "novella" | "novel" | "series";

/** Where a translated chapter is in its review: translated, proofread by AI, then approved by the author. */
export type TranslationState = "pending" | "translated" | "proofread" | "approved";

/** The four passes of the editing workflow, in the order they are done. */
export type EditStage = "developmental" | "line" | "copy" | "proofread";

/** Where a manuscript is in the editing workflow. */
export interface EditWorkflow {
  /** The pass being worked on. */
  stage: EditStage;
  /** Passes the author has finished. A pass opens only when the ones before it are finished. */
  completed: EditStage[];
  /** Id of the copy-editing style agent the copy edit follows (see src/lib/styleGuides.ts). "" means house style. */
  styleGuide: string;
}

export type TrimSize = "5x8" | "5.25x8" | "5.5x8.5" | "6x9";
export type ParagraphStyle = "indent" | "block";
export type HeadingStyle = "plain" | "numbered" | "numbered-with-title";

/**
 * Format settings used by the preview and by the export. Embedded in the
 * manuscript (one set per book), so it is not a table of its own.
 */
export interface FormatSettings {
  fontFamily: string;
  /** Percent of the reader's default size; 100 = reader default. */
  fontSizePercent: number;
  lineHeight: number;
  paragraphStyle: ParagraphStyle;
  headingStyle: HeadingStyle;
  /** Text printed between scenes, e.g. "* * *". */
  sceneBreak: string;
  dropCaps: boolean;
  includeTableOfContents: boolean;
  /** Print size for the paper/PDF preview. */
  trimSize: TrimSize;
}

export const DEFAULT_FORMAT: FormatSettings = {
  fontFamily: "Georgia, serif",
  fontSizePercent: 100,
  lineHeight: 1.5,
  paragraphStyle: "indent",
  headingStyle: "numbered-with-title",
  sceneBreak: "* * *",
  dropCaps: false,
  includeTableOfContents: true,
  trimSize: "5.5x8.5",
};

/** The author's brief for the Book Cover workshop, kept with the book so it survives leaving the screen. */
export interface CoverBrief {
  /** Id of one of the looks in src/lib/imageAi.ts, e.g. "illustrated". */
  style: string;
  /** What the cover should show: the subject, scene or symbol. */
  subject: string;
  /** Colours and mood, in the author's words. */
  palette: string;
  /** Anything else the image model should know. */
  extra: string;
  /** True when the title and author name should be lettered into the artwork itself. */
  lettering: boolean;
}

/** One book. Holds the metadata Amazon KDP asks for plus its format settings. */
export interface Manuscript {
  id: Id;
  workspaceId: Id;
  title: string;
  subtitle: string;
  /** Back-cover / store description. */
  description: string;
  /** BCP 47 code, e.g. "en" or "en-US"; written into the epub. */
  language: string;
  isbn: string;
  keywords: string[];
  copyright: string;
  status: ManuscriptStatus;
  /** Absent on books made before types existed, which are novels. */
  type?: ManuscriptType;
  /** For a book in a series: the id of the series container. */
  seriesId?: Id;
  /** For a book in a series: its place in the series (1, 2, 3 ...). */
  volumeNumber?: number;
  /** For a translation: the id of the manuscript it was translated from. */
  translationOf?: Id;
  /** For a translation: the language's name as the AI is told it, e.g. "Swahili". */
  languageName?: string;
  /** Id of the genre chosen for the book (see src/lib/genres.ts), fiction or non-fiction. Locked once chosen. */
  genre?: string;
  /** A second genre blended into `genre` (genre mash-up), e.g. fantasy with horror. The only part of the inception that can change later. */
  blendGenre?: string;
  /** Target word count for the whole book; 0 = none. Locked once it is set. */
  targetWordCount: number;
  format: FormatSettings;
  /** Progress through developmental, line, copy and proofreading passes. Absent until the first pass is touched. */
  editWorkflow?: EditWorkflow;
  /** Cover image (jpeg/png) included in the epub. */
  cover?: Blob;
  /** What the author last asked the Book Cover workshop for. */
  coverBrief?: CoverBrief;
  /** When the last export finished, if ever. */
  lastExportedAt?: Timestamp;
  /** True once the Roadmap has been given its first cards. */
  roadmapSeeded?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type OutlineKind = "act" | "chapter" | "scene" | "beat";

/**
 * A node in the outline workshop tree (acts, chapters, scenes, beats).
 * Nodes can be moved around freely. A node can point at the Chapter that
 * holds its written text, so the outline and the draft stay linked.
 */
export interface OutlineItem {
  id: Id;
  manuscriptId: Id;
  /** null for a top-level node. */
  parentId: Id | null;
  kind: OutlineKind;
  title: string;
  /** What happens here, in the author's words. */
  summary: string;
  /** Free notes: characters, setting, themes. */
  notes: string;
  /** Position among siblings; sort ascending. Use fractional values to insert. */
  order: number;
  /** Chapter written for this node, if any. */
  chapterId?: Id;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** What the story info panel keeps: a character, a location or a situation (what is going on in the story). */
export type StoryEntryKind = "character" | "location" | "situation";

/**
 * One entry in the Outline's story info: a character, a place or a situation the
 * book relies on. It is kept beside the outline and shared with the outliner AI.
 */
export interface StoryEntry {
  id: Id;
  manuscriptId: Id;
  kind: StoryEntryKind;
  name: string;
  /** What the author notes about it: who they are, what the place is like, what is happening. */
  description: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** "scrap" is the Scrap bin: chapters and scenes kept for later but left out of the book. */
export type ChapterKind = "front" | "chapter" | "back" | "scrap";
export type ChapterStatus = "draft" | "revised" | "final";

/** What kind of wiki page a Universe node is. Characters, places and happenings come first; the rest is the wider world. */
export type UniverseNodeKind = "character" | "location" | "situation" | "concept" | "item" | "faction" | "event";

/** One field on a Universe node: a label and what the author wrote under it, e.g. "Clothing preferences". */
export interface UniverseField {
  id: Id;
  label: string;
  value: string;
}

/**
 * One node of a book's Universe: the wiki-style second brain behind the outline.
 * Nodes carry free tags (which give them their colour), an expandable set of
 * labelled fields, and links to other nodes.
 */
export interface UniverseNode {
  id: Id;
  manuscriptId: Id;
  kind: UniverseNodeKind;
  name: string;
  /** A few sentences saying what this is and why it matters to the book. */
  summary: string;
  /** Related tags such as "magic" or "weapons". They decide the node's colour and group related nodes. */
  tags: string[];
  /** The expanded detail: personality, clothing, handicaps, rules of magic, and so on. */
  fields: UniverseField[];
  /** Ids of the other Universe nodes this one connects to. */
  links: Id[];
  /**
   * Other words for it in the manuscript ("Zé" for "José Caetano"), added by linking a word in
   * Write. The name and every alias are its mentions: wherever they appear in the book counts.
   */
  aliases?: string[];
  /** The colour the author chose for this node; absent means its kind's colour. */
  color?: string;
  /** An artistic rendering of the node (a character portrait, a location's landscape), uploaded or made by the image AI. */
  image?: Blob;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** The paper colours notes had on the old Cork board; such a note shows the matching colour. */
export type CorkNoteColor = "yellow" | "pink" | "blue" | "green";

/** A note's link to a passage of the manuscript: the chapter, and the words it points at. */
export interface NoteLink {
  chapterId: Id;
  /** The passage the link points at, as it read when the link was made. Empty for the chapter's start. */
  quote: string;
}

/**
 * A short note in the Universe (the table is still called corkNotes: notes began on a Cork
 * board). It floats free in the Universe graph, can be attached to a node, carries tags and a
 * colour, and can link to a passage of the manuscript. Some arrive from an AI chat bubble
 * ("Send to Universe"). What the author types is limited to NOTE_LIMIT characters.
 */
export interface CorkNote {
  id: Id;
  manuscriptId: Id;
  text: string;
  /** The AI role whose reply this note came from; absent for a note the author wrote. */
  fromRole?: AgentRole;
  /** A colour such as "#14b8a6", or an old Cork board paper colour. */
  color: string;
  /** Position in the Universe graph (graph units, 0,0 the middle). */
  x: number;
  y: number;
  /** True once the note has a place in the graph; a note from the old Cork board is given one when first shown. */
  inGraph?: boolean;
  tags?: string[];
  /** The node the note is attached to. */
  nodeId?: Id;
  link?: NoteLink;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** One written section of the book: front matter, a chapter, or back matter. */
export interface Chapter {
  id: Id;
  manuscriptId: Id;
  kind: ChapterKind;
  title: string;
  /** The text as HTML (what the editor reads and writes, and what the epub uses). */
  content: string;
  wordCount: number;
  status: ChapterStatus;
  /** Position in the book; sort ascending. */
  order: number;
  /**
   * True for a part divider ("Part One") in the chapters section. Parts are optional:
   * every chapter after a part, up to the next part, belongs to it, so the book stays
   * one ordered list. A part's own text is its opening page (an epigraph, a short
   * introduction). Not an index, so it needed no new database version.
   */
  isPart?: boolean;
  /** For a translated chapter: the chapter of the original it is translated from. */
  sourceChapterId?: Id;
  /** For a translated chapter: where it is in its review. */
  translationState?: TranslationState;
  /**
   * For a translated chapter: true when the original chapter it was translated from has
   * been deleted. The translation is kept for the author to decide on (F15).
   */
  sourceDeleted?: boolean;
  /**
   * The AI-written summary the developmental editors read in place of the full text.
   * Made from every word of the chapter; reused until the chapter's text changes.
   */
  devSummary?: ChapterSummary;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** A chapter summary for the developmental editors, tied to the exact text it was made from. */
export interface ChapterSummary {
  text: string;
  /** Fingerprint of the chapter text the summary was made from; a different fingerprint means the summary is stale. */
  sourceHash: string;
  createdAt: Timestamp;
}

/** A saved copy of a chapter's text so edits can be compared and restored. */
export interface Revision {
  id: Id;
  chapterId: Id;
  manuscriptId: Id;
  /** Why it was saved, e.g. "Before AI edit" or "Manual snapshot". */
  label: string;
  title: string;
  content: string;
  wordCount: number;
  createdAt: Timestamp;
}

export type SuggestionSource = "user" | "ai";
export type SuggestionStatus = "pending" | "accepted" | "rejected";
/** A "change" replaces a passage; a "note" is feedback with nothing to replace (structural comments). */
export type SuggestionKind = "change" | "note";

/**
 * An edit proposed for a passage of a chapter: replace `original` with
 * `replacement`, with a comment explaining why. Comes from the author or
 * from an AI agent; the author accepts or rejects it.
 */
export interface Suggestion {
  id: Id;
  chapterId: Id;
  manuscriptId: Id;
  source: SuggestionSource;
  /** Which AI role produced it, when source is "ai". */
  role?: AgentRole;
  /** The named specialist that wrote it, e.g. "Character editor", for the developmental pass. */
  agent?: string;
  /** The editing pass it was made in. Absent on suggestions made before the workflow existed. */
  stage?: EditStage;
  /** Absent means "change". */
  kind?: SuggestionKind;
  /** The exact passage the suggestion applies to (matched as text). Empty for a note on the whole chapter. */
  original: string;
  replacement: string;
  comment: string;
  status: SuggestionStatus;
  createdAt: Timestamp;
  /** A Ghostwriter correction: the whole-book developmental flag it helps fix. */
  forFlag?: Id;
  /** On a whole-book flag sent to the Ghostwriter: its plan for the fix (e.g. the one timeline every chapter follows). */
  ghostPlan?: string;
  /**
   * On a developmental flag: a short fingerprint of each chapter it is about, taken when the
   * editors wrote it, so the flags pane can mark a flag whose chapters have changed since.
   */
  textPrints?: Record<Id, string>;
}

/** The AI staff: each role of the publishing house. "dev-editor" is the developmental (structural) editor, "line-editor" the line editor, "copy-editor" the copy editor. */
export type AgentRole = "outliner" | "dev-editor" | "line-editor" | "copy-editor" | "proofreader" | "formatter" | "ghostwriter" | "researcher";

/** One message in a conversation with an AI role about a manuscript. */
export interface AgentMessage {
  id: Id;
  manuscriptId: Id;
  role: AgentRole;
  /** "user" is the author; "agent" is the AI role's reply. */
  from: "user" | "agent";
  text: string;
  /** A conversation with the Researcher about one research item: that item. */
  researchId?: Id;
  /** The passage of the research item the author selected and asked about. */
  quote?: string;
  /** On a Ghostwriter answer: which research it was given, e.g. "Used research: Muay Thai camps (2 passages) · summaries of 3 items". */
  researchUsed?: string;
  createdAt: Timestamp;
}

export type AiProvider = "openai" | "anthropic" | "huggingface" | "ollama" | "ollama-cloud";

/** The author's own AI key as the AI calls use it: decrypted in memory only, never stored in this form. */
export interface AiSettings {
  provider: AiProvider;
  apiKey: string;
  /** Model name to send to the provider; the app's defaults are in src/lib/providers.ts. */
  model: string;
  /** Address of the server, for providers that run on the author's own computer (Ollama). */
  baseUrl?: string;
}

export type ImageProvider = "openai" | "google";

/** The author's own key for an image-generating model (Book Cover workshop), decrypted in memory only. */
export interface ImageAiSettings {
  provider: ImageProvider;
  apiKey: string;
  /** Image model name, e.g. "gpt-image-1" or "gemini-2.5-flash-image". */
  model: string;
}

export type ApiKeyKind = "text" | "image";
export type ApiKeyStatus = "active" | "revoked";

/**
 * An API key the author has entered, as it is stored: encrypted with AES-GCM
 * under a non-extractable key that lives only in this browser database (see
 * src/lib/keyVault.ts). The plain key is never written to disk. Revoking a key
 * wipes `secret` and keeps the row listed; deleting removes the row.
 */
export interface StoredApiKey {
  id: Id;
  /** "text" keys run the AI staff and the Ghostwriter; "image" keys run the Book Cover workshop. */
  kind: ApiKeyKind;
  /** An AiProvider for text keys, an ImageProvider for image keys. */
  provider: string;
  model: string;
  /** Address of the server, for providers that run on the author's own computer (Ollama). */
  baseUrl?: string;
  /** The last four characters of the key, so it can be recognised in the list. Empty for providers that need no key. */
  tail: string;
  status: ApiKeyStatus;
  /** The encrypted key. Absent once revoked, and for providers that need no key. */
  secret?: { iv: Uint8Array; data: Uint8Array };
  createdAt: Timestamp;
  revokedAt?: Timestamp;
}

/** A cover picture made by the Book Cover workshop, kept so the author can compare and choose. */
export interface CoverConcept {
  id: Id;
  manuscriptId: Id;
  /** The full prompt that was sent to the image model. */
  prompt: string;
  provider: ImageProvider;
  model: string;
  image: Blob;
  createdAt: Timestamp;
}

/** One card on a manuscript's Roadmap: a task in the column (stage) it belongs to, from outline to publish. */
export interface RoadmapCard {
  id: Id;
  manuscriptId: Id;
  /** The column the card sits in. Columns are the manuscript stages. */
  column: ManuscriptStatus;
  title: string;
  /** The screen that does this task, if any. The card itself is ticked off on the Roadmap; the screen is only named. */
  screen?: "outline" | "write" | "edit" | "format" | "cover" | "export";
  /** An optional card does not hold up the stage: the author may skip it. */
  optional?: boolean;
  /** The editing pass this card stands for. Such a card is ticked by finishing the pass in Edit, not by hand. */
  editStage?: EditStage;
  done: boolean;
  /** Position within the column; sort ascending. */
  order: number;
  createdAt: Timestamp;
}

export type ResearchKind = "note" | "link" | "file";

/** A research item's summary card: what it covers, in two or three sentences, for the Ghostwriter. */
export interface ResearchCard {
  text: string;
  /** Fingerprint of the title and text it was written from; a different one means it is stale. */
  sourceHash: string;
  createdAt: Timestamp;
}

/** One item in a manuscript's research repository, kept beside the writing desk. */
export interface ResearchNote {
  id: Id;
  manuscriptId: Id;
  kind: ResearchKind;
  title: string;
  /** The note's text, or the text of an imported file. */
  content: string;
  /** The web address, for a link. */
  url: string;
  /** When true the Ghostwriter reads this item as background for the book. */
  shareWithGhostwriter: boolean;
  /**
   * A Researcher report not yet kept: "researching" while the Researcher works, "draft" once its
   * report is back and waits for the author to keep it or discard it. Absent once kept. Only kept
   * items are in the repository proper, and only they are read by the Ghostwriter.
   */
  status?: "researching" | "draft";
  /** The topic the author gave the Researcher. */
  topic?: string;
  /** Why the Researcher could not finish, on a report that failed. */
  error?: string;
  /** How the author keeps the item: saved to the drive as Markdown or as a PDF. Absent means Markdown. */
  format?: "md" | "pdf";
  /** The name of the file it was imported from, for an imported file. */
  fileName?: string;
  /** Its summary card, written for the Ghostwriter when it is kept and redone after its text changes. */
  card?: ResearchCard;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** An AI agent whose model the author chooses in Settings: each editing pass, and the Ghostwriter. */
export type ModelSlot = EditStage | "ghostwriter";

/**
 * The model the author picked for each editing pass and the Ghostwriter, per provider
 * (a model name only makes sense for the provider it belongs to). Stored under key "editModels".
 */
export type EditModels = Partial<Record<AiProvider, Partial<Record<ModelSlot, string>>>>;

/** App-wide preferences as key/value pairs ("editModels", "keyVaultKey", "activeKey:text", "activeKey:image", "activeWorkspaceId", "theme", "customWords"). */
export interface Setting {
  key: string;
  value: unknown;
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------

export class BoxcarDB extends Dexie {
  workspaces!: Table<Workspace, Id>;
  manuscripts!: Table<Manuscript, Id>;
  outlineItems!: Table<OutlineItem, Id>;
  storyEntries!: Table<StoryEntry, Id>;
  chapters!: Table<Chapter, Id>;
  revisions!: Table<Revision, Id>;
  suggestions!: Table<Suggestion, Id>;
  agentMessages!: Table<AgentMessage, Id>;
  coverConcepts!: Table<CoverConcept, Id>;
  apiKeys!: Table<StoredApiKey, Id>;
  roadmapCards!: Table<RoadmapCard, Id>;
  researchNotes!: Table<ResearchNote, Id>;
  universeNodes!: Table<UniverseNode, Id>;
  corkNotes!: Table<CorkNote, Id>;
  settings!: Table<Setting, string>;

  constructor(name = "boxcar-studio") {
    super(name);
    // Only fields that are queried are indexed. Blobs, text and objects are not.
    this.version(1).stores({
      workspaces: "id, name, updatedAt",
      manuscripts: "id, workspaceId, status, updatedAt",
      outlineItems: "id, manuscriptId, parentId, chapterId, [manuscriptId+order]",
      chapters: "id, manuscriptId, [manuscriptId+order]",
      revisions: "id, chapterId, manuscriptId, createdAt",
      suggestions: "id, chapterId, manuscriptId, status",
      agentMessages: "id, manuscriptId, role, createdAt",
      settings: "key",
    });
    // Version 2 adds the Book Cover workshop's pictures.
    this.version(2).stores({
      coverConcepts: "id, manuscriptId, createdAt",
    });
    // Version 3 adds the encrypted API keys. Keys saved earlier as plain text are
    // encrypted and moved here by migrateLegacyKeys() in src/lib/keyVault.ts.
    this.version(3).stores({
      apiKeys: "id, kind, status, createdAt",
    });
    // Version 4 adds the Roadmap cards and the research repository.
    this.version(4).stores({
      roadmapCards: "id, manuscriptId, column, [manuscriptId+column]",
      researchNotes: "id, manuscriptId, updatedAt",
    });
    // Version 5 indexes books by series and by the book they were translated from.
    this.version(5).stores({
      manuscripts: "id, workspaceId, status, updatedAt, seriesId, translationOf",
    });
    // Version 6 adds the Outline's story info: characters, locations and situations.
    this.version(6).stores({
      storyEntries: "id, manuscriptId, kind, updatedAt",
    });
    // Version 7 turns the Outline screen into the Universe: wiki nodes with tags, fields
    // and links. The older story entries are moved across so nothing written is lost.
    this.version(7)
      .stores({
        universeNodes: "id, manuscriptId, kind, updatedAt",
      })
      .upgrade(async (tx) => {
        const old = (await tx.table("storyEntries").toArray()) as StoryEntry[];
        const nodes = old.map(storyEntryToNode);
        if (nodes.length > 0) await tx.table("universeNodes").bulkAdd(nodes);
      });
    // Version 8 adds the Cork board: notes sent from the AI chats, pinned on the Universe screen.
    this.version(8).stores({
      corkNotes: "id, manuscriptId, updatedAt",
    });
  }
}

/**
 * A story-info entry (database version 6) as a Universe node. Used by the version 7
 * upgrade and when a backup made before version 7 is opened.
 */
export function storyEntryToNode(entry: StoryEntry): UniverseNode {
  return {
    id: entry.id,
    manuscriptId: entry.manuscriptId,
    kind: entry.kind === "character" || entry.kind === "location" || entry.kind === "situation" ? entry.kind : "concept",
    name: entry.name,
    summary: entry.description,
    tags: [],
    fields: [],
    links: [],
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

export const db = new BoxcarDB();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export async function getSetting<T>(key: string): Promise<T | undefined> {
  const row = await db.settings.get(key);
  return row?.value as T | undefined;
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  await db.settings.put({ key, value });
}

export async function getEditModels(): Promise<EditModels> {
  return (await getSetting<EditModels>("editModels")) ?? {};
}

export async function saveEditModel(provider: AiProvider, slot: ModelSlot, model: string): Promise<void> {
  const all = await getEditModels();
  await setSetting<EditModels>("editModels", { ...all, [provider]: { ...all[provider], [slot]: model } });
}

/**
 * Delete a manuscript and everything that belongs to it. Deleting a series also
 * deletes its books, and deleting a book also deletes its translations.
 */
export function deleteManuscript(manuscriptId: Id): Promise<void> {
  return db.transaction("rw", [db.settings, ...manuscriptTables()], async () => {
    const removed = new Set<Id>();
    await removeManuscript(manuscriptId, removed);
    await clearActivePointers(removed);
  });
}

/** Delete a workspace and every manuscript in it. It all goes, or nothing does. */
export function deleteWorkspace(workspaceId: Id): Promise<void> {
  return db.transaction("rw", [db.workspaces, db.settings, ...manuscriptTables()], async () => {
    const removed = new Set<Id>();
    const ids = await db.manuscripts.where("workspaceId").equals(workspaceId).primaryKeys();
    for (const id of ids) await removeManuscript(id, removed);
    await db.workspaces.delete(workspaceId);
    removed.add(workspaceId);
    await clearActivePointers(removed);
  });
}

/**
 * Removes the "last opened" workspace and manuscript settings when they point at
 * something just deleted, so no setting is left naming a missing row (F16).
 * Must run inside a transaction that covers db.settings.
 */
async function clearActivePointers(removed: Set<Id>): Promise<void> {
  for (const key of ["activeWorkspaceId", "activeManuscriptId"]) {
    const row = await db.settings.get(key);
    if (row && removed.has(row.value as Id)) await db.settings.delete(key);
  }
}

/** Every table that holds a manuscript or rows belonging to one. */
function manuscriptTables() {
  return [
    db.manuscripts,
    db.outlineItems,
    db.storyEntries,
    db.chapters,
    db.revisions,
    db.suggestions,
    db.agentMessages,
    db.coverConcepts,
    db.roadmapCards,
    db.researchNotes,
    db.universeNodes,
    db.corkNotes,
  ];
}

/**
 * The body of deleteManuscript. It must run inside a transaction over manuscriptTables(),
 * so a series, its books and their translations are removed together or not at all.
 */
async function removeManuscript(manuscriptId: Id, removed: Set<Id>): Promise<void> {
  const children = await db.manuscripts.where("seriesId").equals(manuscriptId).primaryKeys();
  const translations = await db.manuscripts.where("translationOf").equals(manuscriptId).primaryKeys();
  for (const childId of [...children, ...translations]) await removeManuscript(childId, removed);
  // A book already removed through another path (a series book that is also a translation) is skipped.
  if (!(await db.manuscripts.get(manuscriptId))) return;
  await db.outlineItems.where("manuscriptId").equals(manuscriptId).delete();
  await db.storyEntries.where("manuscriptId").equals(manuscriptId).delete();
  await db.universeNodes.where("manuscriptId").equals(manuscriptId).delete();
  await db.corkNotes.where("manuscriptId").equals(manuscriptId).delete();
  await db.chapters.where("manuscriptId").equals(manuscriptId).delete();
  await db.revisions.where("manuscriptId").equals(manuscriptId).delete();
  await db.suggestions.where("manuscriptId").equals(manuscriptId).delete();
  await db.agentMessages.where("manuscriptId").equals(manuscriptId).delete();
  await db.coverConcepts.where("manuscriptId").equals(manuscriptId).delete();
  await db.roadmapCards.where("manuscriptId").equals(manuscriptId).delete();
  await db.researchNotes.where("manuscriptId").equals(manuscriptId).delete();
  await db.manuscripts.delete(manuscriptId);
  removed.add(manuscriptId);
}

/**
 * Delete a chapter with its revisions and suggestions, and unlink it from the outline.
 * Translations of it are kept, unlinked and flagged `sourceDeleted`, so translated work
 * is never lost by deleting the original (F15).
 */
export function deleteChapter(chapterId: Id): Promise<void> {
  return db.transaction("rw", [db.chapters, db.revisions, db.suggestions, db.outlineItems], async () => {
    await db.revisions.where("chapterId").equals(chapterId).delete();
    await db.suggestions.where("chapterId").equals(chapterId).delete();
    await db.outlineItems.where("chapterId").equals(chapterId).modify((item) => {
      delete item.chapterId;
    });
    // sourceChapterId is not indexed, so translated chapters are found by a scan.
    await db.chapters
      .filter((c) => c.sourceChapterId === chapterId)
      .modify((c) => {
        delete c.sourceChapterId;
        c.sourceDeleted = true;
      });
    await db.chapters.delete(chapterId);
  });
}

/** Delete an outline node and all of its descendants. The linked chapters are kept. */
export function deleteOutlineItem(itemId: Id): Promise<void> {
  return db.transaction("rw", db.outlineItems, async () => {
    const item = await db.outlineItems.get(itemId);
    if (!item) return;
    const all = await db.outlineItems.where("manuscriptId").equals(item.manuscriptId).toArray();
    const doomed = new Set<Id>([itemId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const other of all) {
        if (other.parentId && doomed.has(other.parentId) && !doomed.has(other.id)) {
          doomed.add(other.id);
          grew = true;
        }
      }
    }
    await db.outlineItems.bulkDelete([...doomed]);
  });
}

# UI shell

Vite + React + Tailwind CSS (v4) + shadcn/ui-style components (copied into `src/components/ui`). There is no router: `App.tsx` shows one screen at a time from a sidebar, and the current screen lives in `AppState`. Everything reads and writes the Dexie database defined in `src/db/schema.ts`; no screen keeps its own copy of the data.

## Layout (`src/App.tsx`)
- Left sidebar: the current workspace (pen name), the screens (Manuscripts, Outline, Write, Edit, Format, Book Cover, Export), then the Workspaces button, Settings with the light/dark toggle, and an offline notice. There is no manuscript drop-down; the manuscript is chosen in the Manuscripts screen.
- Main area: the current screen. The active workspace, manuscript and the chapter shared by Write and Edit are in `src/state/AppState.tsx`; the first two are saved in the `settings` table (`activeWorkspaceId`, `activeManuscriptId`, `theme`).

## Screens and the must-have each is for

| Screen file | Must-have | What the author can do | Tables used |
| --- | --- | --- | --- |
| `src/screens/Outline.tsx` | MH-1 outline | Build an act / chapter / scene / beat tree: add, add inside, reorder, indent, outdent, delete; edit title, summary and notes; start from a three-act template; create chapters from the outline or open a node's written chapter; talk to the AI Outliner | `outlineItems`, `chapters`, `agentMessages` |
| `src/screens/Write.tsx` | MH-2 write | Add, order, delete front matter, chapters and back matter; optionally divide the chapters into parts (the Chapters header has Add part beside Add chapter; a part's chapters are nested and foldable under it in the menu, and opening another chapter or part leaves every fold as it was; scenes stay nested under the open chapter; dragging or moving a part takes its chapters with it; a new chapter joins the end of the part being written in; the layers button beside a chapter's title turns it into a part and back; a part's page holds its title and an optional opening page instead of scenes). The chapter's title, its Chapter / Part number, the scene and word counts, the save status, the up / down move arrows and Delete chapter all sit at the top of the writing space, not in a separate bar or the screen header (an arrow is greyed out where it has nowhere to go: the top or bottom of the section, or a part with no part beside it; `canMoveChapter` in `src/lib/chapters.ts`. Delete chapter asks whether to send it to the Scrap bin, where it is kept and can be dragged back, or delete it permanently; a chapter already in the Scrap bin can only be deleted permanently. A scene's delete is greyed out when it is the chapter's only scene; the manuscript status badge sits in the screen header beside the word count; a new section starts untitled for the author to name; only the scrap bin has a fixed name); write in a rich-text editor (bold, italic, headings, quotes, lists, scene breaks; the first words typed into an empty scene start a paragraph, and text left outside a paragraph is wrapped into one, `wrapLooseText` in `src/components/RichEditor.tsx`) that autosaves 600 ms after typing stops (if the window closes or reloads inside that delay, a safety copy kept in localStorage is restored at the next start: `src/lib/draftRecovery.ts`); set chapter status; live word counts against the target | `chapters` |
| `src/screens/Edit.tsx` | MH-3 edit | Read a chapter and add suggested changes from selected text; accept (applies the change) or reject; ask the AI Editor or Proofreader to review the chapter or chat about it; snapshot, compare and restore revisions | `suggestions`, `revisions`, `chapters`, `agentMessages` |
| `src/screens/Format.tsx` | MH-4 format | Set font, size, line spacing, paragraph style, chapter headings, scene break, drop caps, table of contents and trim size; see a live preview built by the same code as the export; ask the AI Formatter | `manuscripts` (embedded `format`), `chapters`, `agentMessages` |
| `src/screens/Export.tsx` | MH-5 and export | Fill in the KDP book details and cover, see a readiness checklist, and export an EPUB 3 file for Amazon KDP | `manuscripts`, `chapters` |

Supporting screens (not must-haves on their own):
- `src/screens/WorkspaceGate.tsx`: the first screen. Choose an author/pen name workspace or create one; nothing else is shown until then. `src/components/WorkspaceSwitcher.tsx` is the "Workspaces" button at the bottom of the left menu (switch or add a workspace, or open the pen name generator: `src/components/PenNameDialog.tsx`, which renames the workspace in use or starts a new workspace under a generated name, suited to the open book's genre or one chosen there).
- `src/screens/Manuscripts.tsx`: rename and delete the open workspace; create, open and delete manuscripts in it; set stage and target word count.
- `src/screens/Settings.tsx`: the author’s own AI provider (OpenAI, Anthropic, Hugging Face, Ollama on this computer or Ollama Cloud) and key, with the stored key’s default model, stored encrypted by `addApiKey` (`src/lib/keyVault.ts`), listed with revoke and delete, and tested on request. “Editing team” (`EditingTeamModels`) gives the developmental editor, line editor, copy editor and proofreader a model each. Below the keys: “Your data” (backup and restore) and “Storage” (`StorageUsage`), which shows what each book’s history takes up and clears it only when the author asks.

## Supporting code
- `src/lib/store.ts`: write operations (create/patch workspaces, manuscripts, outline items, chapters, snapshots).
- `src/lib/epub.ts`: `buildEpub` (EPUB 3 + NCX, cover, TOC, KDP metadata via JSZip), `buildCss` and `buildPreviewDocument` (shared by preview and export).
- `src/lib/ai.ts`: calls the chosen provider straight from the app with the author's key (`askAi`, `requestStageReview`, `requestFormatPreset`) and the role prompts. `src/components/AgentChat.tsx` is the per-role conversation saved in `agentMessages`. Every AI reply bubble has three buttons: Copy (to the clipboard), Reply (quotes the start of that reply above the message box and sends it in front of the author’s answer) and Send to Universe (the orbit icon), which adds the reply to the Universe as a note, or, past a note's 280 characters, as a concept node with a short note attached (`sendReplyToUniverse` in `src/lib/universeNotes.ts`).
- `src/lib/text.ts`, `chapters.ts`, `outline.ts`, `hooks.ts`, `download.ts`: helpers.
- `public/sw.js` and `public/manifest.webmanifest`: let the built app open with no connection.

## Behaviour notes
- No account: nothing asks you to sign in.
- Offline: every screen except the AI features works with no connection. The AI panels say so and disable sending; past conversations stay readable.
- The AI never changes the text on its own: the Editor's and Proofreader's output becomes pending suggestions, and accepting one saves a revision first.
- Accepting a suggestion finds the passage by its exact text. If the passage spans bold or italic text inside one paragraph, that paragraph is rewritten as plain text; if it is not found, nothing changes and the author is told.
- Dependencies were not installed or type-checked by this journeyman.

# Decisions

## The stack

Backend: no. Everything is stored on the author’s computer (IndexedDB), with no accounts and no server.
Archetype: Content / publishing (content-publishing). Publishing apps are read-heavy with a small set of writers; a standard hosted web stack with realtime-capable data covers drafts, publishing, and readers.
- framework: Vite + React (overridden) - A local desktop writing app needs a fast, dependency-light shell that ships as one bundle.
- styling: Tailwind CSS - Utility CSS keeps generated components consistent without a design system to learn.
- ui: shadcn/ui - Copy-in components on top of Tailwind; easy for later agents to modify in place.
- data: IndexedDB (Dexie) (overridden) - Keeps manuscripts, pen names, and outlines stored locally and offline on the user's machine.
- auth: none (overridden) - The app runs on one person's desktop, so there is nothing to log into.
- realtime: none (overridden) - A single-user offline app has no second party to sync with.
- deploy: static bundle (PWA-ready) (overridden) - Ships as a self-contained, installable desktop-ready app with no server to run.
- integrations: none - No domain-specific integrations required by default.

## Overrides

### data: Convex -> Convex + local cache (Dexie)

- **Why:** The wizard answer for connectivity is "offline-capable", so reads must survive an outage.
- **By:** rule:offline-capable-needs-local-cache
- **When:** 2026-10-09T02:23:57.176Z

### framework: Next.js -> Vite + React

- **Why:** A local desktop writing app needs a fast, dependency-light shell that ships as one bundle.
- **By:** recommender
- **When:** 2026-10-09T02:23:57.178Z

### data: Convex + local cache (Dexie) -> IndexedDB (Dexie)

- **Why:** Keeps manuscripts, pen names, and outlines stored locally and offline on the user's machine.
- **By:** recommender
- **When:** 2026-10-09T02:23:57.178Z

### auth: Clerk -> none

- **Why:** The app runs on one person's desktop, so there is nothing to log into.
- **By:** recommender
- **When:** 2026-10-09T02:23:57.178Z

### realtime: Convex -> none

- **Why:** A single-user offline app has no second party to sync with.
- **By:** recommender
- **When:** 2026-10-09T02:23:57.178Z

### deploy: Vercel -> static bundle (PWA-ready)

- **Why:** Ships as a self-contained, installable desktop-ready app with no server to run.
- **By:** recommender
- **When:** 2026-10-09T02:23:57.178Z

### backend gate: yes -> no (correction)

- **Why:** The original line ("Backend: yes. People sign in") was computed before the overrides above and never recalculated. With auth, realtime and deploy all set to none and data in IndexedDB, there is no backend.
- **By:** the project, at the person’s request, after the Ganger team confirmed the bug
- **When:** 2026-11-15

## What the person decided

The foreman asked; these answers stand over anything a journeyman would otherwise choose.

- Round 1: The AI staff (editor, formatter and so on) need an AI service to work, and that means being online. Should the app ask you for your own AI key, such as one from OpenAI or Anthropic, or should the first version leave the AI staff out and focus on outlining, writing, editing, formatting and export? **It should ask the user for an API key from their provider**
- Round 11: If your AI key is missing or you are offline, should 'Finish developmental' stay blocked until the AI can give feedback, or should it let you finish the pass with no feedback? **Left to the foreman.**
- 2026-11-22 (maintained directly, from the author's design feedback on Write): Parts are their own division of the manuscript, with chapters nested in parts and scenes in chapters, and **parts are optional**: a book can stay with chapters and scenes only. Stored as a part divider in the chapters section (`Chapter.isPart`), with every chapter after it, up to the next part, belonging to it. The book stays one ordered list, so export, editing and translation keep reading it in order with no new database version. In the same change, Write's separate chapter title bar was folded into the top of the writing space.
- 2026-12-02 (maintained directly, from the author's feedback on research): Research items open in a window of their own, with the Researcher to talk to about the item or a passage selected in it. A Researcher report waits as a draft in that window until the author keeps it (as Markdown or PDF) or discards it. The research repository takes PDFs. **pdfjs-dist (Mozilla's pdf.js, Apache-2.0) is added as a dependency** to read a PDF's text: it is bundled with the app and loaded only when a PDF is chosen, so the app stays fully offline with no backend. Writing a PDF needed no library (`src/lib/pdfWrite.ts`, standard fonts only). The desktop wrapper now lets the app open its own research windows; any other address still goes to the browser.
- 2026-12-02 (maintained directly, from the author's question about working offline): The dictionary and thesaurus work offline. They used to ask dictionaryapi.dev and Datamuse for every word, so they failed with no connection (and said "needs an internet connection" for any failure, even a service being down). **WordNet 3.1 (Princeton's English word database, through the wordnet-db development package) is bundled** as a 14.5 MB file made at build time and loaded on the first lookup; the online services are asked only about words WordNet lacks. Pronunciation was left out at the author's choice.
- 2026-12-02 (maintained directly, from the author's design feedback on the Universe): The Universe is a node graph like Obsidian's, with each node's card in a side panel. Nodes are coloured by kind (Characters teal, Locations green, and so on), and the author can give any node its own colour; tags no longer set colours. A word in the manuscript is linked to a node by right-clicking it in Write, which makes it one of the node's names (an alias), so every place it appears counts, and linked words are marked in the node's colour on screen without changing the text. The graph is drawn without a library.
- 2026-12-03 (maintained directly, from the author's question about how authors choose pen names): The pen name generator became a pen name workshop that follows the usual practice: the reasons for a pen name, ideas from the author's own names (the most common method) as well as genre styles, a shortlist with notes, checks before choosing (a well-known author's name, length on a thumbnail, easy to say and spell) and search links the author opens themselves, so no name leaves the computer unless they choose. The genre styles grew from four to ten, with bigger lists and initials. AI cover mockups for suggestions are now painted only on request ("Draw cover"), not for every suggestion, since there are more suggestions and each picture is billed.
- 2026-12-03 (maintained directly, from the author's design feedback on the Universe): The Cork board was folded into the Universe. Notes are minimal cards floating in the graph (no cork background), attached to nodes, coloured and tagged, limited to 280 characters, and able to link to a passage of the manuscript: the author's choice of an exact passage with an estimated page, since the book has no fixed pages while it is written (pages depend on the print size, and an ebook reflows). The page is estimated from the words before the passage at the book's page size. An AI reply longer than a note becomes a concept node with a short note attached, at the author's choice. Notes from the Cork board are kept and given a place in the graph.

Written by Ganger from the stack decision and every override, with its reason.

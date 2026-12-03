import { useState } from "react";
import { AlertTriangle, Check, CheckCircle2, ExternalLink, Info, Palette, RefreshCw, Sparkles, Star, Trash2, X } from "lucide-react";
import type { PenNameWorkshop, ShortlistedName, Workspace } from "@/db/schema";
import type { Genre } from "@/lib/genres";
import {
  checkPenName,
  generatePenNames,
  nameStyleLabel,
  namesFromPersonal,
  PEN_NAME_REASONS,
  searchLinks,
  type PenNameReason,
  type PersonalIdea,
} from "@/lib/penNames";
import { buildCoverPrompt, DEFAULT_COVER_BRIEF, generateCoverImage, IMAGE_PROVIDER_LABEL, useImageAiSettings } from "@/lib/imageAi";
import { patchWorkspace } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useApp } from "@/state/AppState";
import { CoverMockup } from "@/components/CoverMockup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const SUGGESTIONS = 6;
const EMPTY: PenNameWorkshop = { reasons: [], personal: [], shortlist: [] };

/** The prompt for an image-AI cover mockup of one pen name: the title and the name, lettered in the genre's look. */
function mockupPrompt(title: string, penName: string, genre: Genre | undefined): string {
  return buildCoverPrompt({
    title,
    subtitle: "",
    author: penName,
    genre,
    brief: {
      ...DEFAULT_COVER_BRIEF,
      subject: "a single striking image suited to the genre, kept simple so the title and author name read clearly",
      lettering: true,
    },
  });
}

/**
 * The pen name workshop, following how authors usually choose a pen name: (1) say why you want
 * one, (2) find ideas, from names that mean something to you or in a style that suits the genre,
 * or type your own, (3) keep a shortlist with notes, (4) check each name (a well-known author's?
 * easy to say and spell? readable as a store thumbnail? and search for it yourself), then use one.
 * Tips on publishing under a pen name close it. The reasons, your names and the shortlist are
 * saved with the workspace (`store`), on this computer.
 */
export function PenNamePicker({
  idPrefix,
  title,
  genre,
  currentName,
  onChoose,
  store,
}: {
  idPrefix: string;
  /** The book's title, shown on the mockups. */
  title: string;
  genre: Genre | undefined;
  /** The pen name now in use, if any. */
  currentName: string;
  onChoose: (name: string) => void | Promise<void>;
  /** The workspace the workshop's reasons, names and shortlist are kept on. */
  store?: Workspace;
}) {
  const { navigate, workspaces } = useApp();
  const ai = useImageAiSettings();
  const [local, setLocal] = useState<PenNameWorkshop>(EMPTY);
  const workshop = store ? { ...EMPTY, ...store.penNameWorkshop } : local;
  const reasons = workshop.reasons as PenNameReason[];
  const [tab, setTab] = useState<"personal" | "genre" | "type">("personal");
  const [genreIdeas, setGenreIdeas] = useState<string[]>([]);
  const [personalIdeas, setPersonalIdeas] = useState<PersonalIdea[]>([]);
  const [word, setWord] = useState("");
  const [typed, setTyped] = useState("");
  const [pictures, setPictures] = useState<Record<string, Blob>>({});
  const [drawing, setDrawing] = useState<string | null>(null);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shownName = currentName.trim();
  const otherNames = workspaces.filter((w) => w.id !== store?.id).map((w) => w.name);

  function save(changes: Partial<PenNameWorkshop>) {
    const next = { ...workshop, ...changes };
    if (store) void patchWorkspace(store.id, { penNameWorkshop: next });
    else setLocal(next);
  }

  const shortlisted = (name: string) => workshop.shortlist.some((s) => s.name.toLowerCase() === name.toLowerCase());
  function toggleShortlist(name: string) {
    save({
      shortlist: shortlisted(name)
        ? workshop.shortlist.filter((s) => s.name.toLowerCase() !== name.toLowerCase())
        : [...workshop.shortlist, { name, note: "", addedAt: Date.now() }],
    });
  }

  async function choose(name: string) {
    if (busy) return;
    setBusy(true);
    try {
      await onChoose(name);
    } finally {
      setBusy(false);
    }
  }

  /** Draws an AI cover mockup for a name, when the author asks (each picture is billed by their provider). */
  async function draw(name: string) {
    if (!ai || drawing) return;
    setDrawError(null);
    setDrawing(name);
    try {
      const image = await generateCoverImage(ai, mockupPrompt(title, name, genre));
      setPictures((previous) => ({ ...previous, [name]: image }));
    } catch (e) {
      setDrawError(e instanceof Error ? e.message : "The cover mockup could not be drawn.");
    } finally {
      setDrawing(null);
    }
  }

  function addWord() {
    const w = word.trim();
    if (!w || workshop.personal.some((p) => p.toLowerCase() === w.toLowerCase())) return;
    save({ personal: [...workshop.personal, w] });
    setWord("");
  }

  const personalWordCount = workshop.personal.flatMap((p) => p.trim().split(/\s+/)).filter(Boolean).length;
  const step = (n: number, text: string) => (
    <p className="flex items-center gap-2 text-sm font-medium">
      <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[11px] text-primary-foreground">{n}</span>
      {text}
    </p>
  );

  /** One suggestion: its mockup, the name, how it was made, and what to do with it. */
  const idea = (name: string, how?: string) => {
    const inUse = name.toLowerCase() === shownName.toLowerCase();
    const listed = shortlisted(name);
    return (
      <div key={name} role="listitem" className="flex items-center gap-3 rounded-md border border-border p-2">
        <CoverMockup title={title} author={name} genre={genre} size="sm" image={pictures[name]} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="truncate text-sm font-medium">{name}</p>
          {how ? <p className="text-[11px] text-muted-foreground">{how}</p> : null}
          {drawing === name ? <p className="text-xs text-muted-foreground">Drawing the cover...</p> : null}
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant={listed ? "secondary" : "outline"} onClick={() => toggleShortlist(name)}>
              <Star className={cn(listed && "fill-current")} /> {listed ? "Shortlisted" : "Shortlist"}
            </Button>
            <Button type="button" size="sm" variant={inUse ? "secondary" : "default"} disabled={inUse || busy} onClick={() => void choose(name)}>
              {inUse ? (
                <>
                  <Check /> In use
                </>
              ) : (
                "Use this name"
              )}
            </Button>
            {ai && !pictures[name] ? (
              <Button type="button" size="sm" variant="ghost" disabled={drawing !== null} onClick={() => void draw(name)}>
                <Palette /> Draw cover
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5 rounded-lg border border-border p-4" aria-label="Pen name workshop">
      <div className="flex flex-wrap items-start gap-5">
        <div className="space-y-1">
          <p className="text-sm font-medium">Pen name</p>
          <p className="max-w-xs text-xs text-muted-foreground">
            {shownName
              ? `${shownName} is the pen name for this workspace. It goes on the title page and the cover.`
              : "No pen name yet. Work through the steps below, or type your own."}
          </p>
        </div>
        <div className="ml-auto">
          <CoverMockup title={title} author={shownName} genre={genre} size="sm" image={shownName ? pictures[shownName] : undefined} />
        </div>
      </div>

      {/* 1. Why a pen name */}
      <section className="space-y-2">
        {step(1, "Why a pen name?")}
        <div className="flex flex-wrap gap-1.5">
          {PEN_NAME_REASONS.map((r) => {
            const on = reasons.includes(r.id);
            return (
              <button
                key={r.id}
                type="button"
                aria-pressed={on}
                onClick={() => save({ reasons: on ? reasons.filter((x) => x !== r.id) : [...reasons, r.id] })}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs transition-colors",
                  on ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent",
                )}
              >
                {r.label}
              </button>
            );
          })}
        </div>
        {reasons.length > 0 ? (
          <ul className="space-y-1 text-xs text-muted-foreground">
            {PEN_NAME_REASONS.filter((r) => reasons.includes(r.id)).map((r) => (
              <li key={r.id} className="flex gap-1.5">
                <Info className="mt-0.5 size-3 shrink-0" /> {r.tip}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">Optional. Your reasons steer the suggestions and the tips.</p>
        )}
      </section>

      {/* 2. Find ideas */}
      <section className="space-y-3">
        {step(2, "Find ideas")}
        <div className="flex flex-wrap gap-1 border-b border-border" role="tablist">
          {(
            [
              ["personal", "From your own names"],
              ["genre", "Suited to the genre"],
              ["type", "Type your own"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "-mb-px border-b-2 px-3 py-1.5 text-sm transition-colors",
                tab === id ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "personal" ? (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              The way many authors find theirs: a middle name, a grandparent's or family name, a place that matters to you. Add a few,
              and Boxcar pairs them, makes initials of them, and finds names hidden in their letters. They stay on this computer.
            </p>
            {reasons.includes("privacy") ? (
              <p className="flex gap-1.5 text-xs text-warning">
                <AlertTriangle className="mt-0.5 size-3 shrink-0" /> For privacy, prefer names people won't connect with you, such as a
                grandparent's maiden name, over your own first or family name.
              </p>
            ) : null}
            <div className="flex flex-wrap gap-1">
              {workshop.personal.map((p) => (
                <span key={p} className="flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs">
                  {p}
                  <button type="button" aria-label={`Remove ${p}`} className="text-muted-foreground hover:text-foreground" onClick={() => save({ personal: workshop.personal.filter((x) => x !== p) })}>
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                addWord();
              }}
            >
              <Input id={`${idPrefix}-personal`} value={word} hint="e.g. your middle name, Grandma Rose, Marlowe Street" aria-label="A name or place that means something to you" onChange={(e) => setWord(e.target.value)} />
              <Button type="submit" variant="outline" disabled={!word.trim()}>
                Add
              </Button>
            </form>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={personalWordCount < 2}
              title={personalWordCount < 2 ? "Add at least two names or words first" : undefined}
              onClick={() => setPersonalIdeas(namesFromPersonal(workshop.personal, SUGGESTIONS, personalIdeas.map((i) => i.name)))}
            >
              <Sparkles /> {personalIdeas.length ? "Suggest again" : "Suggest from these"}
            </Button>
            {personalIdeas.length ? (
              <div className="grid gap-2 sm:grid-cols-2" role="list" aria-label="Pen names from your own names">
                {personalIdeas.map((i) => idea(i.name, i.how))}
              </div>
            ) : null}
          </div>
        ) : tab === "genre" ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" disabled={!genre} onClick={() => setGenreIdeas(generatePenNames(genre, SUGGESTIONS, [], reasons))}>
                <Sparkles /> {genreIdeas.length ? "Suggest again" : "Generate pen names"}
              </Button>
              {genreIdeas.length ? (
                <Button type="button" size="sm" variant="ghost" disabled={!genre} onClick={() => setGenreIdeas(generatePenNames(genre, SUGGESTIONS, genreIdeas, reasons))}>
                  <RefreshCw /> Shuffle
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              {genre ? `Names ${nameStyleLabel(genre)}, in the forms they know: full names, initials, a middle initial.` : "Choose a genre first. Names are picked to suit it."}
            </p>
            {genreIdeas.length ? (
              <div className="grid gap-2 sm:grid-cols-2" role="list" aria-label="Generated pen names">
                {genreIdeas.map((name) => idea(name))}
              </div>
            ) : null}
          </div>
        ) : (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim() && !shortlisted(typed.trim())) toggleShortlist(typed.trim());
              setTyped("");
            }}
          >
            <Label htmlFor={`${idPrefix}-typed-pen-name`}>A pen name you have in mind</Label>
            <div className="flex gap-2">
              <Input id={`${idPrefix}-typed-pen-name`} value={typed} hint="e.g. Jane Marlowe" onChange={(e) => setTyped(e.target.value)} />
              <Button type="submit" variant="outline" disabled={!typed.trim()}>
                <Star /> Shortlist
              </Button>
              <Button type="button" variant="outline" disabled={!typed.trim() || busy || typed.trim() === shownName} onClick={() => void choose(typed.trim()).then(() => setTyped(""))}>
                Use this name
              </Button>
            </div>
          </form>
        )}

        {ai ? (
          <p className="text-xs text-muted-foreground">
            "Draw cover" paints a mockup with {IMAGE_PROVIDER_LABEL[ai.provider]} using your image key; each picture is billed by the provider.
          </p>
        ) : (
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            The drawn mockups need no key. Add an image AI key in Settings to have covers painted by AI.
            <Button type="button" size="sm" variant="ghost" className="h-auto px-1 py-0 text-xs underline" onClick={() => navigate("settings")}>
              Open Settings
            </Button>
          </p>
        )}
        {drawError ? <p className="text-xs text-destructive">{drawError}</p> : null}
      </section>

      {/* 3 and 4. Shortlist and checks */}
      <section className="space-y-3">
        {step(3, `Shortlist and check${workshop.shortlist.length ? ` (${workshop.shortlist.length})` : ""}`)}
        {workshop.shortlist.length === 0 ? (
          <p className="text-xs text-muted-foreground">Shortlist the names you like. Each one is checked here, side by side, before you choose.</p>
        ) : (
          <div className="space-y-3" role="list" aria-label="Shortlisted pen names">
            {workshop.shortlist.map((entry) => (
              <ShortlistCard
                key={entry.name}
                entry={entry}
                title={title}
                genre={genre}
                picture={pictures[entry.name]}
                inUse={entry.name.toLowerCase() === shownName.toLowerCase()}
                otherNames={otherNames}
                busy={busy}
                onNote={(note) => save({ shortlist: workshop.shortlist.map((s) => (s.name === entry.name ? { ...s, note } : s)) })}
                onRemove={() => toggleShortlist(entry.name)}
                onUse={() => void choose(entry.name)}
              />
            ))}
          </div>
        )}
      </section>

      {/* 5. Using a pen name */}
      <details className="rounded-md border border-border px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium">Using a pen name: what authors usually do</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          <li>Search for the name before you settle on it, especially in your genre, and look for a free social handle and website.</li>
          <li>Keep one pen name per genre or brand, and use it the same way everywhere: covers, store pages, social media, your website.</li>
          <li>Stores such as Amazon KDP let you publish under a pen name; you are still paid, and taxed, under your legal name.</li>
          <li>In many countries, including the US, you can register a copyright under a pen name, and may also give your legal name.</li>
          <li>Don't use a real, well-known person's name, or one that suggests you are someone you aren't.</li>
          <li>Say it aloud, and look at it as a small cover in a store's search results: it should be easy to hear, spell and read.</li>
        </ul>
        <p className="mt-2 text-[11px] text-muted-foreground">General information, not legal advice. Rules differ by country and by store.</p>
      </details>
    </div>
  );
}

/** A shortlisted name with the author's note, its mockups at full size and as a store thumbnail, its checks and its search links. */
function ShortlistCard({
  entry,
  title,
  genre,
  picture,
  inUse,
  otherNames,
  busy,
  onNote,
  onRemove,
  onUse,
}: {
  entry: ShortlistedName;
  title: string;
  genre: Genre | undefined;
  picture?: Blob;
  inUse: boolean;
  otherNames: string[];
  busy: boolean;
  onNote: (note: string) => void;
  onRemove: () => void;
  onUse: () => void;
}) {
  const [note, setNote] = useState(entry.note);
  const checks = checkPenName(entry.name, otherNames);
  return (
    <div role="listitem" className="flex flex-wrap gap-4 rounded-md border border-border p-3">
      <div className="flex items-end gap-3">
        <div className="space-y-1 text-center">
          <CoverMockup title={title} author={entry.name} genre={genre} size="sm" image={picture} />
          <p className="text-[10px] text-muted-foreground">Cover</p>
        </div>
        <div className="space-y-1 text-center">
          <CoverMockup title={title} author={entry.name} genre={genre} size="xs" image={picture} zoomable={false} />
          <p className="text-[10px] text-muted-foreground">Thumbnail</p>
        </div>
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <p className="font-serif text-base font-semibold">
            {entry.name} {inUse ? <span className="ml-1 rounded bg-success/15 px-1.5 py-0.5 align-middle font-sans text-[10px] text-success">In use</span> : null}
          </p>
          <div className="flex shrink-0 gap-1">
            <Button type="button" size="sm" disabled={inUse || busy} onClick={onUse}>
              {inUse ? "In use" : "Use this name"}
            </Button>
            <Button type="button" size="icon" variant="ghost" title="Remove from the shortlist" aria-label={`Remove ${entry.name} from the shortlist`} onClick={onRemove}>
              <Trash2 />
            </Button>
          </div>
        </div>
        <Input
          value={note}
          aria-label={`Note on ${entry.name}`}
          hint="Your note: why you like it, what it means to you"
          className="h-8 text-xs"
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note !== entry.note && onNote(note)}
        />
        <ul className="space-y-1">
          {checks.map((c) => (
            <li key={c.text} className={cn("flex gap-1.5 text-xs", c.level === "warn" ? "text-destructive" : c.level === "note" ? "text-warning" : "text-muted-foreground")}>
              {c.level === "ok" ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />}
              {c.text}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-xs text-muted-foreground">Search for it:</span>
          {searchLinks(entry.name).map((link) => (
            <a
              key={link.label}
              href={link.url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] hover:bg-accent"
            >
              {link.label} <ExternalLink className="size-3" />
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

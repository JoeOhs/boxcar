import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { GenreCategory } from "@/lib/genres";
import { CATEGORY_LABEL, genreById, genresIn } from "@/lib/genres";
import { createWorkspace, patchWorkspace } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useApp } from "@/state/AppState";
import { PenNamePicker } from "@/components/PenNamePicker";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

/**
 * The pen name generator, opened from the Workspaces panel: from any screen, choose a new pen
 * name for the workspace in use, or start a new workspace under a generated name. The names
 * suit a genre, so it starts on the open book's genre (and shows its title on the mockups).
 */
export function PenNameDialog({ onClose }: { onClose: () => void }) {
  const { workspace, manuscript, selectWorkspace, navigate } = useApp();
  const [target, setTarget] = useState<"this" | "new">(workspace ? "this" : "new");
  const [genreId, setGenreId] = useState(manuscript?.genre ?? "");
  const genre = genreById(genreId);
  const title = manuscript?.title.trim() || "Your Book Title";

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  async function choose(name: string) {
    if (target === "this" && workspace) {
      await patchWorkspace(workspace.id, { name });
      return;
    }
    const created = await createWorkspace(name);
    onClose();
    navigate("manuscripts");
    selectWorkspace(created.id);
  }

  const option = (value: "this" | "new", label: string, detail: string) => (
    <button
      type="button"
      aria-pressed={target === value}
      onClick={() => setTarget(value)}
      className={cn(
        "flex-1 rounded-md border px-3 py-2 text-left text-sm transition-colors",
        target === value ? "border-primary bg-primary/10" : "border-border hover:bg-accent",
      )}
    >
      <span className="block font-medium">{label}</span>
      <span className="block text-xs text-muted-foreground">{detail}</span>
    </button>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label="Pen name generator" className="my-auto w-full max-w-2xl space-y-4 rounded-lg border border-border bg-card p-5 text-card-foreground shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg font-semibold">Pen name generator</h2>
            <p className="text-sm text-muted-foreground">Names are picked to suit the genre, and shown on a cover mockup.</p>
          </div>
          <Button variant="ghost" size="icon" aria-label="Close" title="Close" onClick={onClose}>
            <X />
          </Button>
        </div>

        <div className="space-y-1.5">
          <Label>The name is for</Label>
          <div className="flex gap-2">
            {workspace ? option("this", "This workspace", `Change the pen name "${workspace.name || "No pen name yet"}"`) : null}
            {option("new", "A new workspace", "Start a workspace under the name you choose")}
          </div>
        </div>

        <div className="space-y-1">
          <Label htmlFor="pen-genre">Genre</Label>
          <Select id="pen-genre" value={genreId} onChange={(e) => setGenreId(e.target.value)}>
            <option value="">Choose a genre…</option>
            {(["fiction", "nonfiction"] as GenreCategory[]).map((category) => (
              <optgroup key={category} label={CATEGORY_LABEL[category]}>
                {genresIn(category).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
          {manuscript ? <p className="text-xs text-muted-foreground">Starts on the genre of {manuscript.title || "the open book"}.</p> : null}
        </div>

        <PenNamePicker
          key={`${target}:${genreId}`}
          idPrefix="dialog"
          title={title}
          genre={genre}
          currentName={target === "this" ? (workspace?.name ?? "") : ""}
          store={workspace ?? undefined}
          onChoose={choose}
        />
      </div>
    </div>,
    document.body,
  );
}

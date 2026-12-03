import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import { Bookmark } from "lucide-react";
import type { CorkNote, Id, UniverseNode } from "@/db/schema";
import { nodeColor, UNIVERSE_KIND_LABEL } from "@/lib/universe";
import { degrees, graphEdges, placeNodes, stepLayout, type GraphPoint } from "@/lib/universeGraph";
import { noteColor, quoteSnippet, type LinkPlace } from "@/lib/universeNotes";
import { cn } from "@/lib/utils";

// Where each book's nodes were last placed, so leaving the Universe and coming back keeps the layout.
const remembered = new Map<Id, Map<Id, GraphPoint>>();

/** A note card's width in graph units. */
export const NOTE_WIDTH = 184;

type Drag =
  | { type: "pan"; startX: number; startY: number; panX: number; panY: number; moved: boolean }
  | { type: "node"; id: Id; moved: boolean }
  | { type: "link"; from: Id; x: number; y: number }
  | { type: "note"; id: Id; dx: number; dy: number; x: number; y: number; moved: boolean }
  | { type: "attach"; from: Id; x: number; y: number };

/**
 * The Universe as a graph: every node a coloured dot (its kind's colour, or its own), every
 * connection a line, and the notes as small cards floating among them (a dashed line to the node
 * a note is attached to). Drag the background to move around, scroll to zoom, drag a node or a
 * note to move it, Shift-drag from one node to another to connect them, and Shift-drag from a
 * note to a node to attach it. Clicking a node or a note opens its card.
 */
export function UniverseGraph({
  manuscriptId,
  nodes,
  notes = [],
  selectedId,
  selectedNoteId = null,
  focusId,
  onSelect,
  onConnect,
  onSelectNote,
  onMoveNote,
  onAttachNote,
  placeOf,
  onOpenLink,
}: {
  manuscriptId: Id;
  /** The nodes to show (already filtered by kind and search). */
  nodes: UniverseNode[];
  notes?: CorkNote[];
  selectedId: Id | null;
  selectedNoteId?: Id | null;
  /** A node to bring to the middle of the view, e.g. one picked from the search. */
  focusId?: Id | null;
  onSelect: (id: Id | null) => void;
  onConnect: (from: Id, to: Id) => void;
  onSelectNote?: (id: Id) => void;
  onMoveNote?: (id: Id, x: number, y: number) => void;
  onAttachNote?: (noteId: Id, nodeId: Id) => void;
  /** Where a note's link points (chapter and estimated page), for its bookmark. */
  placeOf?: (note: CorkNote) => LinkPlace | null;
  onOpenLink?: (note: CorkNote) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const points = useMemo(() => {
    const known = remembered.get(manuscriptId) ?? new Map<Id, GraphPoint>();
    remembered.set(manuscriptId, known);
    return known;
  }, [manuscriptId]);
  const edges = useMemo(() => graphEdges(nodes), [nodes]);
  const degree = useMemo(() => degrees(edges), [edges]);
  const [, setFrame] = useState(0);
  const [view, setView] = useState({ x: 0, y: 0, zoom: 1 });
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [hoverId, setHoverId] = useState<Id | null>(null);
  const drag = useRef<Drag | null>(null);
  const heat = useRef(1);
  const running = useRef(false);

  // Place new nodes, then let the layout settle, redrawing each frame until it is still.
  const shape = nodes.map((n) => `${n.id}:${n.links.join(",")}`).join("|");
  useEffect(() => {
    placeNodes(points, nodes, edges);
    heat.current = Math.max(heat.current, 0.6);
    run();
  }, [shape]);

  function run() {
    if (running.current) return;
    running.current = true;
    const tick = () => {
      const moved = stepLayout(points, edges, heat.current);
      heat.current = Math.max(0.05, heat.current * 0.985);
      setFrame((f) => f + 1);
      if (moved > 0.05 || drag.current?.type === "node") requestAnimationFrame(tick);
      else running.current = false;
    };
    requestAnimationFrame(tick);
  }

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // Bring a node to the middle when asked (a search result, or a node opened from Write).
  useEffect(() => {
    const p = focusId ? points.get(focusId) : undefined;
    if (p) setView((v) => ({ ...v, x: -p.x * v.zoom, y: -p.y * v.zoom }));
  }, [focusId, points.size]);

  /** A pointer position in graph coordinates. */
  function toGraph(clientX: number, clientY: number) {
    const box = boxRef.current!.getBoundingClientRect();
    return {
      x: (clientX - box.left - box.width / 2 - view.x) / view.zoom,
      y: (clientY - box.top - box.height / 2 - view.y) / view.zoom,
    };
  }

  const radius = (id: Id) => 7 + Math.min(10, (degree.get(id) ?? 0) * 1.5);

  function nodeAt(clientX: number, clientY: number): Id | null {
    const g = toGraph(clientX, clientY);
    let best: Id | null = null;
    let bestD = Infinity;
    for (const node of nodes) {
      const p = points.get(node.id);
      if (!p) continue;
      const d = Math.hypot(p.x - g.x, p.y - g.y);
      if (d < radius(node.id) + 6 && d < bestD) {
        best = node.id;
        bestD = d;
      }
    }
    return best;
  }

  /** Where a note is drawn: where it is being dragged to, or where it was saved. */
  function notePlace(note: CorkNote) {
    const d = drag.current;
    return d?.type === "note" && d.id === note.id ? { x: d.x, y: d.y } : { x: note.x, y: note.y };
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    boxRef.current?.setPointerCapture(e.pointerId);
    const id = nodeAt(e.clientX, e.clientY);
    if (id && e.shiftKey) {
      const g = toGraph(e.clientX, e.clientY);
      drag.current = { type: "link", from: id, x: g.x, y: g.y };
    } else if (id) {
      drag.current = { type: "node", id, moved: false };
      const p = points.get(id);
      if (p) p.held = true;
    } else {
      drag.current = { type: "pan", startX: e.clientX, startY: e.clientY, panX: view.x, panY: view.y, moved: false };
    }
  }

  function onNotePointerDown(e: ReactPointerEvent<HTMLDivElement>, note: CorkNote) {
    if (e.button !== 0) return;
    e.stopPropagation();
    boxRef.current?.setPointerCapture(e.pointerId);
    const g = toGraph(e.clientX, e.clientY);
    drag.current = e.shiftKey
      ? { type: "attach", from: note.id, x: g.x, y: g.y }
      : { type: "note", id: note.id, dx: g.x - note.x, dy: g.y - note.y, x: note.x, y: note.y, moved: false };
    setFrame((f) => f + 1);
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) {
      setHoverId(nodeAt(e.clientX, e.clientY));
      return;
    }
    const g = toGraph(e.clientX, e.clientY);
    if (d.type === "pan") {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      setView((v) => ({ ...v, x: d.panX + dx, y: d.panY + dy }));
    } else if (d.type === "node") {
      const p = points.get(d.id);
      if (!p) return;
      if (Math.hypot(g.x - p.x, g.y - p.y) > 2) d.moved = true;
      p.x = g.x;
      p.y = g.y;
      heat.current = Math.max(heat.current, 0.3);
      run();
    } else if (d.type === "note") {
      const x = g.x - d.dx;
      const y = g.y - d.dy;
      if (Math.hypot(x - d.x, y - d.y) > 1) d.moved = true;
      drag.current = { ...d, x, y, moved: d.moved || Math.hypot(x - d.x, y - d.y) > 1 };
      setFrame((f) => f + 1);
    } else {
      drag.current = { ...d, x: g.x, y: g.y };
      setHoverId(nodeAt(e.clientX, e.clientY));
    }
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.type === "node") {
      const p = points.get(d.id);
      if (p) p.held = false;
      if (!d.moved) onSelect(d.id);
    } else if (d.type === "pan") {
      if (!d.moved) onSelect(null);
    } else if (d.type === "note") {
      if (d.moved) onMoveNote?.(d.id, Math.round(d.x), Math.round(d.y));
      else onSelectNote?.(d.id);
      setFrame((f) => f + 1);
    } else {
      const target = nodeAt(e.clientX, e.clientY);
      if (d.type === "link" && target && target !== d.from) onConnect(d.from, target);
      if (d.type === "attach" && target) onAttachNote?.(d.from, target);
      setFrame((f) => f + 1);
    }
  }

  function onWheel(e: ReactWheelEvent<HTMLDivElement>) {
    const box = boxRef.current!.getBoundingClientRect();
    const mx = e.clientX - box.left - box.width / 2;
    const my = e.clientY - box.top - box.height / 2;
    setView((v) => {
      const zoom = Math.min(3, Math.max(0.25, v.zoom * Math.exp(-e.deltaY * 0.0015)));
      // Zoom around the pointer, so the spot under it stays put.
      return { zoom, x: mx - ((mx - v.x) / v.zoom) * zoom, y: my - ((my - v.y) / v.zoom) * zoom };
    });
  }

  const active = hoverId ?? selectedId;
  const neighbours = new Set<Id>(active ? edges.filter(([a, b]) => a === active || b === active).flat() : []);
  const dragging = drag.current;
  const lineDrag = dragging?.type === "link" || dragging?.type === "attach" ? dragging : null;
  const lineFrom = lineDrag?.type === "link" ? points.get(lineDrag.from) : undefined;
  const attachFrom = lineDrag?.type === "attach" ? notes.find((n) => n.id === lineDrag.from) : undefined;
  const hovered = hoverId ? nodes.find((n) => n.id === hoverId) : undefined;
  const hoveredPoint = hoverId ? points.get(hoverId) : undefined;
  const transform = `translate(${size.width / 2 + view.x}px, ${size.height / 2 + view.y}px) scale(${view.zoom})`;

  return (
    <div
      ref={boxRef}
      className={cn("relative size-full touch-none select-none", hoverId ? "cursor-pointer" : "cursor-grab")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => !drag.current && setHoverId(null)}
      onWheel={onWheel}
    >
      <svg role="img" aria-label="The Universe as a graph of connected nodes" className="absolute inset-0 size-full">
        <g transform={`translate(${size.width / 2 + view.x} ${size.height / 2 + view.y}) scale(${view.zoom})`}>
          {edges.map(([a, b]) => {
            const pa = points.get(a);
            const pb = points.get(b);
            if (!pa || !pb) return null;
            const lit = active !== null && (a === active || b === active);
            return (
              <line
                key={`${a}|${b}`}
                x1={pa.x}
                y1={pa.y}
                x2={pb.x}
                y2={pb.y}
                className={lit ? "stroke-foreground/60" : "stroke-muted-foreground/30"}
                strokeWidth={lit ? 1.6 / view.zoom : 1 / view.zoom}
              />
            );
          })}
          {/* A note's dashed line to the node it is attached to. */}
          {notes.map((note) => {
            const p = note.nodeId ? points.get(note.nodeId) : undefined;
            if (!p || !nodes.some((n) => n.id === note.nodeId)) return null;
            const at = notePlace(note);
            return (
              <line
                key={`note-${note.id}`}
                x1={at.x + NOTE_WIDTH / 2}
                y1={at.y + 14}
                x2={p.x}
                y2={p.y}
                stroke={noteColor(note)}
                strokeOpacity={0.7}
                strokeDasharray="4 4"
                strokeWidth={1.2 / view.zoom}
              />
            );
          })}
          {lineFrom && lineDrag ? (
            <line x1={lineFrom.x} y1={lineFrom.y} x2={lineDrag.x} y2={lineDrag.y} className="stroke-primary" strokeDasharray="4 4" strokeWidth={1.5 / view.zoom} />
          ) : null}
          {attachFrom && lineDrag ? (
            <line
              x1={attachFrom.x + NOTE_WIDTH / 2}
              y1={attachFrom.y + 14}
              x2={lineDrag.x}
              y2={lineDrag.y}
              stroke={noteColor(attachFrom)}
              strokeDasharray="4 4"
              strokeWidth={1.5 / view.zoom}
            />
          ) : null}
          {nodes.map((node) => {
            const p = points.get(node.id);
            if (!p) return null;
            const r = radius(node.id);
            const dim = active !== null && node.id !== active && !neighbours.has(node.id);
            const showLabel = view.zoom >= 0.6 || node.id === active || neighbours.has(node.id);
            return (
              <g key={node.id} transform={`translate(${p.x} ${p.y})`} opacity={dim ? 0.35 : 1} data-node={node.name}>
                {node.id === selectedId ? <circle r={r + 4} fill="none" className="stroke-foreground" strokeWidth={1.5 / view.zoom} /> : null}
                <circle r={r} fill={nodeColor(node)} />
                {showLabel ? (
                  <text y={r + 13} textAnchor="middle" className="fill-foreground text-[11px]" style={{ fontSize: 11 / Math.max(0.8, view.zoom) }}>
                    {node.name.trim() || "Untitled"}
                  </text>
                ) : null}
              </g>
            );
          })}
        </g>
      </svg>

      {/* The notes, in the same space as the graph. */}
      <div className="pointer-events-none absolute left-0 top-0" style={{ transform, transformOrigin: "0 0" }}>
        {notes.map((note) => {
          const at = notePlace(note);
          const place = note.link ? placeOf?.(note) : null;
          const color = noteColor(note);
          return (
            <div
              key={note.id}
              role="button"
              tabIndex={0}
              aria-label={`Note: ${note.text.slice(0, 60) || "empty"}`}
              data-note={note.id}
              onPointerDown={(e) => onNotePointerDown(e, note)}
              onKeyDown={(e) => e.key === "Enter" && onSelectNote?.(note.id)}
              className={cn(
                "pointer-events-auto absolute cursor-grab space-y-1 rounded-md border bg-card px-2.5 py-2 text-[11px] leading-snug text-card-foreground shadow-sm",
                note.id === selectedNoteId ? "border-foreground" : "border-border",
              )}
              style={{ left: at.x, top: at.y, width: NOTE_WIDTH, borderLeft: `3px solid ${color}` }}
            >
              <p className="line-clamp-5 whitespace-pre-wrap">{note.text.trim() || <span className="italic text-muted-foreground">Empty note</span>}</p>
              {note.link ? (
                <button
                  type="button"
                  title={place ? `Open in Write: ${place.chapter.title || place.label}` : "The linked chapter is gone"}
                  disabled={!place}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => onOpenLink?.(note)}
                  className="flex w-full items-start gap-1 rounded bg-muted/60 px-1.5 py-1 text-left hover:bg-accent disabled:opacity-50"
                >
                  <Bookmark className="mt-px size-3 shrink-0" style={{ color }} />
                  <span className="min-w-0">
                    <span className="block font-medium">{place ? `${place.label} · about p. ${place.page}` : "Chapter deleted"}</span>
                    {note.link.quote ? <span className="block truncate text-muted-foreground">“{quoteSnippet(note.link.quote)}”</span> : null}
                  </span>
                </button>
              ) : null}
              {note.tags && note.tags.length > 0 ? (
                <p className="flex flex-wrap gap-1 text-[10px] text-muted-foreground">
                  {note.tags.map((t) => (
                    <span key={t}>#{t}</span>
                  ))}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      {hovered && hoveredPoint && !drag.current ? (
        <div
          className="pointer-events-none absolute z-10 rounded-md border border-border bg-card px-2 py-1 text-xs shadow-md"
          style={{
            left: size.width / 2 + view.x + hoveredPoint.x * view.zoom + 14,
            top: size.height / 2 + view.y + hoveredPoint.y * view.zoom - 12,
          }}
        >
          <p className="font-medium">{hovered.name.trim() || "Untitled"}</p>
          <p className="text-muted-foreground">
            {UNIVERSE_KIND_LABEL[hovered.kind]} · {degree.get(hovered.id) ?? 0} {(degree.get(hovered.id) ?? 0) === 1 ? "connection" : "connections"}
          </p>
          <p className="text-muted-foreground">Edited {new Date(hovered.updatedAt).toLocaleDateString()}</p>
        </div>
      ) : null}
    </div>
  );
}

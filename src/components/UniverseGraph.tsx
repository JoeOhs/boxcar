import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import type { Id, UniverseNode } from "@/db/schema";
import { nodeColor, UNIVERSE_KIND_LABEL } from "@/lib/universe";
import { degrees, graphEdges, placeNodes, stepLayout, type GraphPoint } from "@/lib/universeGraph";
import { cn } from "@/lib/utils";

// Where each book's nodes were last placed, so leaving the Universe and coming back keeps the layout.
const remembered = new Map<Id, Map<Id, GraphPoint>>();

type Drag =
  | { type: "pan"; startX: number; startY: number; panX: number; panY: number; moved: boolean }
  | { type: "node"; id: Id; moved: boolean }
  | { type: "link"; from: Id; x: number; y: number };

/**
 * The Universe as a graph: every node a coloured dot (its kind's colour, or its own), every
 * connection a line. Drag the background to move around, scroll to zoom, drag a node to move it,
 * and Shift-drag from one node to another to connect them. Clicking a node opens its card.
 */
export function UniverseGraph({
  manuscriptId,
  nodes,
  selectedId,
  focusId,
  onSelect,
  onConnect,
}: {
  manuscriptId: Id;
  /** The nodes to show (already filtered by kind and search). */
  nodes: UniverseNode[];
  selectedId: Id | null;
  /** A node to bring to the middle of the view, e.g. one picked from the search. */
  focusId?: Id | null;
  onSelect: (id: Id | null) => void;
  onConnect: (from: Id, to: Id) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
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
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  // Bring a node to the middle when asked (a search result, or a node opened from Write).
  useEffect(() => {
    const p = focusId ? points.get(focusId) : undefined;
    if (p) setView((v) => ({ ...v, x: -p.x * v.zoom, y: -p.y * v.zoom }));
  }, [focusId, points.size]);

  /** A pointer position in graph coordinates. */
  function toGraph(clientX: number, clientY: number) {
    const box = svgRef.current!.getBoundingClientRect();
    return {
      x: (clientX - box.left - box.width / 2 - view.x) / view.zoom,
      y: (clientY - box.top - box.height / 2 - view.y) / view.zoom,
    };
  }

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

  const radius = (id: Id) => 7 + Math.min(10, (degree.get(id) ?? 0) * 1.5);

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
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

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d) {
      setHoverId(nodeAt(e.clientX, e.clientY));
      return;
    }
    if (d.type === "pan") {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      setView((v) => ({ ...v, x: d.panX + dx, y: d.panY + dy }));
    } else if (d.type === "node") {
      const p = points.get(d.id);
      if (!p) return;
      const g = toGraph(e.clientX, e.clientY);
      if (Math.hypot(g.x - p.x, g.y - p.y) > 2) d.moved = true;
      p.x = g.x;
      p.y = g.y;
      heat.current = Math.max(heat.current, 0.3);
      run();
    } else {
      const g = toGraph(e.clientX, e.clientY);
      drag.current = { ...d, x: g.x, y: g.y };
      setHoverId(nodeAt(e.clientX, e.clientY));
    }
  }

  function onPointerUp(e: ReactPointerEvent<SVGSVGElement>) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.type === "node") {
      const p = points.get(d.id);
      if (p) p.held = false;
      if (!d.moved) onSelect(d.id);
    } else if (d.type === "pan") {
      if (!d.moved) onSelect(null);
    } else {
      const target = nodeAt(e.clientX, e.clientY);
      if (target && target !== d.from) onConnect(d.from, target);
      setFrame((f) => f + 1);
    }
  }

  function onWheel(e: ReactWheelEvent<SVGSVGElement>) {
    const box = svgRef.current!.getBoundingClientRect();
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
  const linking = drag.current?.type === "link" ? drag.current : null;
  const linkFrom = linking ? points.get(linking.from) : undefined;
  const hovered = hoverId ? nodes.find((n) => n.id === hoverId) : undefined;
  const hoveredPoint = hoverId ? points.get(hoverId) : undefined;

  return (
    <div className="relative size-full">
      <svg
        ref={svgRef}
        role="img"
        aria-label="The Universe as a graph of connected nodes"
        className={cn("size-full touch-none select-none", hoverId ? "cursor-pointer" : "cursor-grab")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => !drag.current && setHoverId(null)}
        onWheel={onWheel}
      >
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
          {linkFrom && linking ? (
            <line x1={linkFrom.x} y1={linkFrom.y} x2={linking.x} y2={linking.y} className="stroke-primary" strokeDasharray="4 4" strokeWidth={1.5 / view.zoom} />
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

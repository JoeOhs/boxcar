import type { Id, UniverseNode } from "@/db/schema";

/**
 * The layout of the Universe graph: a small force simulation, the kind graph views such as
 * Obsidian's use. Every node pushes the others away, every connection pulls its two nodes
 * together like a spring, and a faint pull to the middle keeps the web in view. Run a step at a
 * time until it settles; a node the author is dragging is held where the pointer puts it.
 */

export interface GraphPoint {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Held in place (while being dragged). */
  held?: boolean;
}

/** The connections of a set of nodes, each pair once, whichever node holds the link. */
export function graphEdges(nodes: Pick<UniverseNode, "id" | "links">[]): [Id, Id][] {
  const ids = new Set(nodes.map((n) => n.id));
  const seen = new Set<string>();
  const edges: [Id, Id][] = [];
  for (const node of nodes) {
    for (const other of node.links) {
      if (!ids.has(other) || other === node.id) continue;
      const key = node.id < other ? `${node.id}|${other}` : `${other}|${node.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push([node.id, other]);
    }
  }
  return edges;
}

/** How many connections each node has; bigger nodes in the graph are the better-connected ones. */
export function degrees(edges: [Id, Id][]): Map<Id, number> {
  const count = new Map<Id, number>();
  for (const [a, b] of edges) {
    count.set(a, (count.get(a) ?? 0) + 1);
    count.set(b, (count.get(b) ?? 0) + 1);
  }
  return count;
}

/** A stable number from 0 to 1 for an id, so a new node's first place is the same every time. */
function unit(id: string, salt: number): number {
  let hash = salt;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return (hash % 10000) / 10000;
}

/**
 * Gives every node a place, keeping the places already known. A new node starts beside a node it
 * connects to, if that node has a place, otherwise on a ring around the middle.
 */
export function placeNodes(points: Map<Id, GraphPoint>, nodes: Pick<UniverseNode, "id" | "links">[], edges: [Id, Id][]): void {
  const neighbours = new Map<Id, Id[]>();
  for (const [a, b] of edges) {
    neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
    neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
  }
  for (const id of [...points.keys()]) if (!nodes.some((n) => n.id === id)) points.delete(id);
  for (const node of nodes) {
    if (points.has(node.id)) continue;
    const near = (neighbours.get(node.id) ?? []).map((id) => points.get(id)).find(Boolean);
    const angle = unit(node.id, 7) * Math.PI * 2;
    const reach = near ? 60 : 120 + unit(node.id, 13) * 180;
    const cx = near?.x ?? 0;
    const cy = near?.y ?? 0;
    points.set(node.id, { x: cx + Math.cos(angle) * reach, y: cy + Math.sin(angle) * reach, vx: 0, vy: 0 });
  }
}

const REPULSION = 9000;
const SPRING_LENGTH = 120;
const SPRING = 0.04;
const GRAVITY = 0.012;
const DAMPING = 0.82;

/**
 * Moves every node one step. `heat` (0 to 1) scales the movement and cools as the layout
 * settles. Returns how much the nodes moved, so the caller knows when to stop.
 */
export function stepLayout(points: Map<Id, GraphPoint>, edges: [Id, Id][], heat: number): number {
  const list = [...points.entries()];
  const force = new Map<Id, { x: number; y: number }>(list.map(([id]) => [id, { x: 0, y: 0 }]));
  for (let i = 0; i < list.length; i++) {
    const [ia, a] = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const [ib, b] = list[j];
      let dx = a.x - b.x;
      let dy = a.y - b.y;
      let d2 = dx * dx + dy * dy;
      if (d2 < 1) {
        // Two nodes on the same spot are nudged apart in a fixed direction.
        dx = unit(ia + ib, 3) - 0.5;
        dy = unit(ib + ia, 5) - 0.5;
        d2 = 1;
      }
      const d = Math.sqrt(d2);
      const push = REPULSION / d2;
      force.get(ia)!.x += (dx / d) * push;
      force.get(ia)!.y += (dy / d) * push;
      force.get(ib)!.x -= (dx / d) * push;
      force.get(ib)!.y -= (dy / d) * push;
    }
  }
  for (const [ia, ib] of edges) {
    const a = points.get(ia);
    const b = points.get(ib);
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    const pull = (d - SPRING_LENGTH) * SPRING;
    force.get(ia)!.x += (dx / d) * pull;
    force.get(ia)!.y += (dy / d) * pull;
    force.get(ib)!.x -= (dx / d) * pull;
    force.get(ib)!.y -= (dy / d) * pull;
  }
  let moved = 0;
  for (const [id, p] of list) {
    if (p.held) {
      p.vx = 0;
      p.vy = 0;
      continue;
    }
    const f = force.get(id)!;
    f.x -= p.x * GRAVITY;
    f.y -= p.y * GRAVITY;
    p.vx = (p.vx + f.x * heat) * DAMPING;
    p.vy = (p.vy + f.y * heat) * DAMPING;
    // A cap on speed keeps a crowded start from flinging nodes away.
    const speed = Math.hypot(p.vx, p.vy);
    if (speed > 40) {
      p.vx = (p.vx / speed) * 40;
      p.vy = (p.vy / speed) * 40;
    }
    p.x += p.vx;
    p.y += p.vy;
    moved += Math.abs(p.vx) + Math.abs(p.vy);
  }
  return list.length > 0 ? moved / list.length : 0;
}

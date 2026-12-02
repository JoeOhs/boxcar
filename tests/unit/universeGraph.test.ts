import { describe, expect, it } from "vitest";
import { db, type UniverseNode } from "@/db/schema";
import {
  addAlias,
  createUniverseNode,
  findMentions,
  KIND_COLOR,
  mentionNames,
  nodeColor,
  nodeForWord,
  patchUniverseNode,
  removeAlias,
  universeToText,
} from "@/lib/universe";
import { degrees, graphEdges, placeNodes, stepLayout, type GraphPoint } from "@/lib/universeGraph";
import { seedBook } from "./helpers";

let made = 0;
function node(name: string, extra: Partial<UniverseNode> = {}): UniverseNode {
  made++;
  return { id: `n${made}`, manuscriptId: "m", kind: "character", name, summary: "", tags: [], fields: [], links: [], createdAt: made, updatedAt: made, ...extra };
}

describe("words in the manuscript that mean a node", () => {
  it("finds a node's name and aliases as whole words; a capitalised name must match its capitals", () => {
    const clara = node("Clara", { aliases: ["Clarinha"] });
    const will = node("Will");
    const sword = node("the old sword", { kind: "item" });
    const text = "Clara said Clarinha's friend Will will bring The Old Sword. Claravel is a town.";
    const found = findMentions(text, [clara, will, sword]).map((m) => [m.node.name, text.slice(m.start, m.end)]);
    expect(found).toEqual([
      ["Clara", "Clara"],
      ["Clara", "Clarinha"],
      ["Will", "Will"],
      ["the old sword", "The Old Sword"],
    ]);
  });

  it("where two names overlap, the longer one wins", () => {
    const city = node("São Salvador", { kind: "location" });
    const saint = node("Salvador");
    const text = "They sailed into São Salvador at dawn; Salvador himself was waiting.";
    expect(findMentions(text, [saint, city]).map((m) => text.slice(m.start, m.end))).toEqual(["São Salvador", "Salvador"]);
    expect(findMentions(text, [saint, city])[0].node).toBe(city);
  });

  it("linking a word adds it to the node's names once; unlinking removes only that alias", async () => {
    const { m } = await seedBook();
    const created = await createUniverseNode(m.id, "character", "  José Caetano ");
    expect(created.name).toBe("José Caetano");
    await addAlias(created, "Zé");
    let saved = (await db.universeNodes.get(created.id))!;
    await addAlias(saved, "zé");
    saved = (await db.universeNodes.get(created.id))!;
    expect(mentionNames(saved)).toEqual(["José Caetano", "Zé"]);
    expect(nodeForWord("ZÉ", [saved])?.id).toBe(created.id);
    expect(universeToText([saved])).toContain("[Character] José Caetano (also called: Zé)");
    await removeAlias(saved, "Zé");
    expect((await db.universeNodes.get(created.id))!.aliases).toEqual([]);
  });

  it("a node takes its kind's colour until the author picks its own", async () => {
    const { m } = await seedBook();
    const place = await createUniverseNode(m.id, "location", "Bahia");
    expect(nodeColor(place)).toBe(KIND_COLOR.location);
    await patchUniverseNode(place.id, { color: "#ec4899" });
    expect(nodeColor((await db.universeNodes.get(place.id))!)).toBe("#ec4899");
    expect(KIND_COLOR.character).toBe("#14b8a6");
  });
});

describe("the Universe graph's layout", () => {
  it("draws each connection once, whichever node holds the link, and counts connections per node", () => {
    const a = node("A", { id: "a", links: ["b", "c"] });
    const b = node("B", { id: "b", links: ["a"] });
    const c = node("C", { id: "c", links: ["gone"] });
    const edges = graphEdges([a, b, c]);
    expect(edges).toEqual([["a", "b"], ["a", "c"]]);
    expect(degrees(edges).get("a")).toBe(2);
  });

  it("settles with connected nodes close and unconnected ones apart; a held node stays put", () => {
    const nodes = [
      node("A", { id: "a", links: ["b"] }),
      node("B", { id: "b", links: [] }),
      node("C", { id: "c", links: ["d"] }),
      node("D", { id: "d", links: [] }),
      node("E", { id: "e", links: [] }),
    ];
    const edges = graphEdges(nodes);
    const points = new Map<string, GraphPoint>();
    placeNodes(points, nodes, edges);
    expect(points.size).toBe(5);
    points.get("e")!.held = true;
    const e = { ...points.get("e")! };
    let heat = 1;
    let moved = Infinity;
    for (let i = 0; i < 600 && moved > 0.05; i++) {
      moved = stepLayout(points, edges, heat);
      heat = Math.max(0.05, heat * 0.985);
    }
    expect(moved).toBeLessThanOrEqual(0.05);
    const gap = (x: string, y: string) => Math.hypot(points.get(x)!.x - points.get(y)!.x, points.get(x)!.y - points.get(y)!.y);
    expect(gap("a", "b")).toBeLessThan(gap("a", "c"));
    expect(gap("c", "d")).toBeLessThan(gap("b", "d"));
    expect([points.get("e")!.x, points.get("e")!.y]).toEqual([e.x, e.y]);

    // A removed node leaves the layout; a new one starts beside a node it connects to.
    const grown = [...nodes.filter((n) => n.id !== "e"), node("F", { id: "f", links: ["a"] })];
    placeNodes(points, grown, graphEdges(grown));
    expect(points.has("e")).toBe(false);
    expect(gap("f", "a")).toBeLessThan(80);
  });
});

import test from "node:test";
import assert from "node:assert/strict";
import { svgScene, DEFAULT_MAP_VIEW, clampZoom } from "./svg-scene";
import { selectionBranch } from "./selection-branch";
import { mockSource } from "./mock-data";
import { buildPublicGraph } from "./build-public-graph";

const graph = buildPublicGraph(mockSource);

test("compatible renderer keeps the full public graph and only real focus/context connections", () => {
  const overview = svgScene(graph, "all", undefined, 1200, 900, DEFAULT_MAP_VIEW);
  assert.equal(overview.nodes.length, graph.nodes.length);
  assert.equal(overview.edges.length, graph.edges.length);
  const selected = "t-system";
  const branch = selectionBranch(graph, selected);
  const scene = svgScene(graph, "all", selected, 1200, 900, DEFAULT_MAP_VIEW);
  assert.deepEqual(new Set(scene.edges.map(e => e.id)), new Set([...branch.edgeIds, ...branch.contextEdgeIds]));
  assert.deepEqual(new Set(scene.nodes.filter(n => n.near).map(n => n.id)), branch.nodeIds);
  const center = scene.nodes.find(n => n.id === selected)!;
  assert.equal(center.x, 600); assert.equal(center.y, 450);
  assert.ok(scene.nodes.some(n => !n.near));
});

test("compatible filters never expose excluded nodes or dangling edges and refresh drops removed links", () => {
  const filtered = svgScene(graph, "topics", undefined, 390, 500, DEFAULT_MAP_VIEW);
  assert.ok(filtered.nodes.every(n => n.nodeClass === "topic"));
  const ids = new Set(filtered.nodes.map(n => n.id));
  assert.ok(filtered.edges.every(e => ids.has(e.source.id) && ids.has(e.target.id)));
  const selected = "t-system";
  const initial = svgScene(graph, "all", selected, 390, 500, DEFAULT_MAP_VIEW);
  const removed = initial.edges[0].id;
  const refreshed = svgScene({ ...graph, edges: graph.edges.filter(e => e.id !== removed) }, "all", selected, 390, 500, DEFAULT_MAP_VIEW);
  assert.ok(!refreshed.edges.some(e => e.id === removed));
});

test("compatible camera stays finite for empty, small and resized viewports and moves connected endpoints together", () => {
  assert.deepEqual(svgScene({ nodes: [], edges: [], generatedAt: "" }, "all", undefined, 1, 1, DEFAULT_MAP_VIEW).nodes, []);
  for (const [width, height] of [[1, 1], [360, 212], [1440, 1000]]) {
    const scene = svgScene(graph, "all", "t-system", width, height, { zoom: clampZoom(100), x: 40, y: -20 }, { "t-system": { x: 50, y: 25 } });
    assert.ok(scene.nodes.every(n => [n.x, n.y, n.size].every(Number.isFinite) && n.size > 0));
    const moved = scene.nodes.find(n => n.id === "t-system")!;
    assert.ok(scene.edges.filter(e => e.source.id === moved.id).every(e => e.source.x === moved.x && e.source.y === moved.y));
    assert.ok(scene.edges.filter(e => e.target.id === moved.id).every(e => e.target.x === moved.x && e.target.y === moved.y));
  }
  assert.equal(clampZoom(.001), .25); assert.equal(clampZoom(100), 8);
});

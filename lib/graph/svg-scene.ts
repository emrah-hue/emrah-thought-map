import { focusLayout } from "./focus-layout";
import { selectionBranch } from "./selection-branch";
import { NODE_COLOR, paperBlend } from "./visual-rules";
import type { GraphFilter, PublicGraph } from "./types";

export type MapView = { zoom: number; x: number; y: number };
export const DEFAULT_MAP_VIEW: MapView = { zoom: 1, x: 0, y: 0 };
export const clampZoom = (zoom: number) => Math.max(.25, Math.min(8, zoom));

// SVG uses the same canonical layouts, one-step selection and muted context
// rules as Sigma. It needs no canvas or GPU, including for hit testing.
export function svgScene(data: PublicGraph, filter: GraphFilter, selected: string | undefined,
  width: number, height: number, view: MapView,
  overrides: Record<string, { x: number; y: number }> = {}) {
  const layout = focusLayout(data, filter, selected);
  const branch = selectionBranch(data, selected, filter);
  const focused = branch.nodeIds.size > 0;
  const pixelsPerUnit = Math.max(1, Math.min(width, height) - 100) / (2 * layout.radius);
  const scale = pixelsPerUnit * view.zoom;
  const sizeScale = Math.min(1, layout.sizeRatio * pixelsPerUnit * .8);
  const contextScale = Math.min(sizeScale, (layout.contextSizeRatio ?? Infinity) * pixelsPerUnit * .8);
  const nodes = data.nodes.filter(node => layout.positions.has(node.id)).map(node => {
    const position = overrides[node.id] ?? layout.positions.get(node.id)!;
    const active = focused && node.id === selected;
    const near = !focused || branch.nodeIds.has(node.id);
    return { ...node,
      x: width / 2 + view.x + position.x * scale,
      y: height / 2 + view.y - position.y * scale,
      color: near ? NODE_COLOR[node.nodeClass] : paperBlend(NODE_COLOR[node.nodeClass], .12),
      size: node.size * (near ? sizeScale * (active ? 1.2 : focused ? 1.06 : 1) : contextScale * .65) * Math.sqrt(view.zoom),
      near, active, focused, above: active || position.y > 0,
    };
  }).sort((a, b) => Number(a.near) - Number(b.near) || Number(a.active) - Number(b.active));
  const byId = new Map(nodes.map(node => [node.id, node]));
  const edges = data.edges.flatMap(edge => {
    const source = byId.get(edge.source), target = byId.get(edge.target);
    if (!source || !target) return [];
    const primary = branch.edgeIds.has(edge.id);
    if (focused && !primary && !branch.contextEdgeIds.has(edge.id)) return [];
    const semantic = edge.relation.endsWith("-relationship");
    const peerClass = edge.relation === "topic-relationship" ? "topic" : edge.relation === "project-relationship" ? "project" : "methodology";
    const hierarchy = edge.relation === "interest-area-topic";
    const size = semantic ? 1.05 : hierarchy ? .8 : .55;
    const color = !focused ? paperBlend(semantic ? NODE_COLOR[peerClass] : "#647265", semantic ? .4 : hierarchy ? .32 : .22)
      : primary ? paperBlend(NODE_COLOR[byId.get(selected!)!.nodeClass], .55)
      : paperBlend("#647265", Math.max(.12, .24 / Math.sqrt(Math.max(1, branch.contextEdgeIds.size / 48))));
    return [{ id: edge.id, source, target, color, primary, size: focused ? primary ? size + .6 : .85 : size }];
  }).sort((a, b) => Number(a.primary) - Number(b.primary));
  return { nodes, edges, scale };
}

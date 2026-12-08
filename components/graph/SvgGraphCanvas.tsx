"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { GraphCanvasProps } from "./GraphCanvas";
import { clampZoom, DEFAULT_MAP_VIEW, svgScene } from "@/lib/graph/svg-scene";
import { PAPER_COLOR } from "@/lib/graph/visual-rules";

type Point = { x: number; y: number };
type Bounds = { left: number; right: number; top: number; bottom: number };
const overlaps = (a: Bounds, b: Bounds) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function labelLines(text: string, width: number, maxLines: number) {
  const lines: string[] = [];
  for (const word of text.split(/\s+/)) {
    const last = lines.length - 1;
    if (last < 0 || (lines[last].length + word.length + 1) * 6.5 > width) lines.push(word);
    else lines[last] += ` ${word}`;
  }
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] += "…"; }
  return lines;
}

export function SvgGraphCanvas({ data, filter, selected, onSelect, handleRef }: GraphCanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [dimensions, setDimensions] = useState({ width: 960, height: 600 });
  const [reserved, setReserved] = useState<Bounds[]>([]);
  const [view, setView] = useState(DEFAULT_MAP_VIEW);
  const [overrides, setOverrides] = useState<Record<string, Point>>({});
  const [hovered, setHovered] = useState<string>();
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef({ start: { x: 0, y: 0 }, center: { x: 0, y: 0 }, distance: 0, moved: false, node: "" });
  const scene = useMemo(() => svgScene(data, filter, selected, dimensions.width, dimensions.height, view, overrides),
    [data, filter, selected, dimensions, view, overrides]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const measure = () => {
      const box = element.getBoundingClientRect();
      setDimensions({ width: Math.max(1, box.width), height: Math.max(1, box.height) });
      const controls = element.parentElement?.querySelectorAll<HTMLElement>(".masthead, .legend, .toolbar, .zoom-controls");
      setReserved(Array.from(controls ?? []).flatMap(control => {
        const b = control.getBoundingClientRect();
        return b.width && b.height ? [{ left: b.left - box.left - 4, right: b.right - box.left + 4, top: b.top - box.top - 4, bottom: b.bottom - box.top + 4 }] : [];
      }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const zoomAt = useCallback((factor: number, point: Point) => setView(current => {
    const zoom = clampZoom(current.zoom * factor), ratio = zoom / current.zoom;
    return { zoom,
      x: point.x - dimensions.width / 2 - (point.x - dimensions.width / 2 - current.x) * ratio,
      y: point.y - dimensions.height / 2 - (point.y - dimensions.height / 2 - current.y) * ratio };
  }), [dimensions]);

  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = element.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * .002), { x: event.clientX - box.left, y: event.clientY - box.top });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    handleRef.current = {
      refresh: () => setView(current => ({ ...current })),
      zoomIn: () => zoomAt(1.5, { x: dimensions.width / 2, y: dimensions.height / 2 }),
      zoomOut: () => zoomAt(1 / 1.5, { x: dimensions.width / 2, y: dimensions.height / 2 }),
      resetView: () => selected ? onSelect(undefined) : setView(DEFAULT_MAP_VIEW),
      layout: () => { /* Layout follows current React props. */ },
    };
    return () => { element.removeEventListener("wheel", wheel); handleRef.current = null; };
  }, [dimensions, handleRef, onSelect, selected, zoomAt]);

  const pointFor = (event: ReactPointerEvent<SVGSVGElement>): Point => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const pointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const point = pointFor(event);
    pointers.current.set(event.pointerId, point);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (pointers.current.size === 1) {
      const node = (event.target as Element).closest("[data-node-id]")?.getAttribute("data-node-id") ?? "";
      gesture.current = { start: point, center: point, distance: 0, moved: false, node };
    } else {
      const [a, b] = Array.from(pointers.current.values());
      gesture.current.moved = true;
      gesture.current.center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      gesture.current.distance = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const pointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const point = pointFor(event), previous = gesture.current;
    pointers.current.set(event.pointerId, point);
    const [a, b] = Array.from(pointers.current.values());
    if (b) {
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const factor = previous.distance > 0 ? distance / previous.distance : 1;
      const anchor = previous.center;
      setView(current => {
        const zoom = clampZoom(current.zoom * factor), ratio = zoom / current.zoom;
        return { zoom, x: center.x - dimensions.width / 2 - (anchor.x - dimensions.width / 2 - current.x) * ratio,
          y: center.y - dimensions.height / 2 - (anchor.y - dimensions.height / 2 - current.y) * ratio };
      });
      previous.distance = distance; previous.center = center; previous.moved = true;
      return;
    }
    if (Math.hypot(point.x - previous.start.x, point.y - previous.start.y) > 4) previous.moved = true;
    if (!previous.moved) return;
    if (previous.node && event.pointerType === "mouse") {
      const position = { x: (point.x - dimensions.width / 2 - view.x) / scene.scale,
        y: -(point.y - dimensions.height / 2 - view.y) / scene.scale };
      setOverrides(current => ({ ...current, [previous.node]: position }));
    } else {
      const dx = point.x - previous.center.x, dy = point.y - previous.center.y;
      setView(current => ({ ...current, x: current.x + dx, y: current.y + dy }));
    }
    previous.center = point;
  };
  const pointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    if (!gesture.current.moved) onSelect(gesture.current.node || undefined);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const remaining = pointers.current.values().next().value;
    if (remaining) { gesture.current.center = remaining; gesture.current.moved = true; }
  };

  const labels = new Map<string, { lines: string[]; y: number; centered: boolean }>();
  const occupied = [...reserved];
  [...scene.nodes].sort((a, b) => Number(b.id === hovered) - Number(a.id === hovered) || Number(b.active) - Number(a.active) || b.size - a.size).forEach(node => {
    const priority = node.active || node.id === hovered;
    if ((!node.near || node.size < 8) && !priority) return;
    const centered = node.focused;
    const lines = labelLines(node.label, priority ? 190 : centered ? 120 : 180, priority ? 4 : centered ? 2 : 1);
    const y = centered ? node.above ? node.y - node.size - 9 - (lines.length - 1) * 15 : node.y + node.size + 15 : node.y + 4;
    const x = centered ? node.x : node.x + node.size + 7;
    const width = Math.max(...lines.map(line => line.length * 6.5));
    const bounds = { left: x - (centered ? width / 2 : 0) - 4, right: x + (centered ? width / 2 : width) + 4, top: y - 16, bottom: y + (lines.length - 1) * 15 + 4 };
    if (!priority && occupied.some(box => overlaps(bounds, box))) return;
    occupied.push(bounds); labels.set(node.id, { lines, y, centered });
  });

  return <div ref={host} className="graph-canvas graph-compatible" data-renderer="svg">
    <svg ref={svg} width="100%" height="100%" viewBox={`0 0 ${dimensions.width} ${dimensions.height}`}
      role="group" aria-label="İlgi alanları, konular, metodolojiler ve projeler arasındaki etkileşimli düşünce haritası"
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
      onPointerCancel={() => { pointers.current.clear(); gesture.current.moved = true; }}>
      <g pointerEvents="none" aria-hidden="true">{scene.edges.map(edge => <line key={edge.id} data-edge-id={edge.id}
        x1={edge.source.x} y1={edge.source.y} x2={edge.target.x} y2={edge.target.y} stroke={edge.color} strokeWidth={edge.size} />)}</g>
      {scene.nodes.map(node => {
        const label = labels.get(node.id);
        return <g key={node.id} data-node-id={node.id} role="button" tabIndex={0} aria-label={node.label}
          onClick={event => { if (event.detail === 0) onSelect(node.id); }}
          onMouseEnter={() => setHovered(node.id)} onMouseLeave={() => setHovered(undefined)}
          onFocus={() => setHovered(node.id)} onBlur={() => setHovered(undefined)}
          onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(node.id); } }}>
          <title>{node.label}</title>
          <circle className="map-hit-target" cx={node.x} cy={node.y} r={Math.max(14, node.size + 3)} fill="transparent" />
          <circle className="map-node" cx={node.x} cy={node.y} r={node.size} fill={node.color} />
          {label && <text x={label.centered ? node.x : node.x + node.size + 7} y={label.y} textAnchor={label.centered ? "middle" : "start"}
            fill="#30352f" stroke={PAPER_COLOR} strokeWidth={4} paintOrder="stroke" strokeLinejoin="round" fontSize={12} fontWeight={node.active ? 600 : 500}>
            {label.lines.map((line, index) => <tspan key={index} x={label.centered ? node.x : node.x + node.size + 7} dy={index ? 15 : 0}>{line}</tspan>)}
          </text>}
        </g>;
      })}
    </svg>
  </div>;
}

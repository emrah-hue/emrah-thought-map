"use client";
import { useCallback, useEffect, useState } from "react";
import type { ComponentType, MutableRefObject } from "react";
import type { GraphFilter, PublicGraph } from "@/lib/graph/types";
import { SvgGraphCanvas } from "./SvgGraphCanvas";

export type GraphCanvasHandle = {
  refresh: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  layout: (filter: GraphFilter, selected?: string) => void;
};
export type GraphCanvasProps = {
  data: PublicGraph;
  selected?: string;
  filter: GraphFilter;
  onSelect: (id?: string) => void;
  handleRef: MutableRefObject<GraphCanvasHandle | null>;
};
type WebGLProps = GraphCanvasProps & { onUnavailable: () => void };

export function GraphCanvas(props: GraphCanvasProps) {
  const [compatible, setCompatible] = useState(false);
  const [Renderer, setRenderer] = useState<ComponentType<WebGLProps>>();
  const useCompatibleRenderer = useCallback(() => setCompatible(true), []);
  useEffect(() => {
    let mounted = true;
    // Some browsers lack WebGL globals altogether. Isolate Sigma's module too,
    // since it references those globals before the renderer is constructed.
    import("./WebGLGraphCanvas").then(module => {
      if (mounted) setRenderer(() => module.WebGLGraphCanvas);
    }).catch(error => {
      console.warn("Graph graphics module unavailable; using the compatible renderer.", error);
      if (mounted) setCompatible(true);
    });
    return () => { mounted = false; };
  }, []);
  if (compatible) return <SvgGraphCanvas key={`${props.data.generatedAt}:${props.filter}:${props.selected ?? ""}`} {...props} />;
  return Renderer ? <Renderer {...props} onUnavailable={useCompatibleRenderer} /> : <div className="graph-canvas" aria-label="Harita yükleniyor" />;
}

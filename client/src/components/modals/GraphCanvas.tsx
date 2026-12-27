import { LocalPreview } from '../LocalPreview';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Boxes, Layers, Package, ExternalLink, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { DependencyGraphResponse } from '#shared';
import { api } from '../../api';
import { createPreviewQueue } from '../../services/graphPreviews';
import { GRAPH_OVERSCAN, moveCamera, settledCamera } from '../../utils/graphCamera';
import {
  GRAPH_ICON_SCALE,
  GRAPH_LABEL_LENGTH,
  GRAPH_LABEL_SCALE,
  GRAPH_LABEL_SIZE,
  graphViewport,
  RADIAL_DOT_R,
  fitView,
  ringColor,
  routeRadialEdges,
  routeSvgPath,
  zoomAtPoint,
  type GraphNodePosition,
  type RoutedRadial,
} from '../../utils/dependencyGraphView';

import { tierLabel, type WheelLayout } from '../../utils/dependencyWheel';

interface GraphCanvasProps {
  graph: DependencyGraphResponse;
  visibleIds: Set<string>;
  layout: WheelLayout;
  hidden: Set<number>;
  onRevealTier: (tier: number) => void;
  matches: Set<string> | null;
  sortCycle?: string[];
  onExplain?: (id: string) => void;
  onAnalyze?: (id: string) => void;
  onInspect: (id: string) => void;
  onClose: () => void;
}

const EDGE_COLORS: Record<string, string> = {
  aboutXml: 'var(--text-secondary)',
  rimSortDb: '#8b5cf6',
  incompatibility: 'var(--danger)',
};

const DRAG_THRESHOLD = 4;

function truncate(text: string, max = 24): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

type Offsets = Map<string, { dx: number; dy: number }>;

interface RelationItem {
  id: string;
  label: string;
  missing: boolean;
}

const RelationList: React.FC<{
  title: string;
  items: RelationItem[];
  tone?: 'default' | 'danger';
  onSelect: (id: string) => void;
}> = ({ title, items, tone = 'default', onSelect }) => (
  <div className="px-2.5 pb-1.5">
    <p
      className="pb-0.5 text-[10px] font-semibold uppercase tracking-wide"
      style={{ color: tone === 'danger' ? 'var(--danger)' : 'var(--text-muted)' }}
    >
      {title}
    </p>
    <ul className="flex flex-col gap-0.5">
      {items.map((it) => (
        <li key={`${title}:${it.id}`}>
          <button
            type="button"
            disabled={it.missing}
            onClick={() => onSelect(it.id)}
            className="graph-popup-item w-full truncate rounded px-1.5 py-0.5 text-left text-[11px]"
            style={{
              color: it.missing ? 'var(--danger)' : tone === 'danger' ? 'var(--danger)' : 'var(--text-secondary)',
              cursor: it.missing ? 'default' : 'pointer',
            }}
            title={it.missing ? `${it.label} (not installed)` : it.label}
          >
            {truncate(it.label, 30)}
            {it.missing ? ' · missing' : ''}
          </button>
        </li>
      ))}
    </ul>
  </div>
);

// Only the two endpoints change while dragging. Memoizing by their numeric
// coordinates avoids rebuilding unrelated SVG path strings on each frame.
const EdgePath = React.memo(function EdgePath({
  x1, y1, x2, y2, route, nodeR, partial, ...style
}: {
  x1: number; y1: number; x2: number; y2: number;
  route: readonly GraphNodePosition[]; nodeR: number;
  partial: boolean;
  stroke: string; strokeWidth: number; opacity: number; markerEnd?: string;
}) {
  const d = useMemo(() => {
    const a = { x: x1, y: y1 };
    const b = { x: x2, y: y2 };
    const pts = [...route];
    pts[0] = a;
    pts[pts.length - 1] = b;
    const trim = (p0: GraphNodePosition, p1: GraphNodePosition, dist: number) => {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const d = Math.hypot(dx, dy);
      if (d < dist + 2) return p0;
      return { x: p0.x + (dx / d) * dist, y: p0.y + (dy / d) * dist };
    };
    if (pts.length >= 2) {
      pts[0] = trim(a, pts[1], nodeR + 2);
      if (!partial) pts[pts.length - 1] = trim(b, pts[pts.length - 2], nodeR + 4);
    }
    return routeSvgPath(pts);
  }, [x1, y1, x2, y2, route, nodeR, partial]);
  return <path d={d} fill="none" strokeLinejoin="round" {...style} />;
});

// Once details are visible their appearance is constant across zoom levels.
// Reuse those SVG elements while the camera moves over the same mods.
const ModNode = React.memo(function ModNode({
  node, x, y, radius, strokeWidth, color, highlighted, opacity, warning, parent,
  showIcon, showLabel, onDown, onSelect, setHovered, previewQueue,
}: {
  node: DependencyGraphResponse['nodes'][number];
  x: number; y: number; radius: number; strokeWidth: number;
  color: string; highlighted: boolean; opacity: number; warning?: string;
  parent: boolean; showIcon: boolean; showLabel: boolean;
  previewQueue: ReturnType<typeof createPreviewQueue> | null;
  onDown: (id: string, e: React.PointerEvent) => void;
  onSelect: (id: string) => void;
  setHovered: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  const Icon = warning ? AlertTriangle : parent ? Boxes : Package;
  const [preview, setPreview] = useState('');
  useEffect(() => {
    setPreview('');
    if (!previewQueue || !node.hasPreview || !node.modKey) return;
    return previewQueue.request(node.modKey, setPreview);
  }, [node, previewQueue]);
  return (
    <g transform={`translate(${x}, ${y})`} opacity={opacity} style={{ cursor: 'pointer' }}
      onPointerDown={e => onDown(node.id, e)} onClick={() => onSelect(node.id)}
      onPointerEnter={() => setHovered(node.id)}
      onPointerLeave={() => setHovered(h => h === node.id ? null : h)}>
      <title>{node.name} · {node.active ? 'Active' : 'Inactive'}{warning ? ' · ' + warning : ''}</title>
      <circle r={radius + 4} fill="transparent" />
      {highlighted && <circle r={radius + 4} stroke={color} fill="none" strokeWidth={2} />}
      <circle r={radius} fill="var(--bg-canvas)" stroke={color} strokeWidth={strokeWidth} />
      <circle r={radius - 1} fill={color} opacity={highlighted ? 0.32 : 0.1} />
      {preview ? (
        <image href={preview} x={1 - radius} y={1 - radius}
          width={2 * (radius - 1)} height={2 * (radius - 1)}
          clipPath="url(#graph-preview-clip)" pointerEvents="none" />
      ) : showIcon && (
        <g transform="translate(-8 -8)" color={color} pointerEvents="none">
          <Icon size={16} />
        </g>
      )}
      {showLabel && (
        <text y={radius + 12} textAnchor="middle" fontSize={GRAPH_LABEL_SIZE} fontWeight={500}
          fill="var(--text-primary)" stroke="var(--bg-canvas)" strokeWidth={3}
          style={{ paintOrder: 'stroke', pointerEvents: 'none' }}>
          {truncate(node.name, GRAPH_LABEL_LENGTH)}
        </text>
      )}
    </g>
  );
});

export const GraphCanvas: React.FC<GraphCanvasProps> = ({
  graph,
  visibleIds,
  layout,
  hidden,
  onRevealTier,
  matches,
  sortCycle,
  onExplain,
  onAnalyze,
  onInspect,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const frameRef = useRef<number | null>(null);
  const [camera, setCamera] = useState(() => settledCamera({ scale: 1, tx: 0, ty: 0 }));
  const { view, layer: surface, moving } = camera;
  const padding = moving ? GRAPH_OVERSCAN : 0;
  // Explicit pixel size for the SVG: percentage heights do not resolve
  // reliably inside the flexbox-sized modal body.
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [offsets, setOffsets] = useState<Offsets>(new Map());
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const panRef = useRef<{ startX: number; startY: number; tx: number; ty: number; dx: number; dy: number } | null>(null);
  const nodeMovedRef = useRef(false);
  const nodeDragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    baseDx: number;
    baseDy: number;
    dx: number;
    dy: number;
    moved: boolean;
  } | null>(null);

  /** Dot radius: the radial wheel uses small beads on ring bands. */
  const nodeR = RADIAL_DOT_R;
  const previewQueue = useMemo(() => createPreviewQueue(), [graph]);

  const center = useCallback((id: string): { x: number; y: number } | null => {
    const pos = layout.positions.get(id);
    if (!pos) return null;
    const off = offsets.get(id);
    return off ? { x: pos.x + off.dx, y: pos.y + off.dy } : pos;
  }, [layout, offsets]);

  const showLabels = surface.scale >= GRAPH_LABEL_SCALE;
  const cameraNodes = useMemo(() => {
    const nodes: { node: DependencyGraphResponse['nodes'][number]; x: number; y: number }[] = [];
    if (!size.width || !size.height) return nodes;
    const bounds = graphViewport(surface, size, nodeR, padding);
    for (const node of graph.nodes) {
      const pos = center(node.id);
      if (!pos) continue;
      const { x, y } = pos;
      // A captured node must stay mounted until the drag ends, even outside the canvas.
      if (node.id !== draggedId &&
          (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom)) continue;
      nodes.push({ node, x, y });
    }
    return nodes;
  }, [graph, center, surface, size, nodeR, padding, draggedId]);

  useEffect(() => {
    if (selectedId && layout.layers.has(selectedId) && !visibleIds.has(selectedId)) setSelectedId(null);
    if (hoveredId && !cameraNodes.some(({ node }) => node.id === hoveredId)) setHoveredId(null);
  }, [visibleIds, selectedId, hoveredId, layout, cameraNodes]);

  const selectRelation = (id: string) => {
    const tier = layout.layers.get(id);
    if (tier !== undefined && hidden.has(tier)) onRevealTier(tier);
    setSelectedId(id);
  };

  const shownBands = layout.bands.filter(band => !hidden.has(band.layer));
  const scopedEdges = useMemo(
    () => graph.edges.filter(e => layout.positions.has(e.from) && layout.positions.has(e.to)),
    [graph, layout]
  );

  // Spanning-tree routes for the radial wheel: dependency edges form a
  // spanning forest whose tree edges merge into shared lane geometry;
  // non-tree edges travel through the common ancestor (see routeRadialEdges).
  const routedEdges: RoutedRadial = useMemo(
    () => routeRadialEdges(scopedEdges, layout),
    [scopedEdges, layout]
  );

  // Paint order: thin non-tree strands first, bold spanning-forest edges on
  // top so merged trunks and their arrowheads stay visible.
  const edgeOrder = useMemo(() => {
    const all = scopedEdges.map((_, i) => i);
    return [
      ...all.filter((i) => !routedEdges.tree.has(i)),
      ...all.filter((i) => routedEdges.tree.has(i)),
    ];
  }, [scopedEdges, routedEdges]);

  const parents = useMemo(() => new Set(layout.parents.values()), [layout]);
  const warnings = useMemo(() => {
    const byId = new Map<string, string>();
    for (const cycle of graph.cycles) for (const id of cycle) byId.set(id, 'Dependency cycle');
    for (const dep of graph.missing) for (const id of dep.requiredBy) byId.set(id, 'Missing dependency');
    return byId;
  }, [graph]);

  const neighbors = useMemo(() => {
    if (hoveredId) {
      const set = new Set<string>([hoveredId]);
      for (const e of scopedEdges) {
        if (e.from === hoveredId) set.add(e.to);
        if (e.to === hoveredId) set.add(e.from);
      }
      return set;
    }
    if (!selectedId) return null;
    const set = new Set<string>([selectedId]);
    for (const e of graph.edges) {
      if (e.from === selectedId) set.add(e.to);
      if (e.to === selectedId) set.add(e.from);
    }
    return set;
  }, [hoveredId, selectedId, scopedEdges, graph]);

  const nodeById = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);

  // Relations for the selected node's info popup.
  const relations = useMemo(() => {
    if (!selectedId) return null;
    const missingByName = new Map(graph.missing.map((m) => [m.id, m]));
    const deps: string[] = [];
    const dependents: string[] = [];
    const incompatible: string[] = [];
    for (const e of graph.edges) {
      if (e.kind === 'dependency') {
        if (e.from === selectedId) deps.push(e.to);
        if (e.to === selectedId) dependents.push(e.from);
      } else if (e.from === selectedId || e.to === selectedId) {
        incompatible.push(e.from === selectedId ? e.to : e.from);
      }
    }
    const label = (id: string): string => {
      const node = nodeById.get(id);
      if (node) return node.name;
      const miss = missingByName.get(id);
      return miss?.name ?? id;
    };
    const isMissing = (id: string): boolean => !nodeById.has(id);
    return {
      deps: deps.map((id) => ({ id, label: label(id), missing: isMissing(id) })),
      dependents: dependents.map((id) => ({ id, label: label(id), missing: isMissing(id) })),
      incompatible: incompatible.map((id) => ({ id, label: label(id), missing: isMissing(id) })),
    };
  }, [selectedId, graph, nodeById]);

  const selectedNode = selectedId ? nodeById.get(selectedId) ?? null : null;

  // Screen position of the selected node for anchoring the popup.
  const popupPos = useMemo(() => {
    if (!selectedId) return null;
    const c = center(selectedId);
    if (!c) return { left: 12, top: 12 }; // Selected node not laid out (e.g. off-focus link).
    const el = containerRef.current;
    const width = el?.clientWidth ?? 0;
    const height = el?.clientHeight ?? 0;
    const sx = c.x * view.scale + view.tx;
    const sy = c.y * view.scale + view.ty;
    const POPUP_W = 264;
    let left = sx + 18;
    if (left + POPUP_W > width - 8) left = sx - POPUP_W - 18;
    left = Math.max(8, Math.min(left, Math.max(8, width - POPUP_W - 8)));
    const top = Math.max(8, Math.min(sy - 16, Math.max(8, height - 328)));
    return { left, top };
  }, [selectedId, view, center]);

  // Only wheel events over the drawing zoom. Popup scrolling stays native.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    let frame: number | null = null;
    let settle: number | undefined;
    let pending: { x: number; y: number; factor: number }[] = [];
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (panRef.current || nodeDragRef.current) return;
      previewQueue.defer();
      // The SVG itself moves and scales. Anchor to its stationary viewport.
      const viewport = containerRef.current!;
      const rect = viewport.getBoundingClientRect();
      const px = e.clientX - rect.left - viewport.clientLeft;
      const py = e.clientY - rect.top - viewport.clientTop;
      pending.push({ x: px, y: py, factor: Math.exp(-e.deltaY * 0.0016) });
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        const batch = pending;
        pending = [];
        if (panRef.current || nodeDragRef.current) return;
        // Apply each pointer anchor in order, committing one camera update.
        setCamera(current => moveCamera(current, batch.reduce((v, { x, y, factor }) =>
          zoomAtPoint(v, x, y, v.scale * factor), current.view), size));
        clearTimeout(settle);
        settle = window.setTimeout(() => {
          if (!panRef.current) setCamera(current => settledCamera(current.view));
        }, 120);
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      if (frame !== null) cancelAnimationFrame(frame);
      clearTimeout(settle);
    };
  }, [layout, previewQueue, size]);

  // A filter repacks the visible tiers. Keep selection and node offsets
  // across filters, but clear them for a different catalog or focus.
  useLayoutEffect(() => {
    setOffsets(new Map());
    setSelectedId(null);
  }, [layout.layers]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setSize({ width: el.clientWidth, height: el.clientHeight });
    setCamera(settledCamera(fitView(layout, el.clientWidth, el.clientHeight)));
    setHoveredId(null);
    setPanning(false);
    setDraggedId(null);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      panRef.current = null;
      nodeDragRef.current = null;
    };
  }, [layout]);

  // Keep the view fitted when the container changes size (modal resizing).
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (el.clientWidth > 0 && el.clientHeight > 0) {
          setSize({ width: el.clientWidth, height: el.clientHeight });
          setCamera(settledCamera(fitView(layout, el.clientWidth, el.clientHeight)));
        }
      });
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [layout]);

  const zoomBy = (factor: number) => {
    previewQueue.defer();
    const rect = containerRef.current?.getBoundingClientRect();
    const px = rect ? rect.width / 2 : 0;
    const py = rect ? rect.height / 2 : 0;
    setCamera(({ view }) => settledCamera(zoomAtPoint(view, px, py, view.scale * factor)));
  };

  const fit = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setCamera(settledCamera(fitView(layout, rect.width, rect.height)));
  };

  // Pan and wheel zoom share the same bounded backing layer.
  const onBackgroundDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    setSelectedId(null);
    setHoveredId(null);
    panRef.current = {
      startX: e.clientX, startY: e.clientY, tx: view.tx, ty: view.ty, dx: 0, dy: 0,
    };
    setPanning(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const paintDrag = () => {
    frameRef.current = null;
    const pan = panRef.current;
    if (pan) {
      previewQueue.defer();
      const tx = pan.tx + pan.dx;
      const ty = pan.ty + pan.dy;
      setCamera(current => moveCamera(current, { tx, ty, scale: current.view.scale }, size));
      return;
    }
    const drag = nodeDragRef.current;
    if (!drag?.moved) return;
    const offset = { dx: drag.baseDx + drag.dx, dy: drag.baseDy + drag.dy };
    setOffsets(prev => new Map(prev).set(drag.id, offset));
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!e.isPrimary) return;
    const pan = panRef.current;
    const drag = nodeDragRef.current;
    if (pan) {
      pan.dx = e.clientX - pan.startX;
      pan.dy = e.clientY - pan.startY;
    } else if (drag) {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) <= DRAG_THRESHOLD) return;
      drag.moved = true;
      nodeMovedRef.current = true;
      drag.dx = dx / view.scale;
      drag.dy = dy / view.scale;
    } else return;
    if (frameRef.current === null) frameRef.current = requestAnimationFrame(paintDrag);
  };

  const endInteractions = (e: React.PointerEvent) => {
    if (!e.isPrimary) return;
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      paintDrag();
    }
    const pan = panRef.current;
    if (pan) {
      setCamera(({ view }) => settledCamera({ ...view, tx: pan.tx + pan.dx, ty: pan.ty + pan.dy }));
      setPanning(false);
    }
    panRef.current = null;
    nodeDragRef.current = null;
    setDraggedId(null);
  };

  const onNodeDown = useCallback((id: string, e: React.PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    e.stopPropagation();
    nodeMovedRef.current = false;
    setDraggedId(id);
    const off = offsets.get(id);
    nodeDragRef.current = {
      id, startX: e.clientX, startY: e.clientY,
      baseDx: off?.dx ?? 0, baseDy: off?.dy ?? 0,
      dx: 0, dy: 0, moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }, [offsets]);

  const onNodeClick = useCallback((id: string) => {
    if (nodeMovedRef.current) return; // Was a drag, not a click.
    setSelectedId((prev) => (prev === id ? null : id));
  }, []);

  const dimmed = useCallback((id: string) => matches !== null && !matches.has(id), [matches]);

  // Keep the entire node subtree stable between layer refreshes. The
  // compositor can move the existing pixels without reconciling every mod.
  const nodeElements = useMemo(() => cameraNodes.map(({ node, x, y }) => {
    const highlighted = node.id === hoveredId || node.id === selectedId || !!matches?.has(node.id);
    const warning = warnings.get(node.id);
    const color = highlighted ? 'var(--accent)' : warning ? 'var(--danger)'
      : node.active ? 'var(--success)' : 'var(--text-muted)';
    const opacity = dimmed(node.id) ? 0.2 : neighbors && !neighbors.has(node.id) ? 0.3 : 1;
    return (
      <ModNode key={node.id} node={node} x={x} y={y} radius={nodeR}
        previewQueue={surface.scale * nodeR * 2 >= 10 || node.id === selectedId ? previewQueue : null}
        strokeWidth={surface.scale < 0.25 ? 5 : surface.scale < GRAPH_ICON_SCALE ? 3 : 1.7}
        color={color} highlighted={highlighted} opacity={opacity}
        warning={warning} parent={parents.has(node.id)}
        showIcon={surface.scale >= GRAPH_ICON_SCALE} showLabel={showLabels}
        onDown={onNodeDown} onSelect={onNodeClick} setHovered={setHoveredId} />
    );
  }), [cameraNodes, hoveredId, selectedId, matches, warnings, dimmed, neighbors, nodeR,
    surface.scale, previewQueue, parents, showLabels, onNodeDown, onNodeClick]);

  // Order arrows are independent of dependency edges, whose direction is
  // reversed. Bend reciprocal edges to opposite sides of the same chord.
  const cycleArrows = useMemo(() => sortCycle?.map((id, i) => {
    const start = center(id);
    const end = center(sortCycle[(i + 1) % sortCycle.length]);
    if (!start || !end) return null;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= nodeR * 2) return null;
    const bend = Math.min(0.35, 54 / distance);
    const cx = (start.x + end.x) / 2 - dy * bend;
    const cy = (start.y + end.y) / 2 + dx * bend;
    const trim = (nodeR + 2) / Math.hypot(cx - end.x, cy - end.y);
    const x = end.x + (cx - end.x) * trim;
    const y = end.y + (cy - end.y) * trim;
    return <path key={id} d={`M${start.x} ${start.y} Q${cx} ${cy} ${x} ${y}`}
      fill="none" stroke="#f59e0b" strokeWidth={2.5} markerEnd="url(#graph-sort-arrow)" />;
  }), [sortCycle, center, nodeR]);

  const edgeElements = useMemo(() => {
    const edgeOpacity = (from: string, to: string, kind: string): number => {
      if (dimmed(from) || dimmed(to)) return 0.1;
      if (neighbors && from !== (hoveredId ?? selectedId) && to !== (hoveredId ?? selectedId)) return 0.06;
      return kind === 'incompatibility' ? 0.75 : 0.9;
    };
    return edgeOrder.map((i) => {
      const edge = scopedEdges[i];
      const a = center(edge.from);
      const b = center(edge.to);
      if (!a || !b) return null;
      const opacity = edgeOpacity(edge.from, edge.to, edge.kind);
      if (edge.kind === 'incompatibility') {
        return (
          <line
            key={i}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke="var(--danger)"
            strokeWidth={1.2}
            strokeDasharray="5 4"
            opacity={opacity}
          />
        );
      }
      const color = EDGE_COLORS[edge.source] ?? EDGE_COLORS.aboutXml;
      const marker = !neighbors || opacity < 0.5 ? undefined : edge.source === 'rimSortDb' ? 'url(#graph-arrow-db)' : 'url(#graph-arrow)';
      const full = routedEdges.routes.get(i);
      const detail = (neighbors && opacity > 0.5) || offsets.has(edge.from) || offsets.has(edge.to);
      const route = detail ? full : routedEdges.overview.get(i);
      if (full && !route) return null;
      if (route) {
        // Spanning-forest edges carry the bold merged trunk; everything
        // else stays thin and muted so the tree reads first.
        const isTree = routedEdges.tree.has(i);
        const partial = route !== full;
        const start = partial ? route[0] : a;
        const end = partial ? route[route.length - 1] : b;
        return (
          <EdgePath
            key={i}
            x1={start.x} y1={start.y} x2={end.x} y2={end.y} partial={partial}
            route={route} nodeR={nodeR}
            stroke={color}
            strokeWidth={isTree ? 2.2 : neighbors ? 2 : 1.1}
            opacity={neighbors ? opacity : isTree ? opacity * 0.65 : opacity * 0.18}
            markerEnd={marker}
          />
        );
      }
      // Defensive fallback: unrouted edge — plain trimmed straight line.
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.max(Math.hypot(dx, dy), 0.01);
      const ux = dx / dist;
      const uy = dy / dist;
      return (
        <line
          key={i}
          x1={a.x + ux * (nodeR + 2)}
          y1={a.y + uy * (nodeR + 2)}
          x2={b.x - ux * (nodeR + 4)}
          y2={b.y - uy * (nodeR + 4)}
          stroke={color}
          strokeWidth={1.1}
          opacity={opacity * 0.55}
          markerEnd={marker}
        />
      );
    });
  }, [edgeOrder, scopedEdges, routedEdges, center, offsets, nodeR, neighbors, dimmed, hoveredId, selectedId]);

  return (
    <div
      ref={containerRef}
      className="graph-canvas relative min-h-0 w-full flex-1 overflow-hidden rounded-lg border"
      style={{
        borderColor: 'var(--border-subtle)',
        background: 'var(--bg-canvas)',
        cursor: panning ? 'grabbing' : 'grab',
      }}
      onPointerDown={onBackgroundDown}
      onPointerMove={onPointerMove}
      onPointerUp={endInteractions}
      onPointerCancel={endInteractions}
      onLostPointerCapture={endInteractions}
    >
      <svg
        ref={svgRef}
        width={size.width + padding * 2 || '100%'}
        height={size.height + padding * 2 || '100%'}
        style={{
          display: 'block', touchAction: 'none', position: 'absolute', top: -padding, left: -padding,
          transformOrigin: `${padding}px ${padding}px`, transform: camera.transform,
          willChange: moving ? 'transform' : undefined,
        }}
      >
        <defs>
          <clipPath id="graph-preview-clip">
            <circle r={nodeR - 1} />
          </clipPath>
          <marker id="graph-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="4" markerHeight="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" fill="var(--text-secondary)" />
          </marker>
          <marker id="graph-arrow-db" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="4" markerHeight="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" fill="#8b5cf6" />
          </marker>
          <marker id="graph-sort-arrow" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="4" markerHeight="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" fill="#f59e0b" />
          </marker>
        </defs>
        <g transform={`translate(${surface.tx + padding} ${surface.ty + padding}) scale(${surface.scale})`}>
          <g pointerEvents="none">
            {shownBands.map(({ layer, inner, outer }) => (
              <g key={layer}>
                <circle r={(inner + outer) / 2} fill="none" stroke={ringColor(layer)}
                  strokeWidth={outer - inner} opacity={0.045} />
                <circle r={outer} fill="none" stroke={ringColor(layer)}
                  strokeWidth={1} vectorEffect="non-scaling-stroke" opacity={0.46} />
              </g>
            ))}
          </g>
          <g pointerEvents="none">{edgeElements}</g>
          <g pointerEvents="none">
            {shownBands.map(({ layer, inner, outer, ids }) => {
              const color = ringColor(layer);
              const active = ids.filter(id => nodeById.get(id)?.active).length;
              const label = tierLabel(layer);
              const scale = Math.min(1 / surface.scale, (outer - inner) / 46, outer / 205);
              if (scale * surface.scale < 0.7) {
                const compact = Math.min(1 / surface.scale, (outer - inner) / 23, outer / 86);
                return (
                  <g key={layer} transform={`translate(0 ${-outer + compact * 12}) scale(${compact})`}>
                    <rect x={-21} y={-9} width={42} height={18} rx={4}
                      fill="var(--bg-elevated)" stroke={color} strokeOpacity={0.65} />
                    <text y={3} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--text-primary)">{label}</text>
                  </g>
                );
              }
              return (
                <g key={layer} transform={`translate(0 ${-outer + scale * 26}) scale(${scale})`}>
                  <rect x={-55} y={-18} width={110} height={36} rx={5}
                    fill="var(--bg-elevated)" stroke={color} strokeOpacity={0.68} />
                  <g transform="translate(-44 -8)" color={color}>
                    {layer === 0 ? <Boxes size={16} /> : <Layers size={16} />}
                  </g>
                  <text x={-20} y={-2} fontSize={11} fontWeight={600} fill="var(--text-primary)">
                    {label}
                  </text>
                  <text x={-20} y={11} fontSize={10} fill="var(--text-secondary)">
                    {active} / {ids.length} active
                  </text>
                  {active > 0 && <rect x={-51} y={17} height={2} width={102 * active / ids.length} fill={color} />}
                </g>
              );
            })}
          </g>
          {cycleArrows && <g pointerEvents="none">{cycleArrows}</g>}
          {nodeElements}
        </g>
      </svg>

      {!visibleIds.size && (
        <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm" style={{ color: 'var(--text-secondary)' }}>
          All tiers hidden. Select a tier or choose Show all.
        </p>
      )}
      {hoveredId && !selectedId && center(hoveredId) && (
        <div className="pointer-events-none absolute truncate rounded border px-2 py-1 text-xs"
          style={{
            left: Math.max(4, Math.min(size.width - 218, center(hoveredId)!.x * view.scale + view.tx + 14)),
            top: Math.max(4, center(hoveredId)!.y * view.scale + view.ty - 42),
            maxWidth: 212, background: 'var(--bg-elevated)', borderColor: 'var(--border-strong)',
          }}>
          {nodeById.get(hoveredId)?.name}
          <div className="text-[10px]" style={{ color: warnings.has(hoveredId) ? 'var(--danger)' : 'var(--text-muted)' }}>
            {warnings.get(hoveredId) ?? (nodeById.get(hoveredId)?.active ? 'Active' : 'Inactive')}
          </div>
        </div>
      )}
      {selectedNode && relations && popupPos && (
        <div
          key={selectedNode.id}
          className="graph-node-popup absolute z-10 overflow-y-auto rounded-lg border shadow-lg"
          style={{
            left: popupPos.left,
            top: popupPos.top,
            width: 264,
            maxHeight: 'min(320px, calc(100% - 16px))',
            borderColor: 'var(--border-strong)',
            background: 'var(--bg-elevated)',
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={e => {
            if (e.target === e.currentTarget || (e.target as Element).closest('button')) return;
            setSelectedId(null);
          }}
        >
          {selectedNode.hasPreview && selectedNode.modKey && (
            <LocalPreview
              src={api.previewUrl(selectedNode.modKey)}
              alt=""
              className="w-full border-b"
              style={{ height: 96, objectFit: 'cover', borderColor: 'var(--border-subtle)' }}
            />
          )}
          <div className="flex items-start gap-1.5 p-2.5 pb-1.5">
            <div className="min-w-0 flex-1">
              <p
                className="truncate text-xs font-semibold"
                style={{ color: 'var(--text-primary)' }}
                title={selectedNode.name}
              >
                {selectedNode.name}
              </p>
              <p className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {selectedNode.workshopId ? `Workshop ${selectedNode.workshopId} · ${selectedNode.id}` : selectedNode.id}
              </p>
            </div>
            <span
              className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                background: selectedNode.active ? 'var(--accent)' : 'var(--bg-surface)',
                color: selectedNode.active ? 'var(--accent-fg)' : 'var(--text-muted)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              {selectedNode.active ? 'Active' : 'Inactive'}
            </span>
            <button
              type="button"
              title="Close"
              aria-label="Close mod info"
              className="graph-zoom-btn shrink-0"
              onClick={() => setSelectedId(null)}
            >
              <X size={12} />
            </button>
          </div>
          {relations.deps.length > 0 && (
            <RelationList
              title={`Requires (${relations.deps.length})`}
              items={relations.deps}
              onSelect={selectRelation}
            />
          )}
          {relations.dependents.length > 0 && (
            <RelationList
              title={`Required by (${relations.dependents.length})`}
              items={relations.dependents}
              onSelect={selectRelation}
            />
          )}
          {relations.incompatible.length > 0 && (
            <RelationList
              title={`Incompatible with (${relations.incompatible.length})`}
              items={relations.incompatible}
              tone="danger"
              onSelect={selectRelation}
            />
          )}
          {relations.deps.length === 0 &&
            relations.dependents.length === 0 &&
            relations.incompatible.length === 0 && (
              <p className="px-2.5 pb-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                No dependency links in the catalog.
              </p>
            )}
          <div className="border-t p-2 pt-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
            {selectedNode.active && (
              <div className="mb-1 flex flex-wrap justify-between">
                {onExplain && <button className="tool-button" onClick={() => onExplain(selectedNode.id)}>Explain order</button>}
                {onAnalyze && <button className="tool-button" onClick={() => onAnalyze(selectedNode.id)}>Scan conflicts</button>}
              </div>
            )}
            <button
              type="button"
              className="graph-popup-inspect flex w-full items-center justify-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium"
              onClick={() => {
                onInspect(selectedNode.id);
                onClose();
              }}
            >
              <ExternalLink size={11} /> Open in inspector
            </button>
          </div>
        </div>
      )}

      <div
        className="graph-legend pointer-events-none absolute bottom-2 left-2 flex items-center gap-3 rounded-md border px-2 py-1"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
        aria-hidden
      >
        <span className="text-[10px]" style={{ color: 'var(--success)' }}>● Active</span>
        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>○ Inactive</span>
        <span className="text-[10px]" style={{ color: 'var(--danger)' }}>⚠ Issue</span>
        <span className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
          <svg width="18" height="6"><path d="M0,3 H12" stroke="var(--text-secondary)" strokeWidth="1.4" /><path d="M12,0 L18,3 L12,6 z" fill="var(--text-secondary)" /></svg>
          about.xml
        </span>
        <span className="flex items-center gap-1 text-[10px]" style={{ color: '#8b5cf6' }}>
          <svg width="18" height="6"><path d="M0,3 H12" stroke="#8b5cf6" strokeWidth="1.4" /><path d="M12,0 L18,3 L12,6 z" fill="#8b5cf6" /></svg>
          RimSort DB
        </span>
        <span className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--danger)' }}>
          <svg width="18" height="6"><path d="M0,3 H18" stroke="var(--danger)" strokeWidth="1.4" strokeDasharray="4 3" /></svg>
          incompatible
        </span>
      </div>
      <div
        className="graph-controls absolute bottom-2 right-2 flex items-center gap-0.5 rounded-md border px-1 py-0.5"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button type="button" title="Zoom out" onClick={() => zoomBy(1 / 1.25)} className="graph-zoom-btn">
          <ZoomOut size={13} />
        </button>
        <span className="graph-zoom-label">{Math.round(view.scale * 100)}%</span>
        <button type="button" title="Zoom in" onClick={() => zoomBy(1.25)} className="graph-zoom-btn">
          <ZoomIn size={13} />
        </button>
        <button type="button" title="Fit to view" onClick={fit} className="graph-zoom-btn">
          <Maximize2 size={13} />
        </button>
      </div>
    </div>
  );
};

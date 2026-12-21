import type { DependencyGraphEdge, DependencyGraphResponse } from '#shared';

import type { WheelLayout } from './dependencyWheel';
export { layoutRadial } from './dependencyWheel';

export const FOCUS_DEPTH = 3;

/** Dot radius for node rendering. */
export const DOT_R = 22;
/** Smaller bead radius used by the radial ring-band wheel. */
export const RADIAL_DOT_R = 14;

/** Ring-band colours, innermost ring first (tech-tree wheel palette). */
export const RING_PALETTE = ['#da8351', '#d2ad63', '#86aab9', '#45b9ad', '#658dd4', '#9775cf'];

/** Deterministic colour for a dependency-depth ring. */
export const ringColor = (layer: number): string =>
  RING_PALETTE[((layer % RING_PALETTE.length) + RING_PALETTE.length) % RING_PALETTE.length];

export const MIN_SCALE = 0.02;
export const MAX_SCALE = 4;

/** BFS around focus ids in both directions (dependencies, dependents and incompatibility partners). */
export function selectFocusSubgraph(
  graph: DependencyGraphResponse,
  focusIds: string[],
  depth = FOCUS_DEPTH
): Set<string> {
  const known = new Set(graph.nodes.map((n) => n.id));
  const seeds = focusIds.filter((id) => known.has(id));
  if (seeds.length === 0) return new Set();

  const adjacency = new Map<string, string[]>();
  const reverse = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const fwd = adjacency.get(edge.from);
    if (fwd) fwd.push(edge.to);
    else adjacency.set(edge.from, [edge.to]);
    const rev = reverse.get(edge.to);
    if (rev) rev.push(edge.from);
    else reverse.set(edge.to, [edge.from]);
  }

  const visited = new Set(seeds);
  let frontier = seeds;
  for (let d = 0; d < depth; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const nb of [...(adjacency.get(id) ?? []), ...(reverse.get(id) ?? [])]) {
        if (!visited.has(nb) && known.has(nb)) {
          visited.add(nb);
          next.push(nb);
        }
      }
    }
    if (next.length === 0) break;
    frontier = next;
  }
  return visited;
}

/**
 * Layer = dependency depth: 0 for visible mods without visible dependencies,
 * otherwise 1 + the deepest dependency layer. Cycle-closing (back) edges are
 * dropped first so relaxation runs on a DAG — otherwise cyclic graphs push
 * layer values up roughly one per pass, growing with the visible node count
 * and exploding column positions / ring radii at scale.
 */
export function computeLayers(
  graph: DependencyGraphResponse,
  visibleIds: Set<string>
): Map<string, number> {
  const deps = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.kind !== 'dependency') continue;
    if (!visibleIds.has(edge.from) || !visibleIds.has(edge.to)) continue;
    const list = deps.get(edge.from);
    if (list) list.push(edge.to);
    else deps.set(edge.from, [edge.to]);
  }

  // Iterative DFS marking back edges (edges into a node on the current stack).
  // Each dropped edge breaks at least one cycle; the rest relax normally.
  const backEdges = new Set<string>();
  const state = new Map<string, number>(); // 0/undefined = white, 1 = gray, 2 = black
  const stack: { node: string; targets: string[]; index: number }[] = [];
  for (const list of deps.values()) list.sort();
  for (const root of [...visibleIds].sort()) {
    if ((state.get(root) ?? 0) !== 0) continue;
    stack.push({ node: root, targets: deps.get(root) ?? [], index: 0 });
    state.set(root, 1);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      if (frame.index >= frame.targets.length) {
        state.set(frame.node, 2);
        stack.pop();
        continue;
      }
      const next = frame.targets[frame.index++];
      const nextState = state.get(next) ?? 0;
      if (nextState === 1) {
        // Gray target: this edge closes a cycle; exclude it from relaxation.
        backEdges.add(`${frame.node}\u0000${next}`);
      } else if (nextState === 0) {
        state.set(next, 1);
        stack.push({ node: next, targets: deps.get(next) ?? [], index: 0 });
      }
    }
  }

  const layer = new Map<string, number>();
  for (const id of visibleIds) layer.set(id, 0);
  const maxPasses = visibleIds.size + 1;
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = false;
    for (const [from, targets] of deps) {
      const current = layer.get(from);
      if (current === undefined) continue;
      for (const to of targets) {
        if (backEdges.has(`${from}\u0000${to}`)) continue;
        const candidate = (layer.get(to) ?? 0) + 1;
        if (candidate > current) {
          layer.set(from, candidate);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return layer;
}

export interface GraphNodePosition {
  x: number;
  y: number;
}

export interface GraphLayout {
  positions: Map<string, GraphNodePosition>;
  width: number;
  height: number;
}

/** Primary links use the same parent forest as placement. Secondary links
 * follow its shared lanes via the common ancestor or the base band. */
export interface RoutedRadial {
  /** Edge index -> route polyline `[from centre, ...waypoints, to centre]`. */
  routes: Map<number, GraphNodePosition[]>;
  /** Edge indices belonging to the spanning forest (rendered bold). */
  tree: Set<number>;
  /** Shared lanes stop at the previous junction. Secondary links only
   * contribute new bridges. Full paths stay available for inspection. */
  overview: Map<number, GraphNodePosition[]>;
}

/** Consecutive waypoints closer than this collapse into one. */
const ROUTE_DEDUP_EPS = 0.1;
/** Target arc length (px) per sampled lane waypoint. */
const ROUTE_ARC_TARGET = 12;
/** Ancestor walks stop here so cyclic graphs cannot loop forever. */
const ROUTE_ANCESTRY_CAP = 512;

function dedupeRoutePoints(points: GraphNodePosition[]): GraphNodePosition[] {
  const out: GraphNodePosition[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < ROUTE_DEDUP_EPS) continue;
    out.push(p);
  }
  return out;
}

function wheelAngle(p: GraphNodePosition) {
  const a = Math.atan2(p.y, p.x);
  return a < -Math.PI / 2 ? a + 2 * Math.PI : a;
}

/** Follow a row to the shared spoke, then a concentric lane to the parent. */
function legRoute(
  from: GraphNodePosition,
  to: GraphNodePosition,
  lane: number,
  stem?: number,
  withinSector = false
): GraphNodePosition[] {
  const ap = wheelAngle(from);
  const aq = wheelAngle(to);
  const spoke = stem ?? ap;
  const points = [from];
  const arc = (radius: number, start: number, end: number) => {
    let delta = end - start;
    if (!withinSector) delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    const steps = Math.max(1, Math.min(256, Math.ceil(Math.abs(delta) * radius / ROUTE_ARC_TARGET)));
    for (let k = 0; k <= steps; k++) {
      const a = start + delta * k / steps;
      points.push({ x: radius * Math.cos(a), y: radius * Math.sin(a) });
    }
  };
  if (stem !== undefined) arc(Math.hypot(from.x, from.y), ap, spoke);
  arc(lane, spoke, aq);
  points.push(to);
  return dedupeRoutePoints(points);
}

export function routeRadialEdges(
  edges: DependencyGraphEdge[],
  wheel: WheelLayout
): RoutedRadial {
  const { positions, parents, bands, layers, stems } = wheel;
  const innermost = bands.find(band => band.outer > 0);
  const routes = new Map<number, GraphNodePosition[]>();
  const tree = new Set<number>();
  const overview = new Map<number, GraphNodePosition[]>();
  const lanes = new Map<string, { index: number; delta: number }[]>();

  // Only dependency edges with both endpoints placed participate; other kinds
  // (incompatibilities) and unplaced endpoints keep their plain rendering.
  const usable = (e: DependencyGraphEdge): boolean =>
    e.kind === 'dependency' && positions.has(e.from) && positions.has(e.to);

  // A child has one primary link. Reuse its exact geometry for all paths
  // through the branch, including duplicate edges from a second source.
  const legs = new Map<string, GraphNodePosition[]>();
  edges.forEach((e, i) => {
    if (!usable(e) || parents.get(e.from) !== e.to || legs.has(e.from)) return;
    const lane = bands[layers.get(e.from)!].inner + 32;
    const route = legRoute(positions.get(e.from)!, positions.get(e.to)!, lane, stems.get(e.from), true);
    legs.set(e.from, route);
    tree.add(i);
    routes.set(i, route);
    const delta = (stems.get(e.from) ?? wheelAngle(positions.get(e.from)!)) - wheelAngle(positions.get(e.to)!);
    const key = JSON.stringify([e.to, lane, delta < 0, e.source]);
    const siblings = lanes.get(key) ?? [];
    siblings.push({ index: i, delta });
    lanes.set(key, siblings);
  });

  // Nearest sibling draws the parent spoke. Each successive sibling
  // extends the same circular lane instead of repainting it back to the hub.
  for (const siblings of lanes.values()) {
    siblings.sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta));
    let previous: number | undefined;
    for (const { index, delta } of siblings) {
      const { from, to } = edges[index];
      const lane = bands[layers.get(from)!].inner + 32;
      if (previous === undefined) {
        overview.set(index, routes.get(index)!);
      } else {
        // Extend across the previous spoke's rounded corner to avoid a gap.
        const overlap = Math.min(Math.abs(previous), 12 / lane);
        const angle = wheelAngle(positions.get(to)!) + previous - Math.sign(previous) * overlap;
        const junction = { x: lane * Math.cos(angle), y: lane * Math.sin(angle) };
        overview.set(index, legRoute(positions.get(from)!, junction, lane, stems.get(from), true));
      }
      previous = delta;
    }
  }

  // Root-ward tree paths, cached per node.
  const pathCache = new Map<string, string[]>();
  const pathFrom = (id: string): string[] => {
    let path = pathCache.get(id);
    if (path) return path;
    path = [id];
    let cur = id;
    for (let steps = 0; steps < ROUTE_ANCESTRY_CAP; steps++) {
      const parent = parents.get(cur);
      if (!parent || !legs.has(cur)) break;
      path.push(parent);
      cur = parent;
    }
    pathCache.set(id, path);
    return path;
  };

  // Polyline for a root-ward path: each step contributes its tree leg, with
  // the shared node centre counted once.
  const polylineOfPath = (path: string[]): GraphNodePosition[] => {
    const points: GraphNodePosition[] = [];
    for (let i = 0; i < path.length - 1; i++) {
      const leg = legs.get(path[i])!;
      if (i === 0) points.push(...leg);
      else points.push(...leg.slice(1));
    }
    if (path.length === 1) points.push({ ...positions.get(path[0])! });
    return points;
  };

  // Non-tree edges: travel to the common ancestor in the forest, then down to
  // the target; bridge across the base band when the endpoints share no tree.
  const bridges = new Set<string>();
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    if (!usable(e) || tree.has(i)) continue;
    const up = pathFrom(e.from);
    const down = pathFrom(e.to);
    const downSet = new Set(down);
    let lcaIndex = -1;
    for (let k = 0; k < up.length; k++) {
      if (downSet.has(up[k])) {
        lcaIndex = k;
        break;
      }
    }
    if (lcaIndex < 0) {
      const first = polylineOfPath(up);
      const last = polylineOfPath(down).reverse();
      const bridge = legRoute(first[first.length - 1], last[0], innermost!.outer - 68);
      const key = JSON.stringify([up.at(-1), down.at(-1), e.source]);
      if (!bridges.has(key)) overview.set(i, bridge);
      bridges.add(key);
      routes.set(i, dedupeRoutePoints([...first, ...bridge, ...last]));
      continue;
    }
    const lca = up[lcaIndex];
    const upPoints = polylineOfPath(up.slice(0, lcaIndex + 1));
    const downIndex = down.indexOf(lca);
    const downPoints = polylineOfPath(down.slice(0, downIndex + 1)).reverse();
    routes.set(i, dedupeRoutePoints([...upPoints, ...downPoints.slice(1)]));
  }

  return { routes, tree, overview };
}

/**
 * Smooth SVG path through points using Catmull-Rom converted to cubic Bézier
 * segments (endpoints duplicated). Coordinates rounded to 2 decimals so path
 * strings stay small.
 */
export function smoothSvgPath(points: GraphNodePosition[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${r2(points[0].x)} ${r2(points[0].y)}`;
  let d = `M ${r2(points[0].x)} ${r2(points[0].y)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? points[i + 1];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${r2(c1x)} ${r2(c1y)}, ${r2(c2x)} ${r2(c2y)}, ${r2(p2.x)} ${r2(p2.y)}`;
  }
  return d;
}

/** Round to 2 decimals so path strings stay small. */
function r2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Routed-edge path: raw polyline, no global smoothing. Global Catmull-Rom
 * made every spoke↔lane junction a big soft arc and, worse, made two edges
 * that share a lane trunk produce *different* curves (control points depend
 * on neighbouring points), so shared geometry never stacked. Here shared
 * point lists render pixel-identically; only corners sharper than 160° of
 * turn get the reference's local 12px quadratic fillet (`Corner`), which
 * leaves densely sampled lane arcs (a few degrees of turn per waypoint)
 * untouched.
 */
export interface RouteSvgOptions {
  /** Corner fillet radius in graph units. Default 12 (reference `Corner`). */
  corner?: number;
}

/** Interior turns shallower than this stay hard bends (dense arc sampling). */
const MAX_FILLET_TURN = (8 * Math.PI) / 9; // 160 degrees

export function routeSvgPath(
  points: GraphNodePosition[],
  options: RouteSvgOptions = {}
): string {
  if (points.length === 0) return '';
  const corner = options.corner ?? 12;

  // Deduplicate near-identical points so fillet legs cannot collapse.
  const pts: GraphNodePosition[] = [];
  for (const p of points) {
    const last = pts[pts.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 1e-6) continue;
    pts.push(p);
  }
  let d = `M ${r2(pts[0].x)} ${r2(pts[0].y)}`;
  if (pts.length < 2) return d;

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    const inLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const outLen = Math.hypot(next.x - cur.x, next.y - cur.y);
    // Never eat more than half of either leg.
    const trim = Math.min(corner, inLen / 2, outLen / 2);
    const dot =
      inLen > 0 && outLen > 0
        ? ((prev.x - cur.x) * (next.x - cur.x) +
            (prev.y - cur.y) * (next.y - cur.y)) /
          (inLen * outLen)
        : 1;
    const turnAngle = Math.acos(Math.min(1, Math.max(-1, dot)));
    if (trim <= 1e-9 || turnAngle > MAX_FILLET_TURN) {
      d += ` L ${r2(cur.x)} ${r2(cur.y)}`;
      continue;
    }
    const ax = cur.x + ((prev.x - cur.x) / inLen) * trim;
    const ay = cur.y + ((prev.y - cur.y) / inLen) * trim;
    const bx = cur.x + ((next.x - cur.x) / outLen) * trim;
    const by = cur.y + ((next.y - cur.y) / outLen) * trim;
    d += ` L ${r2(ax)} ${r2(ay)} Q ${r2(cur.x)} ${r2(cur.y)}, ${r2(bx)} ${r2(by)}`;
  }
  const lastPt = pts[pts.length - 1];
  d += ` L ${r2(lastPt.x)} ${r2(lastPt.y)}`;
  return d;
}

export interface ViewTransform {
  scale: number;
  /** Translation in viewport pixels, applied before scaling. */
  tx: number;
  ty: number;
}

export const GRAPH_ICON_SCALE = 0.65;
export const GRAPH_LABEL_SCALE = 0.8;
export const GRAPH_LABEL_LENGTH = 11;
export const GRAPH_LABEL_SIZE = 10;

/** Project the canvas into graph coordinates once per frame. Allow for
 * partially visible labels, the selection halo and a small pan buffer. */
export function graphViewport(
  view: ViewTransform,
  size: { width: number; height: number },
  nodeRadius: number,
  bufferPx = 0
) {
  const { scale, tx, ty } = view;
  const labelled = scale >= GRAPH_LABEL_SCALE;
  const halo = nodeRadius + 6;
  const side = labelled ? GRAPH_LABEL_LENGTH * GRAPH_LABEL_SIZE / 2 + 2 : halo;
  const below = labelled ? nodeRadius + 18 : halo;
  return {
    left: (-tx - bufferPx) / scale - side,
    right: (size.width - tx + bufferPx) / scale + side,
    top: (-ty - bufferPx) / scale - below,
    bottom: (size.height - ty + bufferPx) / scale + halo,
  };
}

export function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/**
 * Zoom around a fixed viewport point so the content under that point stays
 * put: screen = content * scale + t, with t adjusted to keep the anchor.
 */
export function zoomAtPoint(
  view: ViewTransform,
  viewportX: number,
  viewportY: number,
  nextScale: number
): ViewTransform {
  const scale = clampScale(nextScale);
  if (view.scale === scale) return { ...view };
  const ratio = scale / view.scale;
  return {
    scale,
    tx: viewportX - (viewportX - view.tx) * ratio,
    ty: viewportY - (viewportY - view.ty) * ratio,
  };
}

/**
 * Fit a layout centred in a viewport, never scaling up beyond 1. The content
 * bounding box is derived from the actual positions (plus node extent), so
 * layouts centred on (0, 0) like the radial wheel fit correctly too; an empty
 * layout falls back to the declared dimensions.
 */
export function fitView(
  layout: GraphLayout,
  viewportW: number,
  viewportH: number,
  padding = 32
): ViewTransform {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  if ('bands' in layout) {
    // Include the complete band boundaries even if every mod is on one side.
    minX = -layout.width / 2;
    minY = -layout.height / 2;
    maxX = layout.width / 2;
    maxY = layout.height / 2;
  }
  for (const p of layout.positions.values()) {
    const x0 = p.x - DOT_R;
    const y0 = p.y - DOT_R;
    const x1 = p.x + DOT_R;
    const y1 = p.y + DOT_R;
    if (x0 < minX) minX = x0;
    if (y0 < minY) minY = y0;
    if (x1 > maxX) maxX = x1;
    if (y1 > maxY) maxY = y1;
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = Math.max(layout.width, 1);
    maxY = Math.max(layout.height, 1);
  }
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxY - minY, 1);
  const scale = clampScale(
    Math.min((viewportW - padding * 2) / w, (viewportH - padding * 2) / h, 1)
  );
  return {
    scale,
    tx: (viewportW - w * scale) / 2 - minX * scale,
    ty: (viewportH - h * scale) / 2 - minY * scale,
  };
}

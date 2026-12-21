import { describe, expect, it } from 'vitest';
import type { DependencyGraphResponse } from '#shared';
import {
  MAX_SCALE,
  MIN_SCALE,
  computeLayers,
  fitView,
  graphViewport,
  layoutRadial,
  routeRadialEdges,
  routeSvgPath,
  selectFocusSubgraph,
  smoothSvgPath,
  zoomAtPoint,
  clampScale,
} from './dependencyGraphView';

function makeGraph(): DependencyGraphResponse {
  return {
    nodes: [
      { id: 'a', name: 'A', workshopId: '1', active: true },
      { id: 'b', name: 'B', workshopId: '2', active: true },
      { id: 'c', name: 'C', workshopId: '3', active: true },
      { id: 'd', name: 'D', workshopId: '4', active: true },
    ],
    edges: [
      { from: 'a', to: 'b', kind: 'dependency', source: 'aboutXml' },
      { from: 'b', to: 'c', kind: 'dependency', source: 'aboutXml' },
      { from: 'd', to: 'c', kind: 'incompatibility', source: 'aboutXml' },
    ],
    missing: [],
    cycles: [],
  };
}

describe('selectFocusSubgraph', () => {
  it('walks dependencies, dependents and incompatibility partners', () => {
    const graph = makeGraph();
    const ids = selectFocusSubgraph(graph, ['c'], 1);
    expect([...ids].sort()).toEqual(['b', 'c', 'd']);
    const wider = selectFocusSubgraph(graph, ['c'], 2);
    expect([...wider].sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('respects the depth limit', () => {
    const graph = makeGraph();
    const ids = selectFocusSubgraph(graph, ['c'], 0);
    expect([...ids]).toEqual(['c']);
  });

  it('ignores focus ids that are not in the graph', () => {
    const graph = makeGraph();
    expect(selectFocusSubgraph(graph, ['zzz'], 3).size).toBe(0);
  });
});

describe('computeLayers', () => {
  it('assigns dependency depth with the deepest dependency last', () => {
    const graph = makeGraph();
    const visible = new Set(['a', 'b', 'c']);
    const layers = computeLayers(graph, visible);
    expect(layers.get('c')).toBe(0);
    expect(layers.get('b')).toBe(1);
    expect(layers.get('a')).toBe(2);
  });

  it('terminates on cyclic graphs', () => {
    const graph = makeGraph();
    graph.edges.push({ from: 'c', to: 'a', kind: 'dependency', source: 'aboutXml' });
    const layers = computeLayers(graph, new Set(['a', 'b', 'c']));
    expect(layers.size).toBe(3);
    for (const value of layers.values()) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it('bounds layer values on cyclic graphs instead of inflating per pass', () => {
    // A lone 3-cycle: after dropping the cycle-closing edge the relaxation
    // graph is a 2-edge DAG, so every layer must be <= 2. The old
    // pass-bounded relaxation pushed cycle members up ~1 per pass.
    const graph: DependencyGraphResponse = {
      nodes: ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase(), workshopId: id, active: true })),
      edges: [
        { from: 'a', to: 'b', kind: 'dependency', source: 'aboutXml' },
        { from: 'b', to: 'c', kind: 'dependency', source: 'aboutXml' },
        { from: 'c', to: 'a', kind: 'dependency', source: 'aboutXml' },
      ],
      missing: [],
      cycles: [],
    };
    const layers = computeLayers(graph, new Set(['a', 'b', 'c']));
    for (const value of layers.values()) {
      expect(value).toBeLessThanOrEqual(2);
    }
  });

  it('keeps layers bounded at scale when a cycle sits among many nodes', () => {
    // 250 visible nodes, one 3-cycle, 247 leaves depending on 'a'. Correct
    // behaviour: cycle members <= 2, leaves <= 3. Inflated relaxation would
    // push every value toward the visible count.
    const nodes: { id: string; name: string; workshopId: string; active: boolean }[] = [];
    const edges: DependencyGraphResponse['edges'] = [];
    for (let i = 0; i < 3; i++) {
      const id = `c${i}`;
      nodes.push({ id, name: id, workshopId: id, active: true });
    }
    edges.push(
      { from: 'c0', to: 'c1', kind: 'dependency', source: 'aboutXml' },
      { from: 'c1', to: 'c2', kind: 'dependency', source: 'aboutXml' },
      { from: 'c2', to: 'c0', kind: 'dependency', source: 'aboutXml' }
    );
    const visible = new Set<string>(['c0', 'c1', 'c2']);
    for (let i = 0; i < 247; i++) {
      const id = `m${i}`;
      nodes.push({ id, name: id, workshopId: id, active: true });
      edges.push({ from: id, to: 'c0', kind: 'dependency', source: 'aboutXml' });
      visible.add(id);
    }
    const graph: DependencyGraphResponse = { nodes, edges, missing: [], cycles: [] };
    const layers = computeLayers(graph, visible);
    for (const id of ['c0', 'c1', 'c2']) {
      expect(layers.get(id)!).toBeLessThanOrEqual(2);
    }
    for (let i = 0; i < 247; i++) {
      expect(layers.get(`m${i}`)!).toBeLessThanOrEqual(3);
    }
  });
});

describe('layoutRadial', () => {
  const edge = (from: string, to: string) => ({ from, to, kind: 'dependency' as const, source: 'aboutXml' as const });
  const wheel = (edges: DependencyGraphResponse['edges'], ids = new Set(edges.flatMap(e => [e.from, e.to]))) => {
    const layers = computeLayers({ ...makeGraph(), edges }, ids);
    return layoutRadial(ids, layers, edges);
  };
  it('aligns each branch with its own requirement instead of sorting the tier by ID', () => {
    const edges = [edge('a', 'z'), edge('b', 'x'), edge('c', 'z'), edge('d', 'x')];
    const layout = wheel(edges);
    const angle = (id: string) => {
      const { x, y } = layout.positions.get(id)!;
      return Math.atan2(y, x);
    };
    expect(Math.cos(angle('a') - angle('z'))).toBeGreaterThan(0.9);
    expect(Math.cos(angle('b') - angle('x'))).toBeGreaterThan(0.9);
    expect(Math.cos(angle('a') - angle('c'))).toBeGreaterThan(Math.cos(angle('a') - angle('b')));
    expect(wheel([...edges].reverse()).positions).toEqual(layout.positions);
  });

  it('packs a large family into multiple rows with room between nodes and shared spokes', () => {
    const edges = Array.from({ length: 240 }, (_, i) => edge('mod' + i, 'framework'));
    const layout = wheel(edges);
    const radii = new Set<number>();
    const points = [...layout.positions.values()];
    let minDistance = Infinity;
    for (const [i, p] of points.entries()) {
      if (i > 0) radii.add(Math.round(Math.hypot(p.x, p.y)));
      for (const q of points.slice(i + 1)) minDistance = Math.min(minDistance, Math.hypot(p.x-q.x, p.y-q.y));
    }
    expect(minDistance).toBeGreaterThan(60);
    expect(radii.size).toBeGreaterThan(1);
    expect(Math.min(...radii)).toBeGreaterThan(layout.bands[0].outer);
    expect(Math.max(...radii)).toBeLessThan(layout.bands[1].outer);
    const routes = routeRadialEdges(edges, layout);
    expect(routes.tree.size).toBe(240);
    expect(routes.overview.size).toBe(240);
    const waypointCount = (paths: typeof routes.routes) =>
      [...paths.values()].reduce((sum, path) => sum + path.length, 0);
    expect(waypointCount(routes.overview)).toBeLessThan(waypointCount(routes.routes));
    const route = routes.routes.get(0)!;
    expect(route.some(p => {
      const radius = Math.hypot(p.x, p.y);
      return radius > layout.bands[0].outer && radius < Math.min(...radii);
    })).toBe(true);
    expect(layout.stems.get('mod0')).toEqual(layout.stems.get('mod1'));
    const view = fitView(layout, 640, 320);
    expect(layout.width * view.scale).toBeLessThanOrEqual(256.001);
    expect(view.tx).toBeCloseTo(320);
    expect(view.ty).toBeCloseTo(160);
  });

  it('keeps secondary links while anchoring on the deepest, most specific visible dependency', () => {
    const edges = [edge('patch','lib'), edge('patch','common'), edge('patch','base'),
      edge('other','common'), edge('lib','base'), edge('common','base'), edge('extra','patch')];
    const ids = new Set(['base','patch','common','lib','other']);
    const layout = wheel(edges, ids);
    expect(layout.parents.get('patch')).toBe('lib');
    expect(layout.positions.has('extra')).toBe(false);
    const { routes, tree, overview } = routeRadialEdges(edges, layout);
    expect(tree.has(0)).toBe(true);
    expect(routes.size).toBe(6);
    expect(overview.has(1)).toBe(false);
    expect(routes.get(1)?.at(-1)).toEqual(layout.positions.get('common'));
  });

  it('draws one bridge between families while keeping each full path for inspection', () => {
    const edges = [edge('a','root'), edge('b','root'), edge('a','shared'), edge('b','shared')];
    const { routes, overview } = routeRadialEdges(edges, wheel(edges));
    expect(routes.size).toBe(4);
    expect(overview.size).toBe(3);
  });

  it('ignores incompatibilities for placement and handles cycles deterministically', () => {
    const edges = [edge('a','b'), edge('b','c'), edge('c','a'), makeGraph().edges[2]];
    const layout = wheel(edges);
    expect(layout.positions.size).toBe(4);
    expect(layout.parents.has('d')).toBe(false);
    expect(wheel([...edges].reverse()).positions).toEqual(layout.positions);
  });

  it('moves the first visible tier to the centre without renaming it', () => {
    const graph = makeGraph();
    const ids = new Set(graph.nodes.map(n => n.id));
    const layers = computeLayers(graph, ids);
    const filter = (...tiers: number[]) => layoutRadial(ids, layers, graph.edges, new Set(tiers));
    const full = filter();
    const inner = filter(0);
    expect(inner.bands[1].inner).toBe(0);
    expect(inner.layers.get('b')).toBe(1);
    expect(inner.positions.get('b')).toEqual(filter(0, 2).positions.get('b'));
    expect(inner.width).toBeLessThan(full.width);
    expect(filter(0, 1).bands[2].inner).toBe(0);
    expect(filter(0, 1, 2).positions.size).toBe(0);
    expect(filter().positions).toEqual(full.positions);
  });

  it('closes intermediate gaps and routes only visible links, including across skipped depths', () => {
    const graph = makeGraph();
    graph.edges.push(edge('x', 'b'), edge('x', 'c'));
    const ids = new Set(['a', 'b', 'c', 'd', 'x']);
    const layers = computeLayers(graph, ids);
    const layout = layoutRadial(ids, layers, graph.edges, new Set([1]));
    expect(layout.bands[2].inner).toBe(layout.bands[0].outer);
    expect(new Set(layout.positions.keys())).toEqual(new Set(['a', 'c', 'd', 'x']));
    expect(layout.parents.has('a')).toBe(false);
    expect(layout.parents.get('x')).toBe('c');
    const { routes } = routeRadialEdges(graph.edges, layout);
    expect(routes.size).toBe(1);
    expect(routes.get(4)?.at(-1)).toEqual(layout.positions.get('c'));
  });

  it('returns an empty layout for no visible nodes', () => {
    const layout = wheel([]);
    expect(layout.width).toBe(0);
    expect(layout.positions.size).toBe(0);
  });
});

describe('graphViewport', () => {
  const size = { width: 800, height: 600 };
  it('includes clipped labels and excludes nodes beyond the zoomed viewport', () => {
    const bounds = graphViewport({ scale: 2, tx: -200, ty: 100 }, size, 14);
    // Visible graph coordinates are x=100..500, y=-50..250.
    expect(bounds.left).toBeLessThan(50);
    expect(bounds.left).toBeGreaterThan(0);
    expect(bounds.right).toBeGreaterThan(550);
    expect(bounds.right).toBeLessThan(600);
    expect(bounds.top).toBeLessThan(-80);
    expect(bounds.bottom).toBeLessThan(280);
  });

  it('reserves the pan buffer in screen pixels and drops label margins at overview scale', () => {
    const view = { scale: 0.5, tx: 0, ty: 0 };
    const still = graphViewport(view, size, 14);
    const moving = graphViewport(view, size, 14, 40);
    expect(still.left).toBe(-20);
    expect(moving.left).toBe(still.left - 80);
    expect(moving.bottom).toBe(still.bottom + 80);
  });
});

describe('zoomAtPoint', () => {
  it('keeps the content under the anchor point fixed', () => {
    const view = { scale: 1, tx: 20, ty: -10 };
    const zoomed = zoomAtPoint(view, 300, 200, 2);
    const contentX = (300 - view.tx) / view.scale;
    const contentY = (200 - view.ty) / view.scale;
    expect((300 - zoomed.tx) / zoomed.scale).toBeCloseTo(contentX, 6);
    expect((200 - zoomed.ty) / zoomed.scale).toBeCloseTo(contentY, 6);
  });

  it('clamps the scale to the allowed range', () => {
    expect(clampScale(0.01)).toBe(MIN_SCALE);
    expect(clampScale(99)).toBe(MAX_SCALE);
    const zoomed = zoomAtPoint({ scale: 1, tx: 0, ty: 0 }, 10, 10, 99);
    expect(zoomed.scale).toBe(MAX_SCALE);
  });
});

describe('fitView', () => {
  it('scales down oversized layouts and centres them', () => {
    const layout = { positions: new Map(), anchor: 'center' as const, width: 2000, height: 1000 };
    const view = fitView(layout, 1000, 500);
    const expected = (500 - 64) / 1000;
    expect(view.scale).toBeCloseTo(expected, 6);
    expect(view.tx).toBeCloseTo((1000 - 2000 * expected) / 2, 6);
    expect(view.ty).toBeCloseTo((500 - 1000 * expected) / 2, 6);
  });

  it('never zooms in beyond 1 for small layouts', () => {
    const layout = { positions: new Map(), anchor: 'center' as const, width: 100, height: 50 };
    const view = fitView(layout, 1000, 500);
    expect(view.scale).toBe(1);
    expect(view.tx).toBeCloseTo(450, 6);
    expect(view.ty).toBeCloseTo(225, 6);
  });

  it('centres layouts whose coordinates are centred on the origin', () => {
    // Radial-style layout: node centres spread symmetrically around (0, 0).
    const positions = new Map([
      ['a', { x: -400, y: 0 }],
      ['b', { x: 400, y: 0 }],
      ['c', { x: 0, y: -100 }],
      ['d', { x: 0, y: 100 }],
    ]);
    const layout = { positions, anchor: 'center' as const, width: 800, height: 200 };
    const view = fitView(layout, 1000, 500);
    // Every node centre must land inside the viewport after the transform.
    for (const p of positions.values()) {
      const sx = p.x * view.scale + view.tx;
      const sy = p.y * view.scale + view.ty;
      expect(sx).toBeGreaterThanOrEqual(0);
      expect(sx).toBeLessThanOrEqual(1000);
      expect(sy).toBeGreaterThanOrEqual(0);
      expect(sy).toBeLessThanOrEqual(500);
    }
    // And the content must be centred, not shifted by half its size.
    expect(view.tx).toBeCloseTo(500, 6);
    expect(view.ty).toBeCloseTo(250, 6);
  });
});

describe('routeRadialEdges', () => {
  const RING_GAP = 150;
  // Override node centres to exercise routing at known angles independently of packing.
  const routeFixture = (
    edges: DependencyGraphResponse['edges'],
    positions: Map<string, { x: number; y: number }>,
    layers: Map<string, number>
  ) => {
    const wheel = layoutRadial(new Set(positions.keys()), layers, edges);
    return routeRadialEdges(edges, { ...wheel, positions });
  };
  const polar = (radius: number, angle: number) => ({
    x: radius * Math.cos(angle),
    y: radius * Math.sin(angle),
  });
  const near = (p: { x: number; y: number }, q: { x: number; y: number }): boolean =>
    Math.hypot(p.x - q.x, p.y - q.y) < 1e-6;

  // Chain: a (layer 2) -> b (layer 1) -> c (layer 0), each on its own ring.
  const chainSetup = () => {
    const positions = new Map([
      ['c', polar(RING_GAP, -Math.PI / 2)],
      ['b', polar(2 * RING_GAP, -Math.PI / 2 + 0.35)],
      ['a', polar(3 * RING_GAP, -Math.PI / 2 - 0.2)],
    ]);
    const layers = new Map([
      ['a', 2],
      ['b', 1],
      ['c', 0],
    ]);
    const edges = [
      { from: 'a', to: 'b', kind: 'dependency' as const, source: 'aboutXml' as const },
      { from: 'b', to: 'c', kind: 'dependency' as const, source: 'aboutXml' as const },
    ];
    return { positions, layers, edges };
  };

  it('anchors every dependency route at its endpoint node centres', () => {
    const { positions, layers, edges } = chainSetup();
    const { routes, tree } = routeFixture(edges, positions, layers);
    expect(routes.size).toBe(2);
    expect(tree.size).toBe(2);
    const r0 = routes.get(0)!;
    const r1 = routes.get(1)!;
    expect(r0.length).toBeGreaterThanOrEqual(2);
    expect(near(r0[0], positions.get('a')!)).toBe(true);
    expect(near(r0[r0.length - 1], positions.get('b')!)).toBe(true);
    expect(near(r1[0], positions.get('b')!)).toBe(true);
    expect(near(r1[r1.length - 1], positions.get('c')!)).toBe(true);
    for (const route of [r0, r1]) {
      for (const p of route) {
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
      }
    }
  });

  it('marks exactly a spanning forest as tree edges', () => {
    // Diamond: a -> {b, c} -> d. Four edges over four nodes: the spanning
    // forest keeps three, so exactly one edge renders as a non-tree edge.
    const positions = new Map([
      ['d', polar(RING_GAP, -Math.PI / 2)],
      ['b', polar(2 * RING_GAP, -Math.PI / 2 + 0.2)],
      ['c', polar(2 * RING_GAP, -Math.PI / 2 - 0.9)],
      ['a', polar(3 * RING_GAP, -Math.PI / 2)],
    ]);
    const layers = new Map([
      ['a', 2],
      ['b', 1],
      ['c', 1],
      ['d', 0],
    ]);
    const edges = [
      { from: 'a', to: 'b', kind: 'dependency' as const, source: 'aboutXml' as const },
      { from: 'a', to: 'c', kind: 'dependency' as const, source: 'aboutXml' as const },
      { from: 'b', to: 'd', kind: 'dependency' as const, source: 'aboutXml' as const },
      { from: 'c', to: 'd', kind: 'dependency' as const, source: 'aboutXml' as const },
    ];
    const { routes, tree } = routeFixture(edges, positions, layers);
    expect(routes.size).toBe(4);
    expect(tree.size).toBe(3);
    // Every tree edge is anchored like any other route.
    for (const i of tree) {
      const route = routes.get(i)!;
      expect(near(route[0], positions.get(edges[i].from)!)).toBe(true);
      expect(near(route[route.length - 1], positions.get(edges[i].to)!)).toBe(true);
    }
  });

  it('routes non-tree edges through the common ancestor in the tree', () => {
    // Same diamond as above. Processing order is innermost layer first, so
    // d roots, b and c hang from d, and a (tie broken by ID) hangs from b.
    // The non-tree edge a -> c must therefore travel a -> b -> d -> c and
    // pass through the b and d node centres.
    const positions = new Map([
      ['d', polar(RING_GAP, -Math.PI / 2)],
      ['b', polar(2 * RING_GAP, -Math.PI / 2 + 0.2)],
      ['c', polar(2 * RING_GAP, -Math.PI / 2 - 0.9)],
      ['a', polar(3 * RING_GAP, -Math.PI / 2)],
    ]);
    const layers = new Map([
      ['a', 2],
      ['b', 1],
      ['c', 1],
      ['d', 0],
    ]);
    const edges = [
      { from: 'a', to: 'b', kind: 'dependency' as const, source: 'aboutXml' as const },
      { from: 'a', to: 'c', kind: 'dependency' as const, source: 'aboutXml' as const },
      { from: 'b', to: 'd', kind: 'dependency' as const, source: 'aboutXml' as const },
      { from: 'c', to: 'd', kind: 'dependency' as const, source: 'aboutXml' as const },
    ];
    const { routes, tree } = routeFixture(edges, positions, layers);
    expect([...tree].sort()).toEqual([0, 2, 3]); // a->b, b->d, c->d are tree edges
    const route = routes.get(1)!; // a -> c is the non-tree edge
    expect(near(route[0], positions.get('a')!)).toBe(true);
    expect(near(route[route.length - 1], positions.get('c')!)).toBe(true);
    expect(route.some((p) => near(p, positions.get('b')!))).toBe(true);
    expect(route.some((p) => near(p, positions.get('d')!))).toBe(true);
    // Concatenation of two tree paths beats a direct two-point line.
    expect(route.length).toBeGreaterThan(2);
  });

  it('deduplicates parallel edges: first index is tree, both share the route', () => {
    const { positions, layers, edges } = chainSetup();
    const dup = [
      ...edges,
      { from: 'a', to: 'b', kind: 'dependency' as const, source: 'rimSortDb' as const },
    ];
    const { routes, tree } = routeFixture(dup, positions, layers);
    expect(routes.size).toBe(3);
    // The pair a->b is one spanning-tree link; only the first occurrence is bold.
    expect(tree.has(0)).toBe(true);
    expect(tree.has(2)).toBe(false);
    expect(tree.size).toBe(2);
    expect(routes.get(2)).toEqual(routes.get(0));
  });

  it('skips non-dependency edges and edges with missing endpoints', () => {
    const { positions, layers, edges } = chainSetup();
    const candidates = [
      { from: 'a', to: 'b', kind: 'incompatibility' as const, source: 'aboutXml' as const },
      { from: 'ghost', to: 'a', kind: 'dependency' as const, source: 'aboutXml' as const },
    ];
    const { routes, tree } = routeFixture([...edges, ...candidates], positions, layers);
    expect(routes.size).toBe(2); // only the two real dependency edges
    expect(tree.size).toBe(2);
    expect(routes.has(2)).toBe(false);
    expect(routes.has(3)).toBe(false);
  });

  it('routes same-ring links without making either peer the other’s parent', () => {
    // Cycle-ish or hand-layered graphs can place both endpoints on one ring;
    // the route must still anchor at both node centres.
    const positions = new Map([
      ['p', polar(2 * RING_GAP, 0)],
      ['q', polar(2 * RING_GAP, 0.8)],
    ]);
    const layers = new Map([
      ['p', 0],
      ['q', 0],
    ]);
    const edges = [{ from: 'p', to: 'q', kind: 'dependency' as const, source: 'aboutXml' as const }];
    const { routes, tree } = routeFixture(edges, positions, layers);
    expect(routes.size).toBe(1);
    expect(tree.size).toBe(0);
    const route = routes.get(0)!;
    expect(near(route[0], positions.get('p')!)).toBe(true);
    expect(near(route[route.length - 1], positions.get('q')!)).toBe(true);
  });

  it('is deterministic across identical calls', () => {
    const { positions, layers, edges } = chainSetup();
    const first = routeFixture(edges, positions, layers);
    const second = routeFixture(edges, positions, layers);
    expect(JSON.stringify([...second.routes])).toBe(JSON.stringify([...first.routes]));
    expect([...second.tree].sort()).toEqual([...first.tree].sort());
  });

  it('handles empty input', () => {
    const empty = routeFixture([], new Map(), new Map());
    expect(empty.routes.size).toBe(0);
    expect(empty.tree.size).toBe(0);
  });
});

describe('smoothSvgPath', () => {
  it('returns an empty string for no points', () => {
    expect(smoothSvgPath([])).toBe('');
  });

  it('emits a move for a single point', () => {
    expect(smoothSvgPath([{ x: 1.234, y: 2 }])).toBe('M 1.23 2');
  });

  it('emits one cubic segment per point pair with rounded coordinates', () => {
    const d = smoothSvgPath([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    expect(d.startsWith('M 0 0')).toBe(true);
    expect(d.match(/ C /g)).toHaveLength(1);
    expect(d).not.toMatch(/\d\.\d{3}/); // no unrounded third decimals
  });
});

describe('routeSvgPath', () => {
  it('returns an empty string for no points', () => {
    expect(routeSvgPath([])).toBe('');
  });

  it('emits a plain move for a single point', () => {
    expect(routeSvgPath([{ x: 1.234, y: 2 }])).toBe('M 1.23 2');
  });

  it('draws straight segments as raw polylines with no smoothing', () => {
    // The old Catmull-Rom smoother rounded every spoke↔lane junction; routed
    // edges must instead keep their crisp polyline corners.
    const d = routeSvgPath(
      [
        { x: 0, y: 0 },
        { x: 0, y: -300 },
        { x: 150, y: -261.24 },
        { x: 150, y: -150 },
      ],
      { corner: 0 }
    );
    expect(d.startsWith('M 0 0')).toBe(true);
    expect(d).not.toContain('C'); // no cubic smoothing anywhere
    expect(d).not.toContain('Q'); // fillets disabled
    expect(d.match(/L /g)).toHaveLength(3); // one L per remaining point
    expect(d).toContain('L 0 -300');
    expect(d).toContain('L 150 -150');
  });

  it('rounds coordinates to two decimals', () => {
    const d = routeSvgPath([
      { x: 0, y: 0 },
      { x: 12.3456, y: 98.7654 },
    ]);
    expect(d).toBe('M 0 0 L 12.35 98.77');
  });

  it('deduplicates consecutive points below epsilon', () => {
    const d = routeSvgPath([
      { x: 0, y: 0 },
      { x: 1e-9, y: 0 },
      { x: 100, y: 0 },
    ]);
    expect(d).toBe('M 0 0 L 100 0');
  });

  it('renders the same route identically every time', () => {
    // Shared trunk geometry must stack: the path builder is a pure function
    // of the point list, so two edges merging onto one trunk emit identical
    // segments (unlike neighbour-dependent Catmull-Rom control points).
    const pts = [
      { x: 0, y: 0 },
      { x: 0, y: -300 },
      { x: 150, y: -261 },
      { x: 150, y: -150 },
    ];
    expect(routeSvgPath(pts)).toBe(routeSvgPath(pts));
  });

  it('fillets a 90 degree corner with a quadratic arc instead of a hard bend', () => {
    const d = routeSvgPath(
      [
        { x: 0, y: 0 },
        { x: 0, y: -300 },
        { x: 150, y: -300 },
      ],
      { corner: 24 }
    );
    // The corner point itself is replaced by an arc: L to (0,-276), Q through
    // the corner to (24,-300), then a straight L onward.
    expect(d).toContain('L 0 -276');
    expect(d).toContain('Q 0 -300, 24 -300');
    expect(d.match(/ C /g)).toBeNull();
  });

  it('never lets a fillet eat more than half of either leg', () => {
    // Legs shorter than 2*corner: trim to half each so the polyline stays
    // monotone instead of overshooting the node.
    const d = routeSvgPath(
      [
        { x: 0, y: 0 },
        { x: 0, y: -10 },
        { x: 10, y: -10 },
      ],
      { corner: 24 }
    );
    expect(d).toContain('L 0 -5');
    expect(d).toContain('Q 0 -10, 5 -10');
  });

  it('skips fillets on nearly-straight waypoints of dense lane arcs', () => {
    // A quarter arc sampled at 24 steps turns ~3.75° per waypoint; those
    // must stay plain polyline points so arcs do not explode into fillets.
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * (Math.PI / 2);
      pts.push({ x: 300 * Math.cos(a), y: 300 * Math.sin(a) });
    }
    const d = routeSvgPath(pts);
    expect(d).not.toContain('Q');
    expect(d.match(/L /g)).toHaveLength(24);
    expect(d).toContain('L 0 300'); // final arc point survives
  });

  it('keeps shallow bends hard instead of filleting them', () => {
    const d = routeSvgPath(
      [
        { x: 0, y: 0 },
        { x: 100, y: -5 },
        { x: 200, y: 0 },
      ],
      { corner: 24 }
    );
    expect(d).not.toContain('Q');
    expect(d).toContain('L 100 -5');
  });

  it('passes straight interior points through untouched', () => {
    const d = routeSvgPath(
      [
        { x: 0, y: 0 },
        { x: 0, y: -10 },
        { x: 0, y: -30 },
      ],
      { corner: 40 }
    );
    expect(d).toBe('M 0 0 L 0 -10 L 0 -30');
  });
});
